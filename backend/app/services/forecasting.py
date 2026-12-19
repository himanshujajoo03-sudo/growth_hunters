from datetime import date, timedelta
import importlib.util
import math
import numpy as np
import pandas as pd
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from app.models import Commodity, Mandi, MarketPrice
from app.schemas import (
    BacktestPointOut,
    ForecastEvaluationOut,
    ForecastHorizonPointOut,
    ForecastReportOut,
)

XGBOOST_AVAILABLE = importlib.util.find_spec('xgboost') is not None


def _mae(y_true: list[float] | np.ndarray, y_pred: list[float] | np.ndarray) -> float:
    return float(np.mean(np.abs(np.asarray(y_true, dtype=float) - np.asarray(y_pred, dtype=float))))


def _rmse(y_true: list[float] | np.ndarray, y_pred: list[float] | np.ndarray) -> float:
    return float(np.sqrt(np.mean((np.asarray(y_true, dtype=float) - np.asarray(y_pred, dtype=float)) ** 2)))

MIN_RAW_OBSERVATIONS = 75
MIN_FEATURE_TRAIN_ROWS = 45
MIN_OOS_RESIDUALS_FOR_INTERVAL = 15
FORECAST_HORIZON_DAYS = 7

FEATURE_COLUMNS = [
    'ret_1',
    'ret_2',
    'ret_3',
    'ret_7',
    'dist_ma_7',
    'dist_ma_14',
    'rolling_std_7',
    'rolling_std_14',
    'momentum_7',
    'day_of_week',
    'day_of_month',
]


def _build_lag_features(series_df: pd.DataFrame) -> pd.DataFrame:
    """
    Strictly causal stationary feature engineering:
    Predicts 1-day price change (target_delta = y[t] - y[t-1]) using only
    lagged returns and lagged moving-average deviations shifted by >= 1 day,
    preventing tree extrapolation bias and any future-data leakage.
    """
    df = series_df.sort_values('observation_date').copy()
    y = df['modal_price']
    lag_1 = y.shift(1)

    df['lag_1'] = lag_1
    df['target_delta'] = y - lag_1

    df['ret_1'] = y.shift(1) - y.shift(2)
    df['ret_2'] = y.shift(2) - y.shift(3)
    df['ret_3'] = y.shift(3) - y.shift(4)
    df['ret_7'] = y.shift(1) - y.shift(8)

    ma7 = lag_1.rolling(window=7, min_periods=7).mean()
    ma14 = lag_1.rolling(window=14, min_periods=14).mean()
    df['dist_ma_7'] = lag_1 - ma7
    df['dist_ma_14'] = lag_1 - ma14
    df['rolling_std_7'] = lag_1.rolling(window=7, min_periods=7).std(ddof=1).fillna(0.0)
    df['rolling_std_14'] = lag_1.rolling(window=14, min_periods=14).std(ddof=1).fillna(0.0)
    df['momentum_7'] = y.shift(1) - y.shift(8)

    dt_idx = pd.to_datetime(df['observation_date'])
    df['day_of_week'] = dt_idx.dt.dayofweek
    df['day_of_month'] = dt_idx.dt.day

    return df


def _evaluate_persistence_baseline(dates: list[date], values: list[float]) -> tuple[float | None, float | None, list[BacktestPointOut]]:
    """Evaluate y_hat[t] = y[t-1] chronologically on available pairs."""
    if len(values) < 3:
        return None, None, []

    y_true = values[1:]
    y_base = values[:-1]
    mae = round(_mae(y_true, y_base), 2)
    rmse = round(_rmse(y_true, y_base), 2)

    points = [
        BacktestPointOut(
            observation_date=dates[i],
            actual_modal_price=round(values[i], 2),
            model_predicted_price=None,
            baseline_predicted_price=round(values[i - 1], 2),
        )
        for i in range(1, len(values))
    ]
    return mae, rmse, points[-20:]


def generate_commodity_forecast(
    db: Session,
    commodity_slug: str,
    apmc_code: str | None = None,
    state: str | None = None,
) -> ForecastReportOut | None:
    commodity = db.scalar(
        select(Commodity).where(
            (Commodity.slug == commodity_slug.lower()) | (Commodity.name.ilike(commodity_slug))
        )
    )
    if not commodity:
        return None

    selected_mandi: Mandi | None = None
    if apmc_code:
        selected_mandi = db.scalar(select(Mandi).where(Mandi.apmc_code.ilike(apmc_code.strip())))
        if not selected_mandi:
            return None

    stmt = select(MarketPrice).where(
        MarketPrice.commodity_id == commodity.id,
        MarketPrice.data_classification == 'genuine',
    )
    syn_stmt = select(func.count(MarketPrice.id)).where(
        MarketPrice.commodity_id == commodity.id,
        MarketPrice.data_classification == 'synthetic_demo',
    )
    if selected_mandi:
        stmt = stmt.where(MarketPrice.mandi_id == selected_mandi.id)
        syn_stmt = syn_stmt.where(MarketPrice.mandi_id == selected_mandi.id)
    elif state and state.upper() != 'ALL':
        stmt = stmt.where(MarketPrice.state.ilike(state.strip()))
        syn_stmt = syn_stmt.where(MarketPrice.state.ilike(state.strip()))

    synthetic_excluded = db.scalar(syn_stmt) or 0
    rows = db.scalars(stmt.order_by(MarketPrice.observation_date.asc())).all()

    # Daily modal aggregation sorted strictly chronologically
    daily_map: dict[date, list[float]] = {}
    is_historical = False
    for r in rows:
        daily_map.setdefault(r.observation_date, []).append(r.modal_price)
        is_historical = is_historical or r.is_historical

    sorted_dates = sorted(daily_map.keys())
    sorted_modals = [round(sum(daily_map[d]) / len(daily_map[d]), 2) for d in sorted_dates]
    n_obs = len(sorted_dates)

    mandi_label = selected_mandi.name if selected_mandi else (f'{state} Aggregate' if state and state.upper() != 'ALL' else 'National Aggregate')

    # Case 1: Fewer than 3 observations -> Unavailable
    if n_obs < 3:
        return ForecastReportOut(
            commodity_slug=commodity.slug,
            commodity_name=commodity.name,
            mandi_code=selected_mandi.apmc_code if selected_mandi else None,
            mandi_name=mandi_label,
            model_status='unavailable',
            model_name='Unavailable',
            observations_count=n_obs,
            sufficiency_threshold=MIN_RAW_OBSERVATIONS,
            status_reason=(
                (
                    f'No genuine market observations found for {commodity.name} ({mandi_label}). '
                    f'{synthetic_excluded} synthetic_demo record(s) were strictly excluded from forecasting. '
                    'Import genuine AGMARKNET/CEDA CSV exports or connect CEDA API to enable forecasting.'
                )
                if n_obs == 0
                else (
                    f'Only {n_obs} genuine daily observation(s) found. At least 3 observations are required '
                    f'for a persistence baseline and {MIN_RAW_OBSERVATIONS} observations for XGBoost.'
                )
            ),
            data_classification='genuine',
            synthetic_records_excluded=synthetic_excluded,
            is_historical=is_historical,
            evaluation=ForecastEvaluationOut(
                validation_method='None',
                folds_evaluated=0,
                test_observations=0,
                model_mae=None,
                model_rmse=None,
                baseline_mae=None,
                baseline_rmse=None,
                mae_improvement_pct=None,
                beats_baseline=None,
                uncertainty_estimated=False,
                uncertainty_note='Insufficient data to estimate out-of-sample error bounds.',
            ),
            backtest=[],
            forecast_horizon=[],
        )

    # Case 2: Insufficient data for reliable XGBoost OR xgboost missing -> Honest Last-Observed-Price Baseline
    if not XGBOOST_AVAILABLE or n_obs < MIN_RAW_OBSERVATIONS:
        base_mae, base_rmse, base_bt = _evaluate_persistence_baseline(sorted_dates, sorted_modals)
        last_date = sorted_dates[-1]
        last_price = sorted_modals[-1]
        reason = (
            'XGBoost library is not installed in the runtime environment.'
            if not XGBOOST_AVAILABLE
            else (
                f'Available history has {n_obs} daily observations, below the minimum {MIN_RAW_OBSERVATIONS} '
                f'required for lag-14 feature construction and rolling-origin XGBoost validation. '
                f'Displaying Last-Observed-Price persistence baseline instead.'
            )
        )
        baseline_horizon = [
            ForecastHorizonPointOut(
                forecast_date=last_date + timedelta(days=h),
                horizon_day=h,
                predicted_modal_price=last_price,
                lower_bound=None,
                upper_bound=None,
                baseline_price=last_price,
            )
            for h in range(1, FORECAST_HORIZON_DAYS + 1)
        ]
        return ForecastReportOut(
            commodity_slug=commodity.slug,
            commodity_name=commodity.name,
            mandi_code=selected_mandi.apmc_code if selected_mandi else None,
            mandi_name=mandi_label,
            model_status='insufficient_data_baseline',
            model_name='Last-Observed-Price Baseline (Persistence)',
            observations_count=n_obs,
            sufficiency_threshold=MIN_RAW_OBSERVATIONS,
            status_reason=reason,
            data_classification='genuine',
            synthetic_records_excluded=synthetic_excluded,
            is_historical=is_historical,
            evaluation=ForecastEvaluationOut(
                validation_method='Chronological 1-step persistence backtest',
                folds_evaluated=1,
                test_observations=max(0, n_obs - 1),
                model_mae=base_mae,
                model_rmse=base_rmse,
                baseline_mae=base_mae,
                baseline_rmse=base_rmse,
                mae_improvement_pct=0.0,
                beats_baseline=False,
                uncertainty_estimated=False,
                uncertainty_note='Uncertainty intervals omitted: insufficient out-of-sample residuals for reliable quantile estimation.',
            ),
            backtest=base_bt,
            forecast_horizon=baseline_horizon,
        )

    # Case 3: Sufficient history -> Leakage-free chronological rolling-origin XGBoost vs Baseline
    raw_df = pd.DataFrame({'observation_date': sorted_dates, 'modal_price': sorted_modals})
    feat_df = _build_lag_features(raw_df).dropna(subset=FEATURE_COLUMNS + ['target_delta', 'lag_1', 'modal_price']).reset_index(drop=True)

    if len(feat_df) < MIN_FEATURE_TRAIN_ROWS + 20:
        base_mae, base_rmse, base_bt = _evaluate_persistence_baseline(sorted_dates, sorted_modals)
        last_date = sorted_dates[-1]
        last_price = sorted_modals[-1]
        return ForecastReportOut(
            commodity_slug=commodity.slug,
            commodity_name=commodity.name,
            mandi_code=selected_mandi.apmc_code if selected_mandi else None,
            mandi_name=mandi_label,
            model_status='insufficient_data_baseline',
            model_name='Last-Observed-Price Baseline (Persistence)',
            observations_count=n_obs,
            sufficiency_threshold=MIN_RAW_OBSERVATIONS,
            status_reason=f'Only {len(feat_df)} complete lag-14 rows available after causal windowing; using persistence baseline.',
            data_classification='genuine',
            synthetic_records_excluded=synthetic_excluded,
            is_historical=is_historical,
            evaluation=ForecastEvaluationOut(
                validation_method='Chronological 1-step persistence backtest',
                folds_evaluated=1,
                test_observations=max(0, n_obs - 1),
                model_mae=base_mae,
                model_rmse=base_rmse,
                baseline_mae=base_mae,
                baseline_rmse=base_rmse,
                mae_improvement_pct=0.0,
                beats_baseline=False,
                uncertainty_estimated=False,
                uncertainty_note='Uncertainty intervals omitted due to limited lag-complete training rows.',
            ),
            backtest=base_bt,
            forecast_horizon=[
                ForecastHorizonPointOut(
                    forecast_date=last_date + timedelta(days=h),
                    horizon_day=h,
                    predicted_modal_price=last_price,
                    lower_bound=None,
                    upper_bound=None,
                    baseline_price=last_price,
                )
                for h in range(1, FORECAST_HORIZON_DAYS + 1)
            ],
        )

    # Expanding-window chronological rolling-origin validation over the final ~28 observations
    total_feat_rows = len(feat_df)
    eval_span = min(28, max(20, total_feat_rows // 4))
    start_eval_idx = total_feat_rows - eval_span
    fold_step = 5

    oos_actuals: list[float] = []
    oos_xgb_preds: list[float] = []
    oos_base_preds: list[float] = []
    backtest_points: list[BacktestPointOut] = []
    folds_evaluated = 0
    from xgboost import XGBRegressor

    for origin_idx in range(start_eval_idx, total_feat_rows, fold_step):
        fold_end = min(origin_idx + fold_step, total_feat_rows)
        train_slice = feat_df.iloc[:origin_idx]
        test_slice = feat_df.iloc[origin_idx:fold_end]
        if len(train_slice) < MIN_FEATURE_TRAIN_ROWS or test_slice.empty:
            continue

        folds_evaluated += 1
        model = XGBRegressor(
            n_estimators=80,
            max_depth=2,
            learning_rate=0.05,
            subsample=0.85,
            colsample_bytree=0.85,
            reg_lambda=5.0,
            random_state=42,
            n_jobs=1,
        )
        model.fit(train_slice[FEATURE_COLUMNS], train_slice['target_delta'])
        pred_deltas = model.predict(test_slice[FEATURE_COLUMNS])

        for row_pos, (_, row) in enumerate(test_slice.iterrows()):
            actual_val = float(row['modal_price'])
            base_pred = round(float(row['lag_1']), 2)
            xgb_pred = round(float(row['lag_1'] + pred_deltas[row_pos]), 2)

            oos_actuals.append(actual_val)
            oos_xgb_preds.append(xgb_pred)
            oos_base_preds.append(base_pred)
            backtest_points.append(
                BacktestPointOut(
                    observation_date=row['observation_date'],
                    actual_modal_price=round(actual_val, 2),
                    model_predicted_price=xgb_pred,
                    baseline_predicted_price=base_pred,
                )
            )

    model_mae = round(_mae(oos_actuals, oos_xgb_preds), 2)
    model_rmse = round(_rmse(oos_actuals, oos_xgb_preds), 2)
    base_mae = round(_mae(oos_actuals, oos_base_preds), 2)
    base_rmse = round(_rmse(oos_actuals, oos_base_preds), 2)

    mae_imp = (
        round(((base_mae - model_mae) / base_mae) * 100, 2) if base_mae > 0 else 0.0
    )
    beats_baseline = model_rmse <= base_rmse

    # Empirical out-of-sample residual quantile estimation (only if >= 15 OOS points)
    residuals = np.array(oos_actuals) - np.array(oos_xgb_preds)
    can_estimate_uncertainty = len(residuals) >= MIN_OOS_RESIDUALS_FOR_INTERVAL
    if can_estimate_uncertainty:
        q10 = float(np.quantile(residuals, 0.10))
        q90 = float(np.quantile(residuals, 0.90))
        # Ensure non-degenerate empirical interval wraps prediction
        q10 = min(q10, -abs(model_mae * 0.25))
        q90 = max(q90, abs(model_mae * 0.25))
        uncertainty_note = (
            f'Empirical 10th–90th percentile interval estimated from {len(residuals)} 1-day-ahead '
            'rolling-origin out-of-sample residuals, scaled by sqrt(horizon) for recursive 7-day steps.'
        )
    else:
        q10 = 0.0
        q90 = 0.0
        uncertainty_note = 'Too few out-of-sample residuals to estimate reliable error intervals.'

    # Fit final XGBoost model strictly on all historical observations up to latest date
    final_model = XGBRegressor(
        n_estimators=80,
        max_depth=2,
        learning_rate=0.05,
        subsample=0.85,
        colsample_bytree=0.85,
        reg_lambda=5.0,
        random_state=42,
        n_jobs=1,
    )
    final_model.fit(feat_df[FEATURE_COLUMNS], feat_df['target_delta'])

    # Recursive causal 7-day forecast (appending each predicted step cleanly without future leakage)
    history_prices = list(sorted_modals)
    last_date = sorted_dates[-1]
    last_observed_price = sorted_modals[-1]
    forecast_horizon: list[ForecastHorizonPointOut] = []

    for h in range(1, FORECAST_HORIZON_DAYS + 1):
        target_date = last_date + timedelta(days=h)
        s = pd.Series(history_prices)
        lag_1_val = float(s.iloc[-1])
        ma7_val = float(s.iloc[-7:].mean())
        ma14_val = float(s.iloc[-14:].mean())
        row_features = pd.DataFrame(
            [
                {
                    'ret_1': float(s.iloc[-1] - s.iloc[-2]),
                    'ret_2': float(s.iloc[-2] - s.iloc[-3]),
                    'ret_3': float(s.iloc[-3] - s.iloc[-4]),
                    'ret_7': float(s.iloc[-1] - s.iloc[-8]),
                    'dist_ma_7': lag_1_val - ma7_val,
                    'dist_ma_14': lag_1_val - ma14_val,
                    'rolling_std_7': float(s.iloc[-7:].std(ddof=1)) if len(s) >= 7 else 0.0,
                    'rolling_std_14': float(s.iloc[-14:].std(ddof=1)) if len(s) >= 14 else 0.0,
                    'momentum_7': float(s.iloc[-1] - s.iloc[-8]),
                    'day_of_week': target_date.weekday(),
                    'day_of_month': target_date.day,
                }
            ]
        )
        pred_delta = float(final_model.predict(row_features[FEATURE_COLUMNS])[0])
        pred_val = round(lag_1_val + pred_delta, 2)
        history_prices.append(pred_val)

        scale = math.sqrt(h)
        lower_b = round(max(1.0, pred_val + q10 * scale), 2) if can_estimate_uncertainty else None
        upper_b = round(pred_val + q90 * scale, 2) if can_estimate_uncertainty else None

        forecast_horizon.append(
            ForecastHorizonPointOut(
                forecast_date=target_date,
                horizon_day=h,
                predicted_modal_price=pred_val,
                lower_bound=lower_b,
                upper_bound=upper_b,
                baseline_price=last_observed_price,
            )
        )

    status_reason = (
        f'XGBoost trained on {len(feat_df)} causal stationary feature rows. '
        f'MAE/RMSE measure 1-day-ahead error across {folds_evaluated}-fold chronological rolling-origin '
        f'validation ({len(oos_actuals)} OOS points); the 7-day forward curve is generated recursively. '
        + (
            'Outperforms the Last-Observed-Price baseline on 1-day-ahead RMSE.'
            if beats_baseline
            else 'Note: Persistence baseline achieved lower or equal 1-day-ahead RMSE on this series; interpret predictions conservatively.'
        )
    )

    return ForecastReportOut(
        commodity_slug=commodity.slug,
        commodity_name=commodity.name,
        mandi_code=selected_mandi.apmc_code if selected_mandi else None,
        mandi_name=mandi_label,
        model_status='xgboost_ready',
        model_name='XGBRegressor (Causal Stationary Delta + Rolling Features)',
        observations_count=n_obs,
        sufficiency_threshold=MIN_RAW_OBSERVATIONS,
        status_reason=status_reason,
        data_classification='genuine',
        synthetic_records_excluded=synthetic_excluded,
        is_historical=is_historical,
        evaluation=ForecastEvaluationOut(
            validation_method=f'1-day-ahead expanding-window rolling-origin ({folds_evaluated} folds, step={fold_step}d)',
            folds_evaluated=folds_evaluated,
            test_observations=len(oos_actuals),
            model_mae=model_mae,
            model_rmse=model_rmse,
            baseline_mae=base_mae,
            baseline_rmse=base_rmse,
            mae_improvement_pct=mae_imp,
            beats_baseline=beats_baseline,
            uncertainty_estimated=can_estimate_uncertainty,
            uncertainty_note=uncertainty_note,
        ),
        backtest=backtest_points,
        forecast_horizon=forecast_horizon,
    )

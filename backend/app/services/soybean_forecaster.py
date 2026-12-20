from __future__ import annotations

from datetime import date, timedelta
import importlib.util
import json
import math
from pathlib import Path
from threading import Lock
from typing import Any

import numpy as np
import pandas as pd

from app.config import settings
from app.schemas import (
    BacktestPointOut,
    ForecastEvaluationOut,
    ForecastHorizonPointOut,
    ForecastReportOut,
)
from app.services.genuine_parquet import get_parquet_store, resolve_apmc_code

XGBOOST_AVAILABLE = importlib.util.find_spec('xgboost') is not None


def _mae(y_true: np.ndarray, y_pred: np.ndarray) -> float:
    return float(np.mean(np.abs(np.asarray(y_true, dtype=float) - np.asarray(y_pred, dtype=float))))


def _rmse(y_true: np.ndarray, y_pred: np.ndarray) -> float:
    return float(np.sqrt(np.mean((np.asarray(y_true, dtype=float) - np.asarray(y_pred, dtype=float)) ** 2)))

TRAIN_CUTOFF = date(2022, 12, 31)
TEST_START = date(2024, 1, 1)
MIN_SERIES_TRAIN_ROWS = 30
MIN_ORIGIN_HISTORY_ROWS = 15
MAX_HORIZON_DAYS = 7

CAT_COLS = ['District', 'Market', 'Variety', 'Grade']
NUM_COLS = [
    'modal_origin',
    'modal_lag_1',
    'modal_lag_2',
    'modal_lag_3',
    'modal_lag_7',
    'roll_mean_3',
    'roll_mean_7',
    'roll_mean_15',
    'roll_std_3',
    'roll_std_7',
    'roll_std_15',
    'pre_origin_roll_mean_7',
    'dist_from_ma3',
    'dist_from_ma7',
    'dist_from_ma15',
    'change_1',
    'change_2',
    'change_3',
    'change_7',
    'pct_change_1',
    'pct_change_7',
    'days_since_prev_obs',
    'days_since_lag_7',
    'origin_month',
    'origin_day_of_week',
    'season_sin',
    'season_cos',
    'agri_season_code',
    'origin_spread_pct',
]
FEATURE_COLS = CAT_COLS + NUM_COLS

HORIZON_DESCRIPTION = (
    'Next available market observation within 1–7 calendar days from the forecast origin date '
    '(NOT a guaranteed fixed 7-day calendar date).'
)


class SoybeanModelUnavailableError(RuntimeError):
    """Raised when the trained Soybean XGBoost model artifacts are missing or invalid."""


_MODEL_LOCK = Lock()
_MODEL_BUNDLE: dict[str, Any] | None = None
_MODEL_DIR_KEY: str | None = None


def clear_soybean_model_cache() -> None:
    global _MODEL_BUNDLE, _MODEL_DIR_KEY
    with _MODEL_LOCK:
        _MODEL_BUNDLE = None
        _MODEL_DIR_KEY = None


def _compute_tier_markets(soy_df: pd.DataFrame) -> set[tuple[str, str]]:
    """Exact Tier-1 and Tier-2 market eligibility criteria from Model Readiness Audit."""
    eligible: set[tuple[str, str]] = set()
    for (dist, mkt), g in soy_df.groupby(['District', 'Market'], observed=True):
        dates = pd.Series(pd.to_datetime(g['Arrival_Date']).drop_duplicates().sort_values().to_numpy())
        gaps = dates.diff().dt.days.dropna()
        med_gap = float(gaps.median()) if len(gaps) else np.nan
        yrs = pd.to_datetime(g['Arrival_Date']).dt.year
        tr = int((yrs <= 2022).sum())
        va = int((yrs == 2023).sum())
        te = int((yrs >= 2024).sum())
        is_tier1 = tr >= 500 and va >= 60 and te >= 120 and pd.notna(med_gap) and med_gap <= 5.0
        is_tier2 = tr >= 200 and va >= 25 and te >= 50 and pd.notna(med_gap) and med_gap <= 14.0
        if is_tier1 or is_tier2:
            eligible.add((str(dist), str(mkt)))
    return eligible


def _compute_causal_features(series_df: pd.DataFrame) -> pd.DataFrame:
    """
    Exact feature pipeline from train_soybean_model.py.
    Every lag, rolling mean/std, price change, and calendar feature uses ONLY values <= row's Arrival_Date.
    """
    g = series_df.sort_values('Arrival_Date').reset_index(drop=True).copy()
    p = g['Modal_Price'].astype(float)
    d = pd.to_datetime(g['Arrival_Date'])

    g['modal_origin'] = p
    g['modal_lag_1'] = p.shift(1)
    g['modal_lag_2'] = p.shift(2)
    g['modal_lag_3'] = p.shift(3)
    g['modal_lag_7'] = p.shift(7)

    g['change_1'] = p - p.shift(1)
    g['change_2'] = p.shift(1) - p.shift(2)
    g['change_3'] = p - p.shift(3)
    g['change_7'] = p - p.shift(7)
    g['pct_change_1'] = np.where(p.shift(1) > 0, (p - p.shift(1)) / p.shift(1) * 100.0, np.nan)
    g['pct_change_7'] = np.where(p.shift(7) > 0, (p - p.shift(7)) / p.shift(7) * 100.0, np.nan)

    g['roll_mean_3'] = p.rolling(window=3, min_periods=3).mean()
    g['roll_mean_7'] = p.rolling(window=7, min_periods=7).mean()
    g['roll_mean_15'] = p.rolling(window=15, min_periods=15).mean()
    g['roll_std_3'] = p.rolling(window=3, min_periods=3).std(ddof=1).fillna(0.0)
    g['roll_std_7'] = p.rolling(window=7, min_periods=7).std(ddof=1).fillna(0.0)
    g['roll_std_15'] = p.rolling(window=15, min_periods=15).std(ddof=1).fillna(0.0)

    g['pre_origin_roll_mean_7'] = p.shift(1).rolling(window=7, min_periods=7).mean()
    g['dist_from_ma3'] = p - g['roll_mean_3']
    g['dist_from_ma7'] = p - g['roll_mean_7']
    g['dist_from_ma15'] = p - g['roll_mean_15']

    g['days_since_prev_obs'] = (d - d.shift(1)).dt.days
    g['days_since_lag_7'] = (d - d.shift(7)).dt.days
    g['origin_month'] = d.dt.month
    g['origin_day_of_week'] = d.dt.dayofweek
    doy = d.dt.dayofyear
    g['season_sin'] = np.sin(2.0 * math.pi * doy / 365.25)
    g['season_cos'] = np.cos(2.0 * math.pi * doy / 365.25)
    g['agri_season_code'] = np.select(
        [d.dt.month.isin([10, 11, 12]), d.dt.month.isin([1, 2, 3]), d.dt.month.isin([4, 5, 6])],
        [1, 2, 3],
        default=4,
    )
    g['origin_spread_pct'] = np.where(
        g['Min_Price'].notna() & (g['Min_Price'] > 0) & g['Max_Price'].notna(),
        (g['Max_Price'] - g['Min_Price']) / p * 100.0,
        np.nan,
    )
    return g


def get_soybean_model_bundle() -> dict[str, Any]:
    global _MODEL_BUNDLE, _MODEL_DIR_KEY
    model_dir = settings.resolved_soybean_model_dir
    dir_key = str(model_dir)
    if _MODEL_BUNDLE is not None and _MODEL_DIR_KEY == dir_key:
        return _MODEL_BUNDLE

    with _MODEL_LOCK:
        if _MODEL_BUNDLE is not None and _MODEL_DIR_KEY == dir_key:
            return _MODEL_BUNDLE

        if not XGBOOST_AVAILABLE:
            raise SoybeanModelUnavailableError('xgboost package is not installed in runtime environment.')

        xgb_file = model_dir / 'xgboost_model.json'
        metrics_file = model_dir / 'model_metrics.json'
        if not xgb_file.exists():
            raise SoybeanModelUnavailableError(
                f'Trained Soybean XGBoost model not found at {xgb_file}. '
                'Configure SOYBEAN_MODEL_DIR or restore models/soybean/xgboost_model.json.'
            )
        if not metrics_file.exists():
            raise SoybeanModelUnavailableError(
                f'Trained Soybean model metrics not found at {metrics_file}.'
            )

        try:
            import xgboost as xgb

            booster = xgb.Booster({'nthread': 1})
            booster.load_model(str(xgb_file))
            metrics_payload = json.loads(metrics_file.read_text(encoding='utf-8'))
            raw_best_it = booster.attributes().get('best_iteration')
            best_iteration = (
                int(raw_best_it)
                if raw_best_it is not None
                else int(metrics_payload.get('best_params', {}).get('best_iteration', 0) or 0)
            )
        except Exception as exc:
            raise SoybeanModelUnavailableError(
                f'Failed to load Soybean XGBoost artifacts from {model_dir}: {exc}'
            ) from exc

        # Validate exact trained feature ordering matches FEATURE_COLS
        loaded_features = list(booster.feature_names or [])
        if loaded_features and loaded_features != FEATURE_COLS:
            raise SoybeanModelUnavailableError(
                'Feature schema mismatch between loaded xgboost_model.json and inference pipeline.'
            )

        # Load training-time categorical vocabularies & eligible series from static runtime_metadata.json when available
        store = get_parquet_store()
        soy_df = store['by_commodity']['soybean']
        dm_to_apmc = store.get('dm_to_apmc', {})
        backend_root = Path(__file__).resolve().parent.parent.parent
        meta_candidates = [
            model_dir / 'runtime_metadata.json',
            backend_root / 'artifacts' / 'soybean' / 'runtime_metadata.json',
        ]
        meta_file = next((p for p in meta_candidates if p.exists()), None)

        eligible_series: dict[tuple[str, str], list[dict[str, Any]]] = {}
        if meta_file is not None:
            rt_meta = json.loads(meta_file.read_text(encoding='utf-8'))
            raw_cats = rt_meta.get('cat_categories', {})
            cat_dtypes = {
                c: pd.CategoricalDtype(categories=list(raw_cats.get(c, [])), ordered=False)
                for c in CAT_COLS
            }
            if not soy_df.empty:
                series_agg = soy_df.groupby(['District', 'Market', 'Variety', 'Grade'], sort=False, observed=True).agg(
                    cnt=('Modal_Price', 'size'),
                    max_d=('Arrival_Date', 'max'),
                )
                series_stats = {
                    (str(k[0]), str(k[1]), str(k[2]), str(k[3])): (int(cnt_v), max_v)
                    for k, cnt_v, max_v in zip(
                        series_agg.index.tolist(),
                        series_agg['cnt'].tolist(),
                        series_agg['max_d'].tolist(),
                    )
                }
            else:
                series_stats = {}

            for item in rt_meta.get('eligible_series', []):
                dist = str(item['district'])
                mkt = str(item['market'])
                var = str(item['variety'])
                grd = str(item['grade'])
                key = (dist, mkt)
                apmc = dm_to_apmc.get(key)
                if not apmc:
                    continue
                cnt_val, max_dt = series_stats.get((dist, mkt, var, grd), (0, date.min))
                if cnt_val <= 0:
                    continue
                eligible_series.setdefault(key, []).append(
                    {
                        'apmc_code': str(apmc),
                        'district': dist,
                        'market': mkt,
                        'variety': var,
                        'grade': grd,
                        'count': cnt_val,
                        'latest_date': max_dt,
                    }
                )
            tier_markets = set(eligible_series.keys())
        else:
            tier_markets = _compute_tier_markets(soy_df)
            train_cats: dict[str, set[str]] = {c: set() for c in CAT_COLS}

            for (dist, mkt, var, grd), grp in soy_df.groupby(['District', 'Market', 'Variety', 'Grade'], observed=True):
                if (str(dist), str(mkt)) not in tier_markets:
                    continue
                tr_cnt = int((grp['Arrival_Date'] <= TRAIN_CUTOFF).sum())
                if tr_cnt < MIN_SERIES_TRAIN_ROWS:
                    continue
                train_cats['District'].add(str(dist))
                train_cats['Market'].add(str(mkt))
                train_cats['Variety'].add(str(var))
                train_cats['Grade'].add(str(grd))
                key = (str(dist), str(mkt))
                apmc = str(grp['apmc_code'].iloc[0])
                eligible_series.setdefault(key, []).append(
                    {
                        'apmc_code': apmc,
                        'district': str(dist),
                        'market': str(mkt),
                        'variety': str(var),
                        'grade': str(grd),
                        'count': int(len(grp)),
                        'latest_date': grp['Arrival_Date'].max(),
                    }
                )

            cat_dtypes = {
                c: pd.CategoricalDtype(categories=sorted(train_cats[c]), ordered=False)
                for c in CAT_COLS
            }

        for key in eligible_series:
            eligible_series[key].sort(key=lambda s: (s['latest_date'], s['count']), reverse=True)

        sample_codes = [
            f"{v[0]['market']} ({v[0]['apmc_code']})"
            for _, v in sorted(eligible_series.items(), key=lambda kv: (kv[1][0]['latest_date'], kv[1][0]['count']), reverse=True)[:8]
        ]

        _MODEL_BUNDLE = {
            'booster': booster,
            'best_iteration': best_iteration,
            'metrics_payload': metrics_payload,
            'cat_dtypes': cat_dtypes,
            'tier_markets': tier_markets,
            'eligible_series': eligible_series,
            'sample_codes': sample_codes,
            'prediction_cache': {},
        }
        _MODEL_DIR_KEY = dir_key
        return _MODEL_BUNDLE


def predict_soybean_series(
    apmc_code: str | None = None,
    variety: str | None = None,
    grade: str | None = None,
    synthetic_excluded: int = 0,
) -> ForecastReportOut:
    """
    Generate prediction using trained models/soybean/xgboost_model.json strictly at
    (District, Market, Variety, Grade) granularity for eligible Tier-1/Tier-2 Maharashtra mandis.
    """
    bundle = get_soybean_model_bundle()
    metrics_payload = bundle['metrics_payload']
    pooled_test = metrics_payload['splits']['test_2024_2025']
    pooled_xgb = pooled_test['xgboost']
    pooled_last = pooled_test['last_observed']

    def _unavailable(reason: str, m_code: str | None = None, m_name: str = 'Select Eligible Soybean Mandi') -> ForecastReportOut:
        return ForecastReportOut(
            commodity_slug='soybean',
            commodity_name='Soybean',
            mandi_code=m_code,
            mandi_name=m_name,
            forecast_horizon_label=HORIZON_DESCRIPTION,
            model_status='unavailable',
            model_name='Soybean Panel XGBoost (Tier-1/2 Next-Observation Model)',
            observations_count=0,
            sufficiency_threshold=MIN_ORIGIN_HISTORY_ROWS,
            status_reason=reason,
            data_classification='genuine',
            synthetic_records_excluded=synthetic_excluded,
            is_historical=True,
            evaluation=ForecastEvaluationOut(
                validation_method='Chronological 2015–2022 Train / 2023 Val / 2024–2025 Unseen Test (Pooled 134 Markets)',
                folds_evaluated=1,
                test_observations=pooled_xgb['n_obs'],
                model_mae=pooled_xgb['mae'],
                model_rmse=pooled_xgb['rmse'],
                baseline_mae=pooled_last['mae'],
                baseline_rmse=pooled_last['rmse'],
                mae_improvement_pct=metrics_payload['test_outperformance']['mae_improvement_vs_last_obs_pct'],
                beats_baseline=metrics_payload['test_outperformance']['genuinely_outperforms_both_baselines'],
                uncertainty_estimated=False,
                uncertainty_note='Select an eligible Tier-1/Tier-2 Maharashtra Soybean mandi to compute market-specific predictions.',
            ),
            backtest=[],
            forecast_horizon=[],
            eligible_mandis_sample=bundle['sample_codes'],
        )

    if not apmc_code or apmc_code.strip().upper() == 'ALL':
        return _unavailable(
            'Soybean XGBoost requires a specific eligible Maharashtra mandi (District + Market + Variety + Grade granularity). '
            f"Choose one of {len(bundle['eligible_series'])} eligible Tier-1/Tier-2 markets (e.g. {', '.join(bundle['sample_codes'][:4])})."
        )

    resolved_mandi = resolve_apmc_code(apmc_code)
    if not resolved_mandi:
        return _unavailable(
            f"Mandi '{apmc_code}' was not found in the processed Maharashtra AGMARKNET dataset. "
            'Forecasts are restricted to the 134 eligible Tier-1/Tier-2 Maharashtra Soybean markets.',
            m_code=apmc_code,
            m_name=apmc_code,
        )

    key = (resolved_mandi['district'], resolved_mandi['name'])
    series_options = bundle['eligible_series'].get(key)
    if not series_options:
        return _unavailable(
            f"Mandi '{resolved_mandi['name']}' ({resolved_mandi['district']}) is outside the 134 eligible Tier-1/Tier-2 Soybean markets "
            'and lacks sufficient multi-period training/evaluation history for genuine XGBoost inference.',
            m_code=resolved_mandi['apmc_code'],
            m_name=resolved_mandi['name'],
        )

    chosen = None
    if variety or grade:
        for opt in series_options:
            v_ok = (not variety) or (opt['variety'].lower() == variety.strip().lower())
            g_ok = (not grade) or (opt['grade'].lower() == grade.strip().lower())
            if v_ok and g_ok:
                chosen = opt
                break
        if chosen is None:
            avail = ', '.join(f"{o['variety']}|{o['grade']}" for o in series_options)
            return _unavailable(
                f"Series Variety='{variety or '*'}', Grade='{grade or '*'}' is not eligible at {resolved_mandi['name']}. "
                f'Eligible series here: {avail}.',
                m_code=resolved_mandi['apmc_code'],
                m_name=resolved_mandi['name'],
            )
    else:
        chosen = series_options[0]

    pred_cache = bundle.setdefault('prediction_cache', {})
    cache_key = (chosen['apmc_code'], chosen['variety'], chosen['grade'])
    cached_report = pred_cache.get(cache_key)
    if cached_report is not None:
        return cached_report.model_copy(update={'synthetic_records_excluded': synthetic_excluded})

    store = get_parquet_store()
    soy_df = store['by_commodity']['soybean']
    raw_series = soy_df[
        (soy_df['District'] == chosen['district'])
        & (soy_df['Market'] == chosen['market'])
        & (soy_df['Variety'] == chosen['variety'])
        & (soy_df['Grade'] == chosen['grade'])
    ].sort_values('Arrival_Date')

    feat_df = _compute_causal_features(raw_series)
    valid_feats = feat_df.dropna(
        subset=['roll_mean_15', 'pre_origin_roll_mean_7', 'modal_lag_7', 'days_since_prev_obs']
    ).copy()
    if valid_feats.empty:
        return _unavailable(
            f"Series {chosen['market']} ({chosen['variety']} | {chosen['grade']}) has insufficient lag-15 history.",
            m_code=chosen['apmc_code'],
            m_name=chosen['market'],
        )

    for col in CAT_COLS:
        valid_feats[col] = pd.Categorical(valid_feats[col].astype(str), dtype=bundle['cat_dtypes'][col])

    import xgboost as xgb

    dmat = xgb.DMatrix(valid_feats[FEATURE_COLS], enable_categorical=True)
    it_end = int(bundle['best_iteration']) + 1 if bundle['best_iteration'] > 0 else 0
    valid_feats['pred_delta'] = (
        bundle['booster'].predict(dmat, iteration_range=(0, it_end))
        if it_end > 0
        else bundle['booster'].predict(dmat)
    )
    del dmat
    valid_feats['pred_modal'] = valid_feats['modal_origin'] + valid_feats['pred_delta']

    # Build 2024-2025 OOS evaluation exclusively for next observation within 1..7 calendar days
    valid_feats['next_date'] = valid_feats['Arrival_Date'].shift(-1)
    valid_feats['next_modal'] = valid_feats['Modal_Price'].shift(-1)
    valid_feats['horizon_days'] = (
        pd.to_datetime(valid_feats['next_date']) - pd.to_datetime(valid_feats['Arrival_Date'])
    ).dt.days

    test_pairs = valid_feats[
        (valid_feats['Arrival_Date'] >= TEST_START)
        & valid_feats['next_date'].notna()
        & (valid_feats['horizon_days'] >= 1)
        & (valid_feats['horizon_days'] <= MAX_HORIZON_DAYS)
    ].copy()

    if len(test_pairs) > 0:
        ya = test_pairs['next_modal'].to_numpy(dtype=float)
        yx = test_pairs['pred_modal'].to_numpy(dtype=float)
        yb = test_pairs['modal_origin'].to_numpy(dtype=float)
        series_mae = round(_mae(ya, yx), 2)
        series_rmse = round(_rmse(ya, yx), 2)
        series_base_mae = round(_mae(ya, yb), 2)
        series_base_rmse = round(_rmse(ya, yb), 2)
        mae_imp = round(((series_base_mae - series_mae) / series_base_mae) * 100.0, 2) if series_base_mae > 0 else 0.0
        beats = series_mae < series_base_mae

        resids = ya - yx
        has_uncertainty = len(resids) >= 15
        if has_uncertainty:
            q10 = float(np.quantile(resids, 0.10))
            q90 = float(np.quantile(resids, 0.90))
            unc_note = (
                f'Empirical 10th–90th percentile error band computed from {len(resids)} out-of-sample (2024–2025) '
                'next-observation predictions on this exact series.'
            )
        else:
            q10 = q90 = 0.0
            unc_note = f'Only {len(resids)} test pairs in 2024–2025; uncertainty interval omitted (<15 residuals).'

        tail20 = test_pairs.tail(20)
        bt_points = [
            BacktestPointOut(
                observation_date=n_dt,
                actual_modal_price=round(float(n_mod), 2),
                model_predicted_price=round(float(p_mod), 2),
                baseline_predicted_price=round(float(b_mod), 2),
            )
            for n_dt, n_mod, p_mod, b_mod in zip(
                tail20['next_date'].tolist(),
                tail20['next_modal'].tolist(),
                tail20['pred_modal'].tolist(),
                tail20['modal_origin'].tolist(),
            )
        ]
    else:
        series_mae = pooled_xgb['mae']
        series_rmse = pooled_xgb['rmse']
        series_base_mae = pooled_last['mae']
        series_base_rmse = pooled_last['rmse']
        mae_imp = metrics_payload['test_outperformance']['mae_improvement_vs_last_obs_pct']
        beats = metrics_payload['test_outperformance']['genuinely_outperforms_both_baselines']
        has_uncertainty = False
        q10 = q90 = 0.0
        unc_note = 'Series-specific 2024–2025 pairs unavailable; displaying pooled model evaluation metrics.'
        bt_points = []

    # Latest origin row inference for next observation (within 1-7 calendar days)
    latest_row = valid_feats.iloc[-1]
    origin_dt: date = latest_row['Arrival_Date']
    last_obs_price = round(float(latest_row['modal_origin']), 2)
    pred_delta = round(float(latest_row['pred_delta']), 2)
    pred_price = round(last_obs_price + pred_delta, 2)

    recent_gaps = valid_feats['days_since_prev_obs'].dropna()
    recent_gaps = recent_gaps[(recent_gaps >= 1) & (recent_gaps <= MAX_HORIZON_DAYS)]
    typical_next_days = int(round(float(recent_gaps.tail(30).median()))) if not recent_gaps.empty else 1
    typical_next_days = max(1, min(MAX_HORIZON_DAYS, typical_next_days))

    lower_b = round(max(1.0, pred_price + q10), 2) if has_uncertainty else None
    upper_b = round(pred_price + q90, 2) if has_uncertainty else None

    horizon_pts = [
        ForecastHorizonPointOut(
            forecast_date=origin_dt + timedelta(days=typical_next_days),
            horizon_day=typical_next_days,
            predicted_modal_price=pred_price,
            lower_bound=lower_b,
            upper_bound=upper_b,
            baseline_price=last_obs_price,
            horizon_label=f'Next available observation within 1–7 days (typical gap ~{typical_next_days}d)',
        )
    ]

    stale_note = ''
    if (store['max_date'] - origin_dt).days > 30:
        stale_note = (
            f" Note: Series {chosen['variety']} | {chosen['grade']} last reported on {origin_dt}; "
            'subsequent 2025 observations at this mandi reported under a different grade/variety and were kept separate.'
        )

    status_reason = (
        f"Loaded trained Soybean XGBRegressor (xgboost_model.json) on series "
        f"{chosen['district']} / {chosen['market']} ({chosen['variety']} | {chosen['grade']}, "
        f"{len(raw_series)} genuine observations from {raw_series['Arrival_Date'].min()} to {origin_dt}). "
        f"Origin price INR {last_obs_price}/qtl + predicted delta {pred_delta:+.2f} -> INR {pred_price}/qtl "
        f"for the NEXT AVAILABLE market observation within 1–7 calendar days (not a fixed 7-day target). "
        f"Global 2024–2025 test (n={pooled_xgb['n_obs']:,}): XGB MAE INR {pooled_xgb['mae']} vs LastObs INR {pooled_last['mae']}."
        + stale_note
    )

    report = ForecastReportOut(
        commodity_slug='soybean',
        commodity_name='Soybean',
        mandi_code=chosen['apmc_code'],
        mandi_name=f"{chosen['market']} ({chosen['district']})",
        variety=chosen['variety'],
        grade=chosen['grade'],
        origin_date=origin_dt,
        last_observed_modal_price=last_obs_price,
        predicted_delta=pred_delta,
        predicted_modal_price=pred_price,
        forecast_horizon_label=HORIZON_DESCRIPTION,
        model_status='xgboost_ready',
        model_name='Soybean Panel XGBoost (models/soybean/xgboost_model.json)',
        observations_count=int(len(raw_series)),
        sufficiency_threshold=MIN_ORIGIN_HISTORY_ROWS,
        status_reason=status_reason,
        data_classification='genuine',
        synthetic_records_excluded=synthetic_excluded,
        is_historical=True,
        evaluation=ForecastEvaluationOut(
            validation_method=f"2024–2025 OOS Series Backtest ({len(test_pairs)} next-obs pairs) · Pooled Model Test MAE ₹{pooled_xgb['mae']} vs Baseline ₹{pooled_last['mae']}",
            folds_evaluated=1,
            test_observations=int(len(test_pairs)),
            model_mae=series_mae,
            model_rmse=series_rmse,
            baseline_mae=series_base_mae,
            baseline_rmse=series_base_rmse,
            mae_improvement_pct=mae_imp,
            beats_baseline=beats,
            uncertainty_estimated=has_uncertainty,
            uncertainty_note=unc_note,
        ),
        backtest=bt_points,
        forecast_horizon=horizon_pts,
        eligible_mandis_sample=bundle['sample_codes'],
    )
    with _MODEL_LOCK:
        if len(pred_cache) >= 64:
            pred_cache.pop(next(iter(pred_cache)))
        pred_cache[cache_key] = report
    return report

from __future__ import annotations

import json
import math
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import pyarrow.parquet as pq
from sklearn.metrics import mean_absolute_error, r2_score, root_mean_squared_error
from xgboost import XGBRegressor

PROCESSED_PARQUET = Path(r"D:\sipna hackthon\dataset\processed\maharashtra_target_commodities.parquet")
MODEL_DIR = Path(r"D:\sipna hackthon\models\soybean")

VIDARBHA_DISTRICTS = {"Akola", "Amravati", "Nagpur", "Washim", "Yavatmal"}
MAX_HORIZON_DAYS = 7
TRAIN_CUTOFF = pd.Timestamp("2022-12-31")
VAL_START = pd.Timestamp("2023-01-01")
VAL_END = pd.Timestamp("2023-12-31")
TEST_START = pd.Timestamp("2024-01-01")
TEST_END = pd.Timestamp("2025-12-31")

SEED = 42


def guarded_mape(y_true: np.ndarray, y_pred: np.ndarray, floor: float = 1.0) -> float | None:
    mask = np.isfinite(y_true) & np.isfinite(y_pred) & (np.abs(y_true) >= floor)
    if not np.any(mask):
        return None
    return float(np.mean(np.abs((y_true[mask] - y_pred[mask]) / y_true[mask])) * 100.0)


def compute_metrics(y_true: np.ndarray, y_pred: np.ndarray, actual_delta: np.ndarray, pred_delta: np.ndarray) -> dict:
    mae = float(mean_absolute_error(y_true, y_pred))
    rmse = float(root_mean_squared_error(y_true, y_pred))
    mape = guarded_mape(y_true, y_pred, floor=1.0)
    r2_level = float(r2_score(y_true, y_pred)) if len(y_true) >= 2 and np.var(y_true) > 0 else None
    r2_delta = float(r2_score(actual_delta, pred_delta)) if len(actual_delta) >= 2 and np.var(actual_delta) > 0 else None
    return {
        "n_obs": int(len(y_true)),
        "mae": round(mae, 2),
        "rmse": round(rmse, 2),
        "mape_pct": round(mape, 4) if mape is not None else None,
        "r2": round(r2_level, 5) if r2_level is not None else None,
        "r2_delta": round(r2_delta, 5) if r2_delta is not None else None,
    }


def assign_market_tiers(df: pd.DataFrame) -> pd.DataFrame:
    """Apply the Tier-1 and Tier-2 market eligibility criteria defined in the Model Readiness Audit."""
    rows = []
    for (dist, mkt), g in df.groupby(["District", "Market"], observed=True):
        dates = pd.Series(g["Arrival_Date"].drop_duplicates().sort_values().to_numpy())
        gaps = dates.diff().dt.days.dropna()
        med_gap = float(gaps.median()) if len(gaps) else np.nan
        yr = g["Arrival_Date"].dt.year
        tr = int((yr <= 2022).sum())
        va = int((yr == 2023).sum())
        te = int((yr >= 2024).sum())
        if tr >= 500 and va >= 60 and te >= 120 and pd.notna(med_gap) and med_gap <= 5.0:
            tier = "Tier_1"
        elif tr >= 200 and va >= 25 and te >= 50 and pd.notna(med_gap) and med_gap <= 14.0:
            tier = "Tier_2"
        else:
            tier = "Ineligible"
        rows.append({"District": dist, "Market": mkt, "Market_Tier": tier})
    tier_df = pd.DataFrame(rows)
    return df.merge(tier_df, on=["District", "Market"], how="left")


def build_series_features_and_targets(df: pd.DataFrame) -> tuple[pd.DataFrame, dict]:
    """
    Build strictly causal features at forecast origin row i (time t_i)
    for target observation at row i+1 (time t_{i+1}, 1 <= t_{i+1} - t_i <= 7 days).
    Zero future observations are accessed when computing features or rolling averages.
    """
    series_frames: list[pd.DataFrame] = []
    dropped_boundary_pairs = 0
    excluded_sparse_series = 0
    eligible_series_count = 0

    for (dist, mkt, var, grd), g in df.groupby(["District", "Market", "Variety", "Grade"], observed=True):
        g = g.sort_values("Arrival_Date").reset_index(drop=True)
        tr_cnt = int((g["Arrival_Date"] <= TRAIN_CUTOFF).sum())
        if tr_cnt < 30:
            excluded_sparse_series += 1
            continue
        eligible_series_count += 1

        p = g["Modal_Price"].astype(float)
        d = g["Arrival_Date"]

        # Historical prices AT or BEFORE origin i (shifted so lag_k uses i - k strictly)
        g["modal_origin"] = p
        g["modal_lag_1"] = p.shift(1)
        g["modal_lag_2"] = p.shift(2)
        g["modal_lag_3"] = p.shift(3)
        g["modal_lag_7"] = p.shift(7)

        # Previous price changes strictly <= origin i
        g["change_1"] = p - p.shift(1)
        g["change_2"] = p.shift(1) - p.shift(2)
        g["change_3"] = p - p.shift(3)
        g["change_7"] = p - p.shift(7)
        g["pct_change_1"] = np.where(p.shift(1) > 0, (p - p.shift(1)) / p.shift(1) * 100.0, np.nan)
        g["pct_change_7"] = np.where(p.shift(7) > 0, (p - p.shift(7)) / p.shift(7) * 100.0, np.nan)

        # Shift by 0 wrt origin (= shift by 1 wrt target i+1): causal rolling windows ending at i.
        # Compute prior-only rolling stats BEFORE origin (shift(1).rolling) AND origin-inclusive rolling stats
        # ending AT origin i so every value is strictly <= Origin_Date.
        g["roll_mean_3"] = p.rolling(window=3, min_periods=3).mean()
        g["roll_mean_7"] = p.rolling(window=7, min_periods=7).mean()
        g["roll_mean_15"] = p.rolling(window=15, min_periods=15).mean()
        g["roll_std_3"] = p.rolling(window=3, min_periods=3).std(ddof=1).fillna(0.0)
        g["roll_std_7"] = p.rolling(window=7, min_periods=7).std(ddof=1).fillna(0.0)
        g["roll_std_15"] = p.rolling(window=15, min_periods=15).std(ddof=1).fillna(0.0)

        # Strict pre-origin rolling 7 mean (shift(1) before rolling) as additional trend context
        g["pre_origin_roll_mean_7"] = p.shift(1).rolling(window=7, min_periods=7).mean()
        g["dist_from_ma3"] = p - g["roll_mean_3"]
        g["dist_from_ma7"] = p - g["roll_mean_7"]
        g["dist_from_ma15"] = p - g["roll_mean_15"]

        # Calendar & gap timing strictly known at origin i
        g["days_since_prev_obs"] = (d - d.shift(1)).dt.days
        g["days_since_lag_7"] = (d - d.shift(7)).dt.days
        g["origin_month"] = d.dt.month
        g["origin_day_of_week"] = d.dt.dayofweek
        doy = d.dt.dayofyear
        g["season_sin"] = np.sin(2.0 * math.pi * doy / 365.25)
        g["season_cos"] = np.cos(2.0 * math.pi * doy / 365.25)
        # Season indicator: 1=Kharif Peak (Oct-Dec), 2=Post-Harvest (Jan-Mar), 3=Summer (Apr-Jun), 4=Monsoon Lean (Jul-Sep)
        g["agri_season_code"] = np.select(
            [d.dt.month.isin([10, 11, 12]), d.dt.month.isin([1, 2, 3]), d.dt.month.isin([4, 5, 6])],
            [1, 2, 3],
            default=4,
        )

        # Intra-day min/max spread ratio known at origin i (NaN preserved if Min_Price is NULL)
        g["origin_spread_pct"] = np.where(
            g["Min_Price"].notna() & (g["Min_Price"] > 0) & g["Max_Price"].notna(),
            (g["Max_Price"] - g["Min_Price"]) / p * 100.0,
            np.nan,
        )

        # Future target: next available observation i + 1
        g["Target_Date"] = d.shift(-1)
        g["Actual_Future_Modal_Price"] = p.shift(-1)
        g["Horizon_Days"] = (g["Target_Date"] - d).dt.days
        g["target_delta"] = g["Actual_Future_Modal_Price"] - p
        g["Target_Soft_Anomaly_Flag"] = g["Any_Anomaly_Flag"].shift(-1).fillna(False).astype(bool)

        # Valid target requires next observation within 1..7 calendar days & complete causal history (lag 15)
        valid = (
            g["Target_Date"].notna()
            & (g["Horizon_Days"] >= 1)
            & (g["Horizon_Days"] <= MAX_HORIZON_DAYS)
            & g["roll_mean_15"].notna()
            & g["pre_origin_roll_mean_7"].notna()
            & g["modal_lag_7"].notna()
            & g["days_since_prev_obs"].notna()
        )
        g_valid = g[valid].copy()
        if g_valid.empty:
            continue

        # Enforce zero cross-split target leakage at chronological boundaries:
        # Train pairs must end <= 2022-12-31; Val pairs must originate in 2023 AND end <= 2023-12-31
        cross_train_val = (g_valid["Arrival_Date"] <= TRAIN_CUTOFF) & (g_valid["Target_Date"] > TRAIN_CUTOFF)
        cross_val_test = (
            (g_valid["Arrival_Date"] >= VAL_START)
            & (g_valid["Arrival_Date"] <= VAL_END)
            & (g_valid["Target_Date"] > VAL_END)
        )
        boundary_drop = cross_train_val | cross_val_test
        dropped_boundary_pairs += int(boundary_drop.sum())
        g_valid = g_valid[~boundary_drop].copy()

        if not g_valid.empty:
            series_frames.append(g_valid)

    panel = pd.concat(series_frames, ignore_index=True)
    meta = {
        "eligible_series_count": eligible_series_count,
        "excluded_sparse_series": excluded_sparse_series,
        "dropped_boundary_pairs": dropped_boundary_pairs,
    }
    return panel, meta


def main() -> None:
    MODEL_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Load processed clean Soybean dataset
    soy_tbl = pq.read_table(PROCESSED_PARQUET, filters=[("Commodity", "=", "Soybean")])
    raw_soy = soy_tbl.to_pandas()
    del soy_tbl
    raw_soy = raw_soy[~raw_soy["Excluded_From_Clean"]].copy()
    raw_soy["Arrival_Date"] = pd.to_datetime(raw_soy["Arrival_Date"])

    tiered = assign_market_tiers(raw_soy)
    eligible = tiered[tiered["Market_Tier"].isin(["Tier_1", "Tier_2"])].copy()

    # 2. Feature engineering & target construction
    panel, prep_meta = build_series_features_and_targets(eligible)
    panel["Origin_Date"] = panel["Arrival_Date"]
    panel["Is_Vidarbha_5"] = panel["District"].isin(VIDARBHA_DISTRICTS)
    panel["Soft_Anomaly_Origin_Or_Target"] = (
        panel["Any_Anomaly_Flag"].astype(bool) | panel["Target_Soft_Anomaly_Flag"].astype(bool)
    )

    cat_cols = ["District", "Market", "Variety", "Grade"]
    num_cols = [
        "modal_origin",
        "modal_lag_1",
        "modal_lag_2",
        "modal_lag_3",
        "modal_lag_7",
        "roll_mean_3",
        "roll_mean_7",
        "roll_mean_15",
        "roll_std_3",
        "roll_std_7",
        "roll_std_15",
        "pre_origin_roll_mean_7",
        "dist_from_ma3",
        "dist_from_ma7",
        "dist_from_ma15",
        "change_1",
        "change_2",
        "change_3",
        "change_7",
        "pct_change_1",
        "pct_change_7",
        "days_since_prev_obs",
        "days_since_lag_7",
        "origin_month",
        "origin_day_of_week",
        "season_sin",
        "season_cos",
        "agri_season_code",
        "origin_spread_pct",
    ]
    feature_cols = cat_cols + num_cols

    # 3. Strict chronological splits by Origin_Date
    train_df = panel[panel["Origin_Date"] <= TRAIN_CUTOFF].copy()
    val_df = panel[(panel["Origin_Date"] >= VAL_START) & (panel["Origin_Date"] <= VAL_END)].copy()
    test_df = panel[(panel["Origin_Date"] >= TEST_START) & (panel["Origin_Date"] <= TEST_END)].copy()

    # Fit categorical vocabularies STRICTLY from Training split (zero val/test leakage)
    for col in cat_cols:
        train_cats = sorted(train_df[col].astype(str).unique().tolist())
        dtype = pd.CategoricalDtype(categories=train_cats, ordered=False)
        train_df[col] = pd.Categorical(train_df[col].astype(str), dtype=dtype)
        val_df[col] = pd.Categorical(val_df[col].astype(str), dtype=dtype)
        test_df[col] = pd.Categorical(test_df[col].astype(str), dtype=dtype)

    X_train, y_train_delta = train_df[feature_cols], train_df["target_delta"].to_numpy()
    X_val, y_val_delta = val_df[feature_cols], val_df["target_delta"].to_numpy()
    X_test, y_test_delta = test_df[feature_cols], test_df["target_delta"].to_numpy()

    # 4. Focused, small hyperparameter grid tuned ONLY on Validation 2023
    param_grid = [
        {"max_depth": 3, "min_child_weight": 30, "learning_rate": 0.03, "reg_lambda": 5.0, "reg_alpha": 1.0, "subsample": 0.8, "colsample_bytree": 0.8},
        {"max_depth": 3, "min_child_weight": 80, "learning_rate": 0.03, "reg_lambda": 10.0, "reg_alpha": 2.0, "subsample": 0.8, "colsample_bytree": 0.8},
        {"max_depth": 4, "min_child_weight": 50, "learning_rate": 0.03, "reg_lambda": 10.0, "reg_alpha": 2.0, "subsample": 0.8, "colsample_bytree": 0.8},
        {"max_depth": 4, "min_child_weight": 120, "learning_rate": 0.02, "reg_lambda": 15.0, "reg_alpha": 3.0, "subsample": 0.8, "colsample_bytree": 0.7},
        {"max_depth": 5, "min_child_weight": 100, "learning_rate": 0.02, "reg_lambda": 15.0, "reg_alpha": 3.0, "subsample": 0.8, "colsample_bytree": 0.7},
        {"max_depth": 2, "min_child_weight": 50, "learning_rate": 0.03, "reg_lambda": 10.0, "reg_alpha": 2.0, "subsample": 0.8, "colsample_bytree": 0.8},
    ]

    best_model = None
    best_cfg = None
    best_val_mae = float("inf")
    tuning_log = []

    for idx, cfg in enumerate(param_grid, 1):
        model = XGBRegressor(
            n_estimators=1500,
            early_stopping_rounds=50,
            eval_metric="mae",
            tree_method="hist",
            enable_categorical=True,
            random_state=SEED,
            n_jobs=4,
            **cfg,
        )
        model.fit(
            X_train,
            y_train_delta,
            eval_set=[(X_val, y_val_delta)],
            verbose=False,
        )
        val_pred_delta = model.predict(X_val)
        val_pred_price = val_df["modal_origin"].to_numpy() + val_pred_delta
        val_actual_price = val_df["Actual_Future_Modal_Price"].to_numpy()
        val_mae = float(mean_absolute_error(val_actual_price, val_pred_price))
        val_rmse = float(root_mean_squared_error(val_actual_price, val_pred_price))
        best_iter = int(getattr(model, "best_iteration", cfg.get("n_estimators", 100)))
        tuning_log.append(
            {
                "config_id": idx,
                "params": cfg,
                "best_iteration": best_iter,
                "val_mae": round(val_mae, 2),
                "val_rmse": round(val_rmse, 2),
            }
        )
        print(f"[tune {idx}/{len(param_grid)}] depth={cfg['max_depth']} mcw={cfg['min_child_weight']} -> best_iter={best_iter} | Val MAE={val_mae:.2f}, RMSE={val_rmse:.2f}", flush=True)
        if val_mae < best_val_mae:
            best_val_mae = val_mae
            best_model = model
            best_cfg = {**cfg, "best_iteration": best_iter}

    assert best_model is not None and best_cfg is not None

    # Save native XGBoost model
    xgb_path = MODEL_DIR / "xgboost_model.json"
    best_model.save_model(str(xgb_path))

    # 5. Evaluate all 3 approaches on Train / Val / Test
    def eval_split(split_df: pd.DataFrame, X_s: pd.DataFrame) -> tuple[dict, np.ndarray, np.ndarray]:
        y_act = split_df["Actual_Future_Modal_Price"].to_numpy()
        y_orig = split_df["modal_origin"].to_numpy()
        y_act_delta = split_df["target_delta"].to_numpy()
        roll7_pred = split_df["roll_mean_7"].to_numpy()

        xgb_delta = best_model.predict(X_s)
        xgb_price = y_orig + xgb_delta

        m_last = compute_metrics(y_act, y_orig, y_act_delta, np.zeros_like(y_act_delta))
        m_roll7 = compute_metrics(y_act, roll7_pred, y_act_delta, roll7_pred - y_orig)
        m_xgb = compute_metrics(y_act, xgb_price, y_act_delta, xgb_delta)
        return {"last_observed": m_last, "rolling_7": m_roll7, "xgboost": m_xgb}, xgb_delta, xgb_price

    train_metrics, _, _ = eval_split(train_df, X_train)
    val_metrics, _, _ = eval_split(val_df, X_val)
    test_metrics, test_pred_delta, test_pred_price = eval_split(test_df, X_test)

    # Assemble test_predictions.csv
    test_out = pd.DataFrame(
        {
            "District": test_df["District"].astype(str),
            "Market": test_df["Market"].astype(str),
            "Variety": test_df["Variety"].astype(str),
            "Grade": test_df["Grade"].astype(str),
            "Market_Tier": test_df["Market_Tier"].astype(str),
            "Is_Vidarbha_5": test_df["Is_Vidarbha_5"].astype(bool),
            "Origin_Date": test_df["Origin_Date"].dt.date.astype(str),
            "Target_Date": test_df["Target_Date"].dt.date.astype(str),
            "Horizon_Days": test_df["Horizon_Days"].astype(int),
            "Days_Since_Prev_Obs": test_df["days_since_prev_obs"].astype(int),
            "Roll_Std_7": test_df["roll_std_7"].round(2),
            "Last_Observed_Modal_Price": test_df["modal_origin"].round(2),
            "Rolling_7_Avg_Price": test_df["roll_mean_7"].round(2),
            "Actual_Future_Modal_Price": test_df["Actual_Future_Modal_Price"].round(2),
            "Actual_Delta": test_df["target_delta"].round(2),
            "Predicted_Delta": np.round(test_pred_delta, 2),
            "Predicted_Modal_Price": np.round(test_pred_price, 2),
            "Residual": np.round(test_df["Actual_Future_Modal_Price"].to_numpy() - test_pred_price, 2),
            "XGB_Abs_Error": np.round(np.abs(test_df["Actual_Future_Modal_Price"].to_numpy() - test_pred_price), 2),
            "LastObs_Abs_Error": np.round(np.abs(test_df["Actual_Future_Modal_Price"].to_numpy() - test_df["modal_origin"].to_numpy()), 2),
            "Roll7_Abs_Error": np.round(np.abs(test_df["Actual_Future_Modal_Price"].to_numpy() - test_df["roll_mean_7"].to_numpy()), 2),
            "Soft_Anomaly_Flag": test_df["Soft_Anomaly_Origin_Or_Target"].astype(bool),
            "Market_Name_Changed_Nov2025": test_df["Market_Name_Changed_Nov2025"].astype(bool),
        }
    )
    preds_csv = MODEL_DIR / "test_predictions.csv"
    test_out.to_csv(preds_csv, index=False, encoding="utf-8")

    # 6. Detailed Slice Analysis on Unseen Test Set (2024-2025)
    # 6a. Clean vs Soft-flagged
    def slice_metrics(sub: pd.DataFrame) -> dict:
        if len(sub) == 0:
            return {}
        ya = sub["Actual_Future_Modal_Price"].to_numpy()
        y0 = sub["Last_Observed_Modal_Price"].to_numpy()
        yr7 = sub["Rolling_7_Avg_Price"].to_numpy()
        yx = sub["Predicted_Modal_Price"].to_numpy()
        return {
            "n_obs": int(len(sub)),
            "xgb_mae": round(float(mean_absolute_error(ya, yx)), 2),
            "xgb_rmse": round(float(root_mean_squared_error(ya, yx)), 2),
            "last_obs_mae": round(float(mean_absolute_error(ya, y0)), 2),
            "last_obs_rmse": round(float(root_mean_squared_error(ya, y0)), 2),
            "roll7_mae": round(float(mean_absolute_error(ya, yr7)), 2),
            "roll7_rmse": round(float(root_mean_squared_error(ya, yr7)), 2),
        }

    soft_split_metrics = {
        "clean_only": slice_metrics(test_out[~test_out["Soft_Anomaly_Flag"]]),
        "soft_flagged_only": slice_metrics(test_out[test_out["Soft_Anomaly_Flag"]]),
    }

    # 6b. By Horizon Days
    test_out["Horizon_Bucket"] = np.select(
        [test_out["Horizon_Days"] == 1, test_out["Horizon_Days"] == 2, test_out["Horizon_Days"] == 3],
        ["1d", "2d", "3d"],
        default="4_to_7d",
    )
    horizon_metrics = {
        hb: slice_metrics(test_out[test_out["Horizon_Bucket"] == hb])
        for hb in ["1d", "2d", "3d", "4_to_7d"]
    }

    # 6c. By District
    district_rows = []
    for dist, g in test_out.groupby("District"):
        m = slice_metrics(g)
        m["district"] = dist
        m["is_vidarbha_5"] = dist in VIDARBHA_DISTRICTS
        m["xgb_beats_last_obs_mae"] = m["xgb_mae"] < m["last_obs_mae"]
        district_rows.append(m)
    district_df = pd.DataFrame(district_rows).sort_values(["is_vidarbha_5", "xgb_mae"], ascending=[False, True])

    # 6d. By Market (with >= 50 test observations)
    market_rows = []
    for (dist, mkt), g in test_out.groupby(["District", "Market"]):
        m = slice_metrics(g)
        m["district"] = dist
        m["market"] = mkt
        m["is_vidarbha_5"] = dist in VIDARBHA_DISTRICTS
        m["mae_gain_vs_last"] = round(m["last_obs_mae"] - m["xgb_mae"], 2)
        market_rows.append(m)
    market_df = pd.DataFrame(market_rows)
    market_eval_50 = market_df[market_df["n_obs"] >= 50].sort_values("xgb_mae")
    best_markets = market_eval_50.head(10).to_dict(orient="records")
    worst_markets = market_eval_50.sort_values("xgb_mae", ascending=False).head(10).to_dict(orient="records")
    n_markets_xgb_beats_last = int((market_df["xgb_mae"] < market_df["last_obs_mae"]).sum())
    n_markets_xgb_beats_roll7 = int((market_df["xgb_mae"] < market_df["roll7_mae"]).sum())

    # 6e. Volatility regimes (terciles of Roll_Std_7)
    test_out["Vol_Regime"] = pd.qcut(test_out["Roll_Std_7"], q=3, labels=["Low_Volatility", "Medium_Volatility", "High_Volatility"], duplicates="drop")
    vol_metrics = {str(vr): slice_metrics(g) for vr, g in test_out.groupby("Vol_Regime", observed=True)}

    # 6f. Around November 2025 Gap (Pre-blackout Oct-Nov 4 vs Post-blackout Dec 3+ where Days_Since_Prev_Obs > 14d vs Normal 2025)
    o_dt = pd.to_datetime(test_out["Origin_Date"])
    pre_gap_2025 = test_out[(o_dt >= "2025-10-01") & (o_dt <= "2025-11-04")]
    post_gap_dec2025 = test_out[(o_dt >= "2025-12-03") & (o_dt <= "2025-12-31")]
    post_gap_stale_lag = post_gap_dec2025[post_gap_dec2025["Days_Since_Prev_Obs"] > 14]
    nov_gap_metrics = {
        "pre_blackout_oct_nov4_2025": slice_metrics(pre_gap_2025),
        "post_blackout_dec3_31_2025_all": slice_metrics(post_gap_dec2025),
        "post_blackout_first_obs_after_28d_gap": slice_metrics(post_gap_stale_lag),
    }

    # 7. Feature Importance
    booster = best_model.get_booster()
    gain_scores = booster.get_score(importance_type="gain")
    weight_scores = booster.get_score(importance_type="weight")
    fi_rows = []
    for col in feature_cols:
        fi_rows.append(
            {
                "feature": col,
                "gain": round(float(gain_scores.get(col, 0.0)), 4),
                "split_count": int(weight_scores.get(col, 0)),
            }
        )
    fi_df = pd.DataFrame(fi_rows).sort_values("gain", ascending=False).reset_index(drop=True)
    total_gain = fi_df["gain"].sum()
    fi_df["gain_share_pct"] = np.where(total_gain > 0, (fi_df["gain"] / total_gain * 100.0).round(2), 0.0)
    fi_csv = MODEL_DIR / "feature_importance.csv"
    fi_df.to_csv(fi_csv, index=False, encoding="utf-8")

    # 8. Plots (actual_vs_predicted.png, residual_distribution.png, feature_importance.png)
    # Plot 1: Actual vs Predicted (Scatter + Vidarbha Top Market Time Series Sample)
    fig, axes = plt.subplots(1, 2, figsize=(14, 5.5), dpi=140)
    sample_idx = np.random.default_rng(SEED).choice(len(test_out), size=min(8000, len(test_out)), replace=False)
    samp = test_out.iloc[sample_idx]
    axes[0].scatter(samp["Actual_Future_Modal_Price"], samp["Predicted_Modal_Price"], s=8, alpha=0.35, color="#1b5e20")
    lim_min = float(min(samp["Actual_Future_Modal_Price"].min(), samp["Predicted_Modal_Price"].min()))
    lim_max = float(max(samp["Actual_Future_Modal_Price"].max(), samp["Predicted_Modal_Price"].max()))
    axes[0].plot([lim_min, lim_max], [lim_min, lim_max], "--", color="#b71c1c", linewidth=1.2, label="Perfect Prediction (y=x)")
    axes[0].set_title(f"Test (2024-2025) Actual vs Predicted Soybean Price\nXGB MAE={test_metrics['xgboost']['mae']} vs LastObs MAE={test_metrics['last_observed']['mae']}")
    axes[0].set_xlabel("Actual Future Modal Price (INR/qtl)")
    axes[0].set_ylabel("Predicted Modal Price (INR/qtl)")
    axes[0].legend()
    axes[0].grid(alpha=0.25)

    akola_sub = test_out[(test_out["Market"] == "Akola") & (test_out["Variety"] == "Yellow") & (test_out["Grade"] == "FAQ")].copy()
    if len(akola_sub) > 10:
        akola_sub["Target_Dt"] = pd.to_datetime(akola_sub["Target_Date"])
        akola_sub = akola_sub.sort_values("Target_Dt")
        axes[1].plot(akola_sub["Target_Dt"], akola_sub["Actual_Future_Modal_Price"], label="Actual Price", color="#263238", linewidth=1.2)
        axes[1].plot(akola_sub["Target_Dt"], akola_sub["Predicted_Modal_Price"], label="XGBoost Predicted", color="#2e7d32", linewidth=1.0, alpha=0.85)
        axes[1].set_title("Akola (Yellow | FAQ) Out-of-Sample Trajectory (2024-2025)")
        axes[1].set_xlabel("Target Arrival Date")
        axes[1].set_ylabel("Modal Price (INR/qtl)")
        axes[1].legend()
        axes[1].grid(alpha=0.25)
    plt.tight_layout()
    plt.savefig(MODEL_DIR / "actual_vs_predicted.png")
    plt.close(fig)

    # Plot 2: Residual Distribution
    fig, axes = plt.subplots(1, 2, figsize=(13, 5), dpi=140)
    resids = test_out["Residual"].to_numpy()
    clipped = np.clip(resids, -800, 800)
    axes[0].hist(clipped, bins=60, color="#2e7d32", alpha=0.85, edgecolor="white")
    axes[0].axvline(0.0, color="#b71c1c", linestyle="--", linewidth=1.2)
    axes[0].axvline(float(np.mean(resids)), color="#ff6f00", linestyle=":", linewidth=1.2, label=f"Mean={np.mean(resids):.1f}")
    axes[0].set_title("Test Residual Distribution (Actual - Predicted, Clipped +-800)")
    axes[0].set_xlabel("Residual (INR/qtl)")
    axes[0].set_ylabel("Observation Count")
    axes[0].legend()
    axes[0].grid(alpha=0.25)

    vol_names = list(vol_metrics.keys())
    xgb_v_mae = [vol_metrics[v]["xgb_mae"] for v in vol_names]
    last_v_mae = [vol_metrics[v]["last_obs_mae"] for v in vol_names]
    x_pos = np.arange(len(vol_names))
    w = 0.35
    axes[1].bar(x_pos - w / 2, last_v_mae, w, label="Last Observed Baseline", color="#78909c")
    axes[1].bar(x_pos + w / 2, xgb_v_mae, w, label="XGBoost", color="#2e7d32")
    axes[1].set_xticks(x_pos)
    axes[1].set_xticklabels(vol_names)
    axes[1].set_title("Test MAE Across Volatility Regimes (2024-2025)")
    axes[1].set_ylabel("MAE (INR/qtl)")
    axes[1].legend()
    axes[1].grid(axis="y", alpha=0.25)
    plt.tight_layout()
    plt.savefig(MODEL_DIR / "residual_distribution.png")
    plt.close(fig)

    # Plot 3: Top Feature Importance (Gain)
    fig, ax = plt.subplots(figsize=(9, 6), dpi=140)
    top_fi = fi_df.head(15).iloc[::-1]
    ax.barh(top_fi["feature"], top_fi["gain_share_pct"], color="#2e7d32")
    ax.set_title("XGBoost Top 15 Feature Importances (Gain Share %)")
    ax.set_xlabel("Gain Share (%)")
    ax.grid(axis="x", alpha=0.25)
    plt.tight_layout()
    plt.savefig(MODEL_DIR / "feature_importance.png")
    plt.close(fig)

    # 9. Honest comparison verdict
    xgb_beats_last_mae = test_metrics["xgboost"]["mae"] < test_metrics["last_observed"]["mae"]
    xgb_beats_last_rmse = test_metrics["xgboost"]["rmse"] < test_metrics["last_observed"]["rmse"]
    xgb_beats_roll7_mae = test_metrics["xgboost"]["mae"] < test_metrics["rolling_7"]["mae"]
    xgb_beats_roll7_rmse = test_metrics["xgboost"]["rmse"] < test_metrics["rolling_7"]["rmse"]
    genuinely_outperforms_both = xgb_beats_last_mae and xgb_beats_last_rmse and xgb_beats_roll7_mae and xgb_beats_roll7_rmse

    mae_imp_last_pct = round((test_metrics["last_observed"]["mae"] - test_metrics["xgboost"]["mae"]) / test_metrics["last_observed"]["mae"] * 100.0, 2)
    rmse_imp_last_pct = round((test_metrics["last_observed"]["rmse"] - test_metrics["xgboost"]["rmse"]) / test_metrics["last_observed"]["rmse"] * 100.0, 2)
    mae_imp_roll7_pct = round((test_metrics["rolling_7"]["mae"] - test_metrics["xgboost"]["mae"]) / test_metrics["rolling_7"]["mae"] * 100.0, 2)
    rmse_imp_roll7_pct = round((test_metrics["rolling_7"]["rmse"] - test_metrics["xgboost"]["rmse"]) / test_metrics["rolling_7"]["rmse"] * 100.0, 2)

    metrics_payload = {
        "dataset": {
            "source_parquet": str(PROCESSED_PARQUET),
            "commodity": "Soybean",
            "granularity": "District + Market + Variety + Grade",
            "eligible_markets_count": int(eligible[["District", "Market"]].drop_duplicates().shape[0]),
            "eligible_series_count": prep_meta["eligible_series_count"],
            "excluded_sparse_series": prep_meta["excluded_sparse_series"],
            "dropped_boundary_pairs": prep_meta["dropped_boundary_pairs"],
            "max_horizon_days": MAX_HORIZON_DAYS,
        },
        "tuning_on_validation_2023": tuning_log,
        "selected_hyperparameters": best_cfg,
        "splits": {
            "train_through_2022": train_metrics,
            "validation_2023": val_metrics,
            "test_2024_2025": test_metrics,
        },
        "test_outperformance": {
            "beats_last_observed_mae": xgb_beats_last_mae,
            "beats_last_observed_rmse": xgb_beats_last_rmse,
            "beats_rolling_7_mae": xgb_beats_roll7_mae,
            "beats_rolling_7_rmse": xgb_beats_roll7_rmse,
            "genuinely_outperforms_both_baselines": genuinely_outperforms_both,
            "mae_improvement_vs_last_obs_pct": mae_imp_last_pct,
            "rmse_improvement_vs_last_obs_pct": rmse_imp_last_pct,
            "mae_improvement_vs_roll7_pct": mae_imp_roll7_pct,
            "rmse_improvement_vs_roll7_pct": rmse_imp_roll7_pct,
            "markets_where_xgb_beats_last_obs": f"{n_markets_xgb_beats_last} / {len(market_df)}",
            "markets_where_xgb_beats_roll7": f"{n_markets_xgb_beats_roll7} / {len(market_df)}",
        },
        "test_slices": {
            "soft_anomaly_comparison": soft_split_metrics,
            "by_horizon": horizon_metrics,
            "by_volatility_regime": vol_metrics,
            "around_nov_2025_gap": nov_gap_metrics,
            "by_district": district_df.to_dict(orient="records"),
            "best_10_markets_min50obs": best_markets,
            "worst_10_markets_min50obs": worst_markets,
        },
    }
    (MODEL_DIR / "model_metrics.json").write_text(json.dumps(metrics_payload, indent=2), encoding="utf-8")

    # 10. Generate training_report.md
    lines: list[str] = []
    lines.append("# KrishiNirnay AI - Genuine Soybean XGBoost Training Report (Phase 1)")
    lines.append("")
    lines.append("## 1. Experiment Setup & Data Integrity")
    lines.append(f"- **Dataset**: `D:\\sipna hackthon\\dataset\\processed\\maharashtra_target_commodities.parquet` (`Commodity == 'Soybean'`)")
    lines.append(f"- **Series Granularity**: `(District, Market, Variety, Grade)` (never averaging varieties or grades)")
    lines.append(f"- **Eligible Coverage**: `{metrics_payload['dataset']['eligible_markets_count']}` Tier-1/Tier-2 markets, `{prep_meta['eligible_series_count']}` series (`{prep_meta['excluded_sparse_series']}` micro-series `<30` train obs excluded; `{prep_meta['dropped_boundary_pairs']}` cross-split year-boundary pairs excluded)")
    lines.append(f"- **Target Definition**: Next available observation within `1..7` calendar days (`target_delta = future_modal_price - origin_modal_price`); actual calendar gap recorded in `Horizon_Days` (`horizon_days` NOT passed as a feature).")
    lines.append(f"- **Selected Hyperparameters (tuned solely on Val 2023 MAE)**: `max_depth={best_cfg['max_depth']}`, `min_child_weight={best_cfg['min_child_weight']}`, `learning_rate={best_cfg['learning_rate']}`, `reg_lambda={best_cfg['reg_lambda']}`, `reg_alpha={best_cfg['reg_alpha']}`, `best_iteration={best_cfg['best_iteration']}`")
    lines.append("")

    lines.append("## 2. Chronological Evaluation Summary")
    lines.append("| Split | Observations | Model | MAE (INR/qtl) | RMSE (INR/qtl) | Guarded MAPE (%) | R² (Level) | R² (Delta) |")
    lines.append("|---|---:|---|---:|---:|---:|---:|---:|")
    for sname, sdata in [("Train (<=2022)", train_metrics), ("Validation (2023)", val_metrics), ("Test (2024-2025)", test_metrics)]:
        for mkey, mlabel in [("last_observed", "Last Observed Price"), ("rolling_7", "Rolling 7-Obs Avg"), ("xgboost", "XGBoost Regressor")]:
            m = sdata[mkey]
            lines.append(f"| {sname} | {m['n_obs']:,} | {mlabel} | {m['mae']} | {m['rmse']} | {m['mape_pct']} | {m['r2']} | {m['r2_delta']} |")
    lines.append("")

    lines.append("### Honest Outperformance Verdict on Unseen Test Set (2024-2025)")
    lines.append(f"- **Beats Last Observed Price (`MAE`)**: `{xgb_beats_last_mae}` (`{mae_imp_last_pct:+.2f}%` relative MAE change) | **Beats `RMSE`**: `{xgb_beats_last_rmse}` (`{rmse_imp_last_pct:+.2f}%` relative RMSE change)")
    lines.append(f"- **Beats Rolling 7-Obs Average (`MAE`)**: `{xgb_beats_roll7_mae}` (`{mae_imp_roll7_pct:+.2f}%` relative MAE change) | **Beats `RMSE`**: `{xgb_beats_roll7_rmse}` (`{rmse_imp_roll7_pct:+.2f}%` relative RMSE change)")
    lines.append(f"- **Market-level win count**: XGBoost beats Last Observed MAE in `{n_markets_xgb_beats_last}/{len(market_df)}` markets and Rolling-7 MAE in `{n_markets_xgb_beats_roll7}/{len(market_df)}` markets.")
    lines.append("")

    lines.append("## 3. Soft-Flagged Anomaly Treatment Evaluation (Test 2024-2025)")
    lines.append("Retained soft-flagged rows were kept during training and evaluated separately on Test:")
    for sk, sv in soft_split_metrics.items():
        if sv:
            lines.append(f"- **`{sk}`** (`n={sv['n_obs']:,}`): XGB MAE=`{sv['xgb_mae']}`, LastObs MAE=`{sv['last_obs_mae']}`, Roll7 MAE=`{sv['roll7_mae']}` (RMSE: `{sv['xgb_rmse']}` vs `{sv['last_obs_rmse']}`)")
    lines.append("")

    lines.append("## 4. Performance by Horizon, Volatility Regime & November 2025 Gap")
    lines.append("### Forecast Horizon (`1d` to `7d`)")
    lines.append("| Horizon Bucket | Observations | XGB MAE | LastObs MAE | Roll7 MAE | XGB RMSE | LastObs RMSE |")
    lines.append("|---|---:|---:|---:|---:|---:|---:|")
    for hb, sv in horizon_metrics.items():
        if sv:
            lines.append(f"| `{hb}` | {sv['n_obs']:,} | {sv['xgb_mae']} | {sv['last_obs_mae']} | {sv['roll7_mae']} | {sv['xgb_rmse']} | {sv['last_obs_rmse']} |")
    lines.append("")

    lines.append("### Volatility Regimes (`Roll_Std_7` Terciles)")
    lines.append("| Regime | Observations | XGB MAE | LastObs MAE | XGB RMSE | LastObs RMSE |")
    lines.append("|---|---:|---:|---:|---:|---:|")
    for vr, sv in vol_metrics.items():
        lines.append(f"| `{vr}` | {sv['n_obs']:,} | {sv['xgb_mae']} | {sv['last_obs_mae']} | {sv['xgb_rmse']} | {sv['last_obs_rmse']} |")
    lines.append("")

    lines.append("### Around November 2025 Blackout (`2025-11-05` to `2025-12-02`)")
    for nk, sv in nov_gap_metrics.items():
        if sv:
            lines.append(f"- **`{nk}`** (`n={sv['n_obs']:,}`): XGB MAE=`{sv['xgb_mae']}`, LastObs MAE=`{sv['last_obs_mae']}`, Roll7 MAE=`{sv['roll7_mae']}`")
    lines.append("")

    lines.append("## 5. District & Best/Worst Market Performance (Test 2024-2025)")
    lines.append("### Vidarbha-5 & Key Districts")
    lines.append("| District | Vidarbha-5 | Obs | XGB MAE | LastObs MAE | Roll7 MAE | Beats LastObs MAE |")
    lines.append("|---|---|---:|---:|---:|---:|---|")
    for _, r in district_df.head(15).iterrows():
        lines.append(f"| {r['district']} | {r['is_vidarbha_5']} | {r['n_obs']:,} | {r['xgb_mae']} | {r['last_obs_mae']} | {r['roll7_mae']} | {r['xgb_beats_last_obs_mae']} |")
    lines.append("")

    lines.append("### Top 10 Lowest-MAE Markets (`n_obs >= 50`)")
    lines.append("| District | Market | Obs | XGB MAE | LastObs MAE | MAE Gain |")
    lines.append("|---|---|---:|---:|---:|---:|")
    for r in best_markets:
        lines.append(f"| {r['district']} | {r['market']} | {r['n_obs']:,} | {r['xgb_mae']} | {r['last_obs_mae']} | {r['mae_gain_vs_last']:+.2f} |")
    lines.append("")

    lines.append("### Bottom 10 Highest-MAE Markets (`n_obs >= 50`)")
    lines.append("| District | Market | Obs | XGB MAE | LastObs MAE | MAE Gain |")
    lines.append("|---|---|---:|---:|---:|---:|")
    for r in worst_markets:
        lines.append(f"| {r['district']} | {r['market']} | {r['n_obs']:,} | {r['xgb_mae']} | {r['last_obs_mae']} | {r['mae_gain_vs_last']:+.2f} |")
    lines.append("")

    lines.append("## 6. Top 10 Feature Importances (Gain Share)")
    lines.append("| Feature | Gain | Split Count | Gain Share (%) |")
    lines.append("|---|---:|---:|---:|")
    for _, r in fi_df.head(10).iterrows():
        lines.append(f"| `{r['feature']}` | {r['gain']:.2f} | {r['split_count']} | {r['gain_share_pct']}% |")
    lines.append("")

    (MODEL_DIR / "training_report.md").write_text("\n".join(lines), encoding="utf-8")
    print(f"[done] Training complete. Test MAE: XGB={test_metrics['xgboost']['mae']} vs LastObs={test_metrics['last_observed']['mae']} vs Roll7={test_metrics['rolling_7']['mae']}", flush=True)


if __name__ == "__main__":
    main()

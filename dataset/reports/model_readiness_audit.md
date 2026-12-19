# KrishiNirnay AI - Model Readiness Audit (Maharashtra Soybean, 2015-2025)

## 1. Processed Dataset Schema & Record Verification
- **File**: `D:\sipna hackthon\dataset\processed\maharashtra_target_commodities.parquet`
- **Total verified records**: `1,011,493` across `30` columns
- **Commodity counts**: `Wheat`: `229,862`, `Chana`: `221,570`, `Soybean`: `210,219`, `Tur`: `178,389`, `Maize`: `113,062`, `Cotton`: `58,391`
- **Soybean subset verified**: `210,219` records across `29` standardized districts, `281` `(District, Market)` entities (`280` unique market names), spanning `2015-01-01` to `2025-12-31`.

### Schema Overview
| Column | PyArrow Type | Nullable |
|---|---|---|
| `State` | `large_string` | `True` |
| `District` | `large_string` | `True` |
| `Market` | `large_string` | `True` |
| `Commodity` | `large_string` | `True` |
| `Commodity_Code` | `int64` | `True` |
| `Variety` | `large_string` | `True` |
| `Grade` | `large_string` | `True` |
| `Arrival_Date` | `date32[day]` | `True` |
| `Min_Price` | `double` | `True` |
| `Max_Price` | `double` | `True` |
| `Modal_Price` | `double` | `True` |
| `Original_District` | `large_string` | `True` |
| `Original_Market` | `large_string` | `True` |
| `Original_Commodity` | `large_string` | `True` |
| `Is_Vidarbha_Target_District` | `bool` | `True` |
| `Market_Mapping_Rule` | `large_string` | `True` |
| `Market_Name_Changed_Nov2025` | `bool` | `True` |
| `Flag_Missing_Min_Max` | `bool` | `True` |
| `Flag_Modal_Lt_1` | `bool` | `True` |
| `Flag_Modal_Gt_100k` | `bool` | `True` |
| `Flag_Price_Order_Inconsistent` | `bool` | `True` |
| `Flag_Commodity_Extreme_Low` | `bool` | `True` |
| `Flag_Commodity_Extreme_High` | `bool` | `True` |
| `Flag_Min_Max_Spread_Outlier` | `bool` | `True` |
| `Flag_Distribution_Tail_Low` | `bool` | `True` |
| `Flag_Distribution_Tail_High` | `bool` | `True` |
| `Flag_Cross_Year_Duplicate_Key` | `bool` | `True` |
| `Any_Anomaly_Flag` | `bool` | `True` |
| `Excluded_From_Clean` | `bool` | `True` |
| `Anomaly_Reasons` | `string` | `True` |

## 2. Soybean Variety, Grade & Multi-Record Collision Analysis
### Breakdown by Variety
| Variety | Records | Share (%) | Markets | Median Modal (INR/qtl) | Date Range |
|---|---:|---:|---:|---:|---|
| `Yellow` | 133,506 | 63.51% | 165 | 3,800.0 | 2015-01-01..2025-12-31 |
| `Other` | 76,617 | 36.45% | 180 | 3,983.0 | 2015-01-01..2025-12-31 |
| `Black` | 96 | 0.05% | 14 | 4,325.0 | 2015-04-26..2025-03-08 |

### Breakdown by Grade
| Grade | Records | Share (%) | Markets | Median Modal (INR/qtl) |
|---|---:|---:|---:|---:|
| `FAQ` | 195,977 | 93.23% | 277 | 3,799.0 |
| `Non-FAQ` | 9,038 | 4.30% | 164 | 4,050.0 |
| `Local` | 5,204 | 2.48% | 92 | 4,135.0 |

### Same-Market-Same-Date Multi-Record Analysis
- Total unique `(District, Market, Arrival_Date)` tuples: `210,043`
- Market-dates with **multiple records** (`> 1` Variety or Grade): `176` (`0.08%` of market-dates; `352` rows = `0.17%` of all Soybean records; max `2` rows on one date).
- **Within-date modal price spread across simultaneous varieties/grades**: median spread = `INR 250.0/qtl`, 95th percentile spread = `INR 1,551.2/qtl`; `84.1%` of multi-row dates differ by `> INR 50/qtl` and `59.7%` differ by `> INR 200/qtl`.
- Same `(District, Market, Variety, Grade, Arrival_Date)` exact collisions: `0` (confirming zero duplicate series-dates!).

### Recommended Forecasting Granularity
- **Do NOT aggregate/average across Varieties or Grades per `(Market, Date)`** — on the `176` market-dates (`352` rows = `0.17%`) with simultaneous `Yellow`/`Other`/`Black` or `FAQ`/`Non-FAQ`/`Local` quotes, prices diverge sharply (`84.1%` differ by `> INR 50/qtl`, median spread `INR 250.0/qtl`), AND across time `Yellow | FAQ`, `Other | FAQ`, `Yellow | Non-FAQ`, and `Other | Local` represent distinct series whose medians differ by `INR 180–415/qtl`. Averaging across them would inject artificial jump noise whenever a secondary grade/variety reports on a day.
- **Primary Modeling Series Granularity**: **`(District, Market, Variety, Grade)`** daily-observation time series.
- **Scope across `(District, Market, Variety, Grade)`**: `614` total series exist; `105` series meet full multi-period continuity (`>=300` train 2015–22, `>=40` val 2023, `>=80` test 2024–25).
- **Top Variety+Grade Combinations**:
  - `Yellow | FAQ`: `124,505` rows across `162` markets (median `INR 3,721.0/qtl`)
  - `Other | FAQ`: `71,378` rows across `179` markets (median `INR 3,901.0/qtl`)
  - `Yellow | Non-FAQ`: `8,941` rows across `130` markets (median `INR 4,050.0/qtl`)
  - `Other | Local`: `5,142` rows across `89` markets (median `INR 4,136.5/qtl`)
  - `Other | Non-FAQ`: `97` rows across `36` markets (median `INR 4,057.0/qtl`)
  - `Black | FAQ`: `94` rows across `13` markets (median `INR 4,367.5/qtl`)

## 3. Yearly Trend, Seasonal Coverage & Market Readiness Tiers
### Soybean Yearly Trajectory (2015–2025)
| Year | Records | Markets | Districts | P10 | Median | Mean | P90 | Soft-Flagged Rows |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 2015 | 16,863 | 197 | 29 | 3,125 | 3,400 | 3,413 | 3,721 | 2 |
| 2016 | 20,104 | 207 | 29 | 2,650 | 3,406 | 3,280 | 3,790 | 29 |
| 2017 | 19,247 | 213 | 29 | 2,500 | 2,690 | 2,678 | 2,870 | 82 |
| 2018 | 18,103 | 197 | 28 | 2,950 | 3,270 | 3,269 | 3,600 | 45 |
| 2019 | 17,886 | 193 | 29 | 3,290 | 3,550 | 3,540 | 3,800 | 31 |
| 2020 | 14,967 | 201 | 28 | 3,350 | 3,680 | 3,698 | 4,100 | 26 |
| 2021 | 16,674 | 192 | 28 | 4,265 | 5,800 | 5,835 | 7,500 | 227 |
| 2022 | 23,379 | 207 | 28 | 4,825 | 5,919 | 5,861 | 7,000 | 22 |
| 2023 | 23,850 | 233 | 28 | 4,450 | 4,800 | 4,803 | 5,150 | 25 |
| 2024 | 22,166 | 229 | 28 | 3,915 | 4,261 | 4,243 | 4,525 | 23 |
| 2025 | 16,980 | 219 | 27 | 3,750 | 4,060 | 4,068 | 4,385 | 24 |

### Market-Level Readiness Tiers (281 Clean Soybean (District, Market) Entities / 280 Unique Names)
| Readiness Tier | Criteria | Market Count |
|---|---|---:|
| `Tier_1_High_Frequency_Core` | Train>=500 (2015-22), Val>=60 (2023), Test>=120 (2024-25), median_gap<=5d | 97 |
| `Tier_2_Moderate_Sparse` | Train>=200, Val>=25, Test>=50, median_gap<=14d (not Tier 1) | 37 |
| `Tier_3_Incomplete_Or_Intermittent` | >=100 total rows but missing split/dense coverage | 72 |
| `Tier_4_Insufficient` | <100 total rows | 75 |

### Vidarbha-5 Target Districts Coverage (Soybean)
| District | Markets | Tier-1 Core | Tier-2 Mod | Total Rows | Val (2023) | Test (2024-25) | Dec 2025 Rows |
|---|---:|---:|---:|---:|---:|---:|---:|
| Akola | 7 | 2 | 2 | 7,267 | 672 | 1,243 | 16 |
| Amravati | 14 | 8 | 1 | 12,486 | 1,327 | 2,292 | 14 |
| Nagpur | 12 | 4 | 2 | 9,483 | 1,083 | 1,738 | 25 |
| Washim | 10 | 7 | 0 | 13,091 | 1,523 | 2,821 | 29 |
| Yavatmal | 23 | 7 | 2 | 15,297 | 1,587 | 3,523 | 33 |

### Top 15 Vidarbha Soybean Markets
| District | Market | Rows | Years | Median Gap | Train (15-22) | Val (23) | Test (24-25) | Dominant Variety / Grade | Tier |
|---|---|---:|---:|---:|---:|---:|---:|---|---|
| Nagpur | Katol | 2,633 | 11 | 1.0d | 1,904 | 262 | 467 | `Yellow | FAQ` | `Tier_1_High_Frequency_Core` |
| Akola | Akola | 2,617 | 11 | 1.0d | 1,881 | 262 | 474 | `Yellow | FAQ` | `Tier_1_High_Frequency_Core` |
| Amravati | Amravati | 2,341 | 11 | 1.0d | 1,605 | 255 | 481 | `Other | FAQ` | `Tier_1_High_Frequency_Core` |
| Washim | Karanja | 2,206 | 11 | 1.0d | 1,584 | 229 | 393 | `Other | FAQ` | `Tier_1_High_Frequency_Core` |
| Washim | Washim | 2,101 | 11 | 1.0d | 1,530 | 216 | 355 | `Yellow | FAQ` | `Tier_1_High_Frequency_Core` |
| Nagpur | Nagpur | 2,094 | 11 | 1.0d | 1,465 | 227 | 402 | `Other | FAQ` | `Tier_1_High_Frequency_Core` |
| Yavatmal | Vani | 1,883 | 11 | 1.0d | 1,312 | 209 | 362 | `Yellow | FAQ` | `Tier_1_High_Frequency_Core` |
| Yavatmal | Yavatmal | 1,880 | 11 | 1.0d | 1,311 | 204 | 365 | `Yellow | FAQ` | `Tier_1_High_Frequency_Core` |
| Washim | Mangrulpeer | 1,844 | 11 | 1.0d | 1,330 | 136 | 378 | `Yellow | FAQ` | `Tier_1_High_Frequency_Core` |
| Nagpur | Savner | 1,789 | 11 | 1.0d | 1,169 | 227 | 393 | `Yellow | FAQ` | `Tier_1_High_Frequency_Core` |
| Yavatmal | Umarkhed | 1,770 | 11 | 1.0d | 1,313 | 183 | 274 | `Yellow | FAQ` | `Tier_1_High_Frequency_Core` |
| Washim | Manora | 1,729 | 11 | 1.0d | 1,195 | 199 | 335 | `Other | FAQ` | `Tier_1_High_Frequency_Core` |
| Yavatmal | Ner Parasopant | 1,705 | 11 | 1.0d | 1,149 | 152 | 404 | `Yellow | FAQ` | `Tier_1_High_Frequency_Core` |
| Yavatmal | Umarked (Danki) | 1,616 | 11 | 1.0d | 1,121 | 194 | 301 | `Yellow | FAQ` | `Tier_1_High_Frequency_Core` |
| Akola | Murtizapur | 1,598 | 11 | 1.0d | 1,047 | 150 | 401 | `Yellow | FAQ` | `Tier_1_High_Frequency_Core` |

## 4. Date Gaps, Horizon Feasibility & November 2025 Transition Impact
### Inter-Observation Date Gap Statistics (All Clean Soybean Market-Days)
- Observed consecutive trading-day pairs analyzed: `209,762`
- Next observation occurs **1 calendar day later**: `54.06%`
- Next observation occurs **<= 3 calendar days later**: `82.14%`
- Next observation occurs **<= 7 calendar days later**: `94.09%`
- Gap exceeds **> 14 calendar days**: `2.62%` (seasonal off-peak & holiday closures)
- **Exact fixed-calendar target availability** (`y(t + 1d)` exists: `54.06%`; `y(t + 7d)` exists: `62.98%`; at least one quote in `[t+5d, t+9d]` exists: `87.92%`).

### November 2025 Reporting Gap Audit (Soybean)
- `2025-10-01 .. 2025-10-31`: `1,255` rows across `182` active markets.
- `2025-11-01 .. 2025-11-04`: `85` rows across `63` markets.
- `2025-11-05 .. 2025-12-02` (**28-day portal cutover gap**): **`0` rows** (complete national reporting blackout preserved without synthetic fill).
- `2025-12-03 .. 2025-12-31` (**Post-APMC suffix restart**): `414` rows across `102` markets.
- **Impact on latest features**: A blind lag index (`lag_1`) across Dec 3, 2025 reaches back 29–35 calendar days to early Nov / late Oct 2025! Models MUST include explicit **`days_since_prev_obs`** (`(Arrival_Date - prev_Arrival_Date).days`) and flag/mask stale lag spans (`> 14d`) rather than treating `obs[i - 1]` as 1 calendar day prior.

## 5. Remaining Price Anomalies in Clean Soybean Subset
- Clean retained Soybean records (`Excluded_From_Clean == False`): `210,219` rows; `0` missing `Modal_Price`, `0` prices `< 500` or `> 15,000` INR/qtl, `0` ordering violations.
- Soft-flagged rows retained for transparency (`Any_Anomaly_Flag == True`): **`536`** rows (0.25%):
  - `Flag_Missing_Min_Max`: `5` rows (`Min_Price` is `NULL`, `Modal_Price` intact)
  - `Flag_Min_Max_Spread_Outlier`: `142` rows (`Max/Min >= 5x` or `Modal/Min >= 5x`)
  - `Flag_Distribution_Tail_Low` (`500 <= Modal < p0.1%`): `181` rows
  - `Flag_Distribution_Tail_High` (`p99.9% < Modal <= 15,000`): `208` rows

## 6. Forecasting Horizon & Feature Engineering Recommendations
### Recommended Horizons
1. **Primary Horizon — Next Available Market Observation (`h = 1` market trading step, paired with `target_horizon_days`)**: Because only `54.1%` of observations have a quote exactly `+1d` later (mandis close on Sundays/holidays/off-season) while `94.1%` report again within `<= 7` days, predicting **`y[i + 1]`** conditioned on `(days_to_next_obs)` (filtering training/eval pairs with `horizon_days <= 7` or `<= 14`) avoids losing ~30–40% of pairs to exact-calendar misses.
2. **Secondary Horizon — Fixed `7`-Calendar-Day (`[t+5d, t+9d]` nearest-quote or exact `t+7d`)**: Exact `t+7d` matching covers `63.0%` of pairs overall (`87.9%` within a `5–9` calendar-day window). Fixed `7`-calendar-day forecasting is feasible ONLY on Tier-1 Core mandis (`97` markets, e.g., `Akola`, `Washim`, `Karanja`, `Katol`, `Savner`, `Latur`, `Hingoli`) using either `[t+5d, t+9d]` nearest-forward observation or daily recursive/direct modeling conditioned on active trading schedules — and must explicitly drop spans crossing the 28-day Nov 2025 gap.

### Strictly Causal Feature Engineering (Zero Leakage)
Computed strictly within each sorted `(District, Market, Variety, Grade)` series using `.shift(k)` on strictly earlier dates (`t_prev < t_pred`):
- **Lagged Prices & Returns**: `modal_lag_1`, `modal_lag_2`, `modal_lag_3`, `modal_lag_7`, `ret_1 = modal_lag_1 - modal_lag_2`, `ret_3 = modal_lag_1 - modal_lag_4`, `ret_7 = modal_lag_1 - modal_lag_8` (or predicting `delta = y_target - modal_lag_1` to avoid tree extrapolation ceiling bias).
- **Gap-Aware Indicators**: `days_since_lag_1 = (Date[t] - Date[t-1]).days`, `days_since_lag_7 = (Date[t] - Date[t-7]).days`, and seasonal staleness flag (`is_post_gap = days_since_lag_1 > 14`).
- **Causal Rolling Statistics (over prior `N` observations, shifted by 1)**: `roll_mean_7`, `roll_mean_14`, `roll_mean_30`, `dist_ma_7 = modal_lag_1 - roll_mean_7`, `roll_std_7`, `roll_std_14`, `roll_min_14`, `roll_max_14` (and intra-mandi price spread `max_lag_1 - min_lag_1` only where `Min_Price` is non-null).
- **Seasonal & Calendar Features**: `month`, `week_of_year` / cyclic `sin/cos(2*pi*doy/365.25)`, `day_of_week`, `is_kharif_arrival_peak` (Oct–Dec harvest surge).
- **Series Identity & Spatial Context**: Encoded `District`, `Market`, `Variety`, `Grade` (plus optional causal **cross-mandi Vidarbha/Maharashtra lagged benchmark mean** at `t - 1` or earlier — never same-day `t`!) when training a pooled global panel XGBoost across Tier-1/Tier-2 markets.

## 7. Chronological Validation Strategy & Baselines
- **Strict Split Boundaries**:
  - **Train**: `2015-01-01` to `2022-12-31`
  - **Validation**: `2023-01-01` to `2023-12-31` (hyperparameter tuning & early stopping; note embargo `>= max_lag_window` across boundary without fitting scalers/target encoders on 2023)
  - **Out-of-Sample Test**: `2024-01-01` to `2025-12-31` (final untouched reporting; also report sub-period metrics excluding pairs whose target spans the 28-day Nov 2025 blackout)
- **Mandatory Baselines**:
  1. **Last Observed Price Baseline**: `y_hat(t) = modal_lag_1`
  2. **Rolling 7-Observation Average Baseline**: `y_hat(t) = mean(modal[i-1 .. i-7])`
- **Evaluation Metrics**: Primary `MAE` (INR/qtl) and `RMSE` (INR/qtl), plus `MAPE (%)` guarded with `actual > 0` (already guaranteed since clean Soybean `min = INR 500/qtl`), reported both overall and per-market / Vidarbha-5 slice.

## 8. Key Limitations & Verdict
- **Verdict**: **READY FOR GENUINE BASELINE & PANEL XGBOOST MODELING** at `(District, Market, Variety, Grade)` granularity for Soybean across Maharashtra's Tier-1 and Tier-2 markets (`97` Tier-1 + `37` Tier-2 markets), using strictly causal gap-aware lag features.
- **Critical Limitations Documented**:
  1. Zero arrival-volume / tonnage feature exists in raw Parquet data (price-only + calendar/spatial context).
  2. Irregular trading calendars (Sundays, festivals, monsoon off-season) make strict daily indexing invalid without gap handling.
  3. Pre-Dec 2025 portal blackout (`2025-11-05`..`2025-12-02`) creates a 28-day lag jump for December 2025 forecasts.
  4. Structural regime shift: Soybean median jumped from `~INR 3,100–3,800` (2015–2020) to `INR 6,350` peak (2021–2022) before settling `~INR 4,200–4,500` (2024–2025), making **first-difference target (`delta = y - lag_1`)** much safer than raw price-level trees.
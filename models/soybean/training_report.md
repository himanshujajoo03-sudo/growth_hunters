# KrishiNirnay AI - Genuine Soybean XGBoost Training Report (Phase 1)

## 1. Experiment Setup & Data Integrity
- **Dataset**: `D:\sipna hackthon\dataset\processed\maharashtra_target_commodities.parquet` (`Commodity == 'Soybean'`)
- **Series Granularity**: `(District, Market, Variety, Grade)` (never averaging varieties or grades)
- **Eligible Coverage**: `134` Tier-1/Tier-2 markets, `144` series (`208` micro-series `<30` train obs excluded; `212` cross-split year-boundary pairs excluded)
- **Target Definition**: Next available observation within `1..7` calendar days (`target_delta = future_modal_price - origin_modal_price`); actual calendar gap recorded in `Horizon_Days` (`horizon_days` NOT passed as a feature).
- **Selected Hyperparameters (tuned solely on Val 2023 MAE)**: `max_depth=5`, `min_child_weight=100`, `learning_rate=0.02`, `reg_lambda=15.0`, `reg_alpha=3.0`, `best_iteration=222`

## 2. Chronological Evaluation Summary
| Split | Observations | Model | MAE (INR/qtl) | RMSE (INR/qtl) | Guarded MAPE (%) | R² (Level) | R² (Delta) |
|---|---:|---|---:|---:|---:|---:|---:|
| Train (<=2022) | 120,965 | Last Observed Price | 107.86 | 234.61 | 2.6398 | 0.96931 | -0.0001 |
| Train (<=2022) | 120,965 | Rolling 7-Obs Avg | 139.16 | 266.1 | 3.305 | 0.96052 | -0.28661 |
| Train (<=2022) | 120,965 | XGBoost Regressor | 97.5 | 194.42 | 2.399 | 0.97893 | 0.31319 |
| Validation (2023) | 19,996 | Last Observed Price | 95.81 | 213.96 | 2.104 | 0.47351 | -0.00025 |
| Validation (2023) | 19,996 | Rolling 7-Obs Avg | 108.63 | 187.32 | 2.3764 | 0.59646 | 0.23332 |
| Validation (2023) | 19,996 | XGBoost Regressor | 87.32 | 181.39 | 1.9263 | 0.62157 | 0.28104 |
| Test (2024-2025) | 19,804 | Last Observed Price | 79.01 | 185.26 | 1.9192 | 0.5197 | -0.00048 |
| Test (2024-2025) | 19,804 | Rolling 7-Obs Avg | 86.35 | 160.28 | 2.0895 | 0.64049 | 0.25114 |
| Test (2024-2025) | 19,804 | XGBoost Regressor | 73.89 | 158.43 | 1.797 | 0.64874 | 0.26833 |

### Honest Outperformance Verdict on Unseen Test Set (2024-2025)
- **Beats Last Observed Price (`MAE`)**: `True` (`+6.48%` relative MAE change) | **Beats `RMSE`**: `True` (`+14.48%` relative RMSE change)
- **Beats Rolling 7-Obs Average (`MAE`)**: `True` (`+14.43%` relative MAE change) | **Beats `RMSE`**: `True` (`+1.15%` relative RMSE change)
- **Market-level win count**: XGBoost beats Last Observed MAE in `98/134` markets and Rolling-7 MAE in `127/134` markets.

## 3. Soft-Flagged Anomaly Treatment Evaluation (Test 2024-2025)
Retained soft-flagged rows were kept during training and evaluated separately on Test:
- **`clean_only`** (`n=19,775`): XGB MAE=`73.71`, LastObs MAE=`78.79`, Roll7 MAE=`86.25` (RMSE: `157.57` vs `184.2`)
- **`soft_flagged_only`** (`n=29`): XGB MAE=`197.55`, LastObs MAE=`228.62`, Roll7 MAE=`156.35` (RMSE: `457.62` vs `548.11`)

## 4. Performance by Horizon, Volatility Regime & November 2025 Gap
### Forecast Horizon (`1d` to `7d`)
| Horizon Bucket | Observations | XGB MAE | LastObs MAE | Roll7 MAE | XGB RMSE | LastObs RMSE |
|---|---:|---:|---:|---:|---:|---:|
| `1d` | 11,692 | 68.11 | 72.41 | 81.64 | 141.99 | 165.0 |
| `2d` | 3,750 | 74.54 | 79.56 | 85.11 | 175.53 | 200.28 |
| `3d` | 1,913 | 89.81 | 97.22 | 95.93 | 206.85 | 248.54 |
| `4_to_7d` | 2,449 | 88.09 | 95.43 | 103.27 | 161.62 | 194.64 |

### Volatility Regimes (`Roll_Std_7` Terciles)
| Regime | Observations | XGB MAE | LastObs MAE | XGB RMSE | LastObs RMSE |
|---|---:|---:|---:|---:|---:|
| `Low_Volatility` | 6,602 | 42.04 | 40.78 | 104.37 | 104.99 |
| `Medium_Volatility` | 6,601 | 65.87 | 66.79 | 139.56 | 141.64 |
| `High_Volatility` | 6,601 | 113.78 | 129.47 | 211.97 | 268.11 |

### Around November 2025 Blackout (`2025-11-05` to `2025-12-02`)
- **`pre_blackout_oct_nov4_2025`** (`n=2`): XGB MAE=`149.68`, LastObs MAE=`175.0`, Roll7 MAE=`100.0`
- **`post_blackout_dec3_31_2025_all`** (`n=5`): XGB MAE=`167.16`, LastObs MAE=`179.0`, Roll7 MAE=`282.71`
- **`post_blackout_first_obs_after_28d_gap`** (`n=2`): XGB MAE=`80.74`, LastObs MAE=`107.5`, Roll7 MAE=`324.14`

## 5. District & Best/Worst Market Performance (Test 2024-2025)
### Vidarbha-5 & Key Districts
| District | Vidarbha-5 | Obs | XGB MAE | LastObs MAE | Roll7 MAE | Beats LastObs MAE |
|---|---|---:|---:|---:|---:|---|
| Akola | True | 597 | 51.63 | 54.29 | 64.2 | True |
| Yavatmal | True | 1,366 | 62.21 | 64.95 | 73.87 | True |
| Amravati | True | 1,053 | 74.01 | 76.09 | 89.02 | True |
| Washim | True | 1,420 | 79.58 | 84.09 | 92.38 | True |
| Nagpur | True | 952 | 89.59 | 99.76 | 97.67 | True |
| Hingoli | False | 759 | 44.06 | 43.81 | 55.83 | False |
| Dharashiv (Usmanabad) | False | 619 | 51.87 | 52.73 | 67.55 | True |
| Pune | False | 68 | 54.52 | 52.19 | 79.36 | False |
| Nashik | False | 1,257 | 55.27 | 57.12 | 71.98 | True |
| Latur | False | 1,418 | 57.42 | 58.56 | 74.96 | True |
| Nanded | False | 629 | 61.44 | 67.36 | 70.5 | True |
| Buldhana | False | 1,783 | 61.72 | 63.83 | 74.53 | True |
| Sangli | False | 98 | 63.28 | 64.2 | 80.21 | True |
| Beed | False | 1,023 | 64.25 | 66.72 | 71.23 | True |
| Sholapur | False | 397 | 66.11 | 68.89 | 69.93 | True |

### Top 10 Lowest-MAE Markets (`n_obs >= 50`)
| District | Market | Obs | XGB MAE | LastObs MAE | MAE Gain |
|---|---|---:|---:|---:|---:|
| Buldhana | Sindkhed Raja | 98 | 15.87 | 11.33 | -4.54 |
| Yavatmal | Umarked (Danki) | 182 | 20.93 | 16.32 | -4.61 |
| Yavatmal | Umarkhed | 168 | 23.43 | 18.45 | -4.98 |
| Dharashiv (Usmanabad) | Tuljapur | 287 | 31.48 | 28.62 | -2.86 |
| Jalana | Jalana | 265 | 32.71 | 27.91 | -4.80 |
| Nashik | Lasalgaon (Vinchur) | 280 | 35.11 | 30.15 | -4.96 |
| Nashik | Lasalgaon (Niphad) | 275 | 36.32 | 33.16 | -3.16 |
| Hingoli | Hingoli (Kanegoan Naka) | 280 | 36.46 | 36.5 | +0.04 |
| Nanded | Nanded | 139 | 37.29 | 36.8 | -0.49 |
| Nanded | Dharmabad | 89 | 39.26 | 42.02 | +2.76 |

### Bottom 10 Highest-MAE Markets (`n_obs >= 50`)
| District | Market | Obs | XGB MAE | LastObs MAE | MAE Gain |
|---|---|---:|---:|---:|---:|
| Chattrapati Sambhajinagar | Kannad | 89 | 281.29 | 303.33 | +22.04 |
| Nandurbar | Nandurbar | 104 | 178.85 | 206.25 | +27.40 |
| Dhule | Shirpur | 91 | 176.05 | 224.73 | +48.68 |
| Dhule | Dhule | 149 | 169.78 | 172.46 | +2.68 |
| Jalgaon | Jalgaon | 91 | 165.33 | 191.56 | +26.23 |
| Chattrapati Sambhajinagar | Paithan | 66 | 163.63 | 196.18 | +32.55 |
| Nandurbar | Shahada | 105 | 161.76 | 200.61 | +38.85 |
| Nagpur | Kalmeshwar | 61 | 156.69 | 172.95 | +16.26 |
| Jalana | Ambad (Vadigodri) | 131 | 149.59 | 169.96 | +20.37 |
| Chattrapati Sambhajinagar | Chattrapati Sambhajinagar | 163 | 137.3 | 154.77 | +17.47 |

## 6. Top 10 Feature Importances (Gain Share)
| Feature | Gain | Split Count | Gain Share (%) |
|---|---:|---:|---:|
| `pct_change_1` | 39224556.00 | 221 | 15.14% |
| `dist_from_ma3` | 30153576.00 | 236 | 11.64% |
| `pct_change_7` | 22034086.00 | 110 | 8.51% |
| `change_1` | 21476038.00 | 94 | 8.29% |
| `change_7` | 10018597.00 | 96 | 3.87% |
| `Market` | 9471181.00 | 1159 | 3.66% |
| `change_3` | 8579627.00 | 159 | 3.31% |
| `season_sin` | 8446068.00 | 348 | 3.26% |
| `dist_from_ma15` | 7833901.50 | 164 | 3.02% |
| `dist_from_ma7` | 7316405.00 | 201 | 2.82% |

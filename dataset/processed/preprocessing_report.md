# KrishiNirnay AI - Preprocessing Report (Maharashtra 6 Target Commodities, 2015-2025)

## 1. Pipeline Overview & Reproducibility
- **Script**: `D:\sipna hackthon\dataset\preprocess_market_data.py`
- **Raw source directory**: `D:\sipna hackthon\dataset\raw` (`11` yearly Parquet files, `47,626,130` total All-India rows scanned read-only one file at a time)
- **Maharashtra + 6 target commodities extracted**: `1,011,559` rows
- **Retained clean records** (`maharashtra_target_commodities.parquet`): `1,011,493` rows
- **Excluded corrupt records**: `66` rows (0.0065%)
- **Total flagged anomaly records** (`price_anomalies.parquet`, includes both excluded + soft-flagged retained rows): `2,641` rows (0.2611%)
- **Runtime**: `14.41s`

## 2. Geographic & Market Standardization
- **District spelling rules**: `Amarawati -> Amravati`, `Vashim -> Washim`, `Yeotmal -> Yavatmal`
- **Unique Maharashtra districts (clean)**: `32` (focus Vidarbha-5: `Akola`, `Amravati`, `Nagpur`, `Washim`, `Yavatmal`)
- **Original `(District, Market)` labels**: `486` -> **Standardized `(District, Market)` entities**: `338` (`337` unique standardized market names)
- **November 2025 `' APMC'` suffix mapping**: `148` post-Nov-2025 `' APMC'` market labels matched 1-to-1 to exact same-district legacy markets pre-`2025-11-15` (`1,647` retained Dec 2025 rows linked seamlessly while preserving `Original_Market`)
- **Preserved reporting gap**: `28` consecutive missing days between `2025-11-04` and `2025-12-03` (zero synthetic interpolation)

## 3. Commodity Coverage & Mapping
| Standardized | Original AGMARKNET Name | Code | Raw MH Rows | Retained Clean | Excluded | Flagged Anomalies | Date Range | Clean Markets | Vidarbha-5 Rows |
|---|---|---:|---:|---:|---:|---:|---|---:|---:|
| Soybean | Soyabean | 13 | 210,235 | 210,219 | 16 | 552 | 2015-01-01..2025-12-31 | 280 | 57,624 |
| Wheat | Wheat | 1 | 229,879 | 229,862 | 17 | 547 | 2015-01-01..2025-12-31 | 270 | 40,221 |
| Cotton | Cotton | 15 | 58,402 | 58,391 | 11 | 176 | 2015-01-01..2025-12-31 | 151 | 20,857 |
| Maize | Maize | 4 | 113,067 | 113,062 | 5 | 271 | 2015-01-01..2025-12-31 | 192 | 7,013 |
| Tur | Arhar (Tur/Red Gram)(Whole) | 49 | 178,395 | 178,389 | 6 | 506 | 2015-01-01..2025-12-31 | 280 | 52,665 |
| Chana | Bengal Gram (Gram)(Whole) | 6 | 221,581 | 221,570 | 11 | 589 | 2015-01-01..2025-12-31 | 290 | 48,137 |

## 4. Commodity-Specific Price Distributions & Exclusion Rules
All `Min_Price`, `Max_Price`, and `Modal_Price` units are INR/quintal. Missing `Min_Price` (`87` rows) are preserved strictly as `NULL` (never imputed).

| Commodity | Min | p0.1% | p1% | Median | p99% | p99.9% | Max | Hard Exclusion Bounds (INR/qtl) |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| Soybean | 4.0 | 2,100.0 | 2,450.0 | 3,853.0 | 7,383.6 | 9,326.0 | 30,100.0 | `[INR 500, INR 15,000]` |
| Wheat | 1.0 | 1,259.6 | 1,400.0 | 2,000.0 | 4,000.0 | 5,000.0 | 20,051.0 | `[INR 500, INR 12,000]` |
| Cotton | 25.0 | 2,900.0 | 3,950.0 | 5,430.0 | 10,200.0 | 12,156.0 | 13,960.0 | `[INR 500, INR 15,000]` |
| Maize | 30.0 | 800.0 | 950.0 | 1,603.0 | 2,880.3 | 4,087.4 | 11,300.0 | `[INR 300, INR 10,000]` |
| Tur | 1.0 | 2,413.2 | 3,090.0 | 5,950.0 | 11,363.1 | 13,000.0 | 75,411.0 | `[INR 600, INR 20,000]` |
| Chana | 1.0 | 2,308.5 | 2,981.0 | 4,480.0 | 8,750.0 | 10,600.0 | 48,825.0 | `[INR 700, INR 18,000]` |

### Anomaly Breakdown
| Flag Column | Action | Row Count |
|---|---|---:|
| `Flag_Modal_Lt_1` | Exclude (`Modal < 1`) | 0 |
| `Flag_Modal_Gt_100k` | Exclude (`Modal > 100,000`) | 0 |
| `Flag_Price_Order_Inconsistent` | Exclude (`Min > Modal` / `Modal > Max` / `Min > Max`) | 0 |
| `Flag_Commodity_Extreme_Low` | Exclude (`Modal < commodity_hard_floor`) | 59 |
| `Flag_Commodity_Extreme_High` | Exclude (`Modal > commodity_hard_ceiling`) | 7 |
| `Flag_Cross_Year_Duplicate_Key` | Exclude (Standardized key duplicate) | 0 |
| `Flag_Missing_Min_Max` | Retain with flag (`Min_Price` or `Max_Price` is NULL) | 87 |
| `Flag_Min_Max_Spread_Outlier` | Retain with flag (`Max/Min >= 5x` or `Modal/Min >= 5x`) | 667 |
| `Flag_Distribution_Tail_Low` | Retain with flag (`hard_floor <= Modal < p0.1%`) | 910 |
| `Flag_Distribution_Tail_High` | Retain with flag (`p99.9% < Modal <= hard_ceiling`) | 928 |

## 5. Cross-Year Duplicate Verification
- Full 11-column exact row duplicates across 2015-2025: `0`
- Raw 7-column key duplicates (`State, Original_District, Original_Market, Original_Commodity, Variety, Grade, Arrival_Date`): `0`
- Standardized 7-column key duplicates after district/market/APMC mapping: `0`

## 6. Vidarbha Target Districts (Retained Clean Dataset)
| Standardized District | Clean Records | Clean Markets | Commodities | Date Range |
|---|---:|---:|---:|---|
| Akola | 32,411 | 9 | 6 | 2015-01-01..2025-12-31 |
| Amravati | 54,063 | 15 | 6 | 2015-01-02..2025-12-31 |
| Nagpur | 51,027 | 13 | 6 | 2015-01-01..2025-12-31 |
| Washim | 43,098 | 10 | 6 | 2015-01-01..2025-12-31 |
| Yavatmal | 45,918 | 24 | 6 | 2015-01-01..2025-12-31 |

from __future__ import annotations

import gc
import re
import time
from pathlib import Path

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

RAW_DIR = Path(r"D:\sipna hackthon\dataset\raw")
REPORT_DIR = Path(r"D:\sipna hackthon\dataset\reports")
OUTPUT_DIR = Path(r"D:\sipna hackthon\dataset\processed")

COMMODITY_MAP: dict[str, str] = {
    "Soyabean": "Soybean",
    "Wheat": "Wheat",
    "Cotton": "Cotton",
    "Maize": "Maize",
    "Arhar (Tur/Red Gram)(Whole)": "Tur",
    "Bengal Gram (Gram)(Whole)": "Chana",
}

DISTRICT_MAP: dict[str, str] = {
    "Amarawati": "Amravati",
    "Vashim": "Washim",
    "Yeotmal": "Yavatmal",
}

VIDARBHA_TARGET_DISTRICTS: set[str] = {
    "Akola",
    "Amravati",
    "Nagpur",
    "Washim",
    "Yavatmal",
}

# Commodity-calibrated physical Modal_Price sanity bounds (INR / quintal)
# Derived empirically from 11-year Maharashtra distribution analysis (2015-2025):
# - Hard floors remove per-kg / truncated-zero typos (e.g. INR 1-400/qtl) while
#   preserving damaged/low-grade lots; sweetcorn/green-maize at veg markets (325-450)
#   is retained with a soft low-tail flag.
# - Hard ceilings remove confirmed 10x extra-digit spikes (e.g. 75411, 48825, 30100, 20051)
#   while preserving genuine macro price shocks (e.g. Oct-Dec 2015 Tur at INR 15,250-18,700/qtl).
COMMODITY_HARD_BOUNDS: dict[str, tuple[float, float]] = {
    "Soybean": (500.0, 15000.0),
    "Wheat": (500.0, 12000.0),
    "Cotton": (500.0, 15000.0),
    "Maize": (300.0, 10000.0),
    "Tur": (600.0, 20000.0),
    "Chana": (700.0, 18000.0),
}

SPREAD_RATIO_THRESHOLD = 5.0
BATCH_SIZE = 500_000


def standardize_district(raw_district: str) -> str:
    cleaned = raw_district.strip()
    return DISTRICT_MAP.get(cleaned, cleaned)


def standardize_market_tokens(name: str) -> tuple[str, list[str]]:
    """Apply conservative, documented spelling normalizations inside market names."""
    notes: list[str] = []
    out = name.strip()
    if "Amarawati" in out:
        out = out.replace("Amarawati", "Amravati")
        notes.append("spell_Amarawati_to_Amravati")
    if "Amrawati" in out:
        out = out.replace("Amrawati", "Amravati")
        notes.append("spell_Amrawati_to_Amravati")
    if "(Vashim)" in out:
        out = out.replace("(Vashim)", "(Washim)")
        notes.append("spell_Vashim_to_Washim")
    if "Yeotmal" in out:
        out = out.replace("Yeotmal", "Yavatmal")
        notes.append("spell_Yeotmal_to_Yavatmal")
    return out, notes


def stream_maharashtra_target_records() -> tuple[pd.DataFrame, int]:
    """Read each yearly Parquet file individually in batches without loading all files into RAM."""
    parquet_files = sorted(RAW_DIR.rglob("*.parquet"))
    if not parquet_files:
        raise FileNotFoundError(f"No .parquet files found in {RAW_DIR}")

    target_set = pa.array(sorted(COMMODITY_MAP.keys()))
    filtered_chunks: list[pa.Table] = []
    total_raw_rows_scanned = 0

    for fp in parquet_files:
        pf = pq.ParquetFile(fp)
        total_raw_rows_scanned += pf.metadata.num_rows
        file_rows_kept = 0
        for batch in pf.iter_batches(batch_size=BATCH_SIZE):
            tbl = pa.Table.from_batches([batch])
            mask = pc.and_kleene(
                pc.equal(tbl["State"], "Maharashtra"),
                pc.is_in(tbl["Commodity"], value_set=target_set),
            )
            sub = tbl.filter(mask)
            if sub.num_rows > 0:
                filtered_chunks.append(sub)
                file_rows_kept += sub.num_rows
            del tbl, batch, sub
        del pf
        gc.collect()
        print(f"[stream] {fp.name}: retained {file_rows_kept:,} Maharashtra target rows", flush=True)

    combined = pa.concat_tables(filtered_chunks)
    del filtered_chunks
    df = combined.to_pandas()
    del combined
    gc.collect()
    return df, total_raw_rows_scanned


def build_market_mapping(df: pd.DataFrame) -> tuple[pd.DataFrame, dict[tuple[str, str], tuple[str, str, bool]]]:
    """
    Investigate November 2025 ' APMC' market suffix changes in Maharashtra.
    Only strip ' APMC' when an exact same-district legacy base market exists prior to the Nov 2025 gap.
    """
    grp = (
        df.groupby(["District", "Market"], observed=True)
        .agg(
            records=("Modal_Price", "size"),
            min_date=("Arrival_Date", "min"),
            max_date=("Arrival_Date", "max"),
        )
        .reset_index()
    )

    # Pre-split Nov 2025 vs Post-Nov 2025 stats per (Original_District, Original_Market)
    cutoff_nov = pd.Timestamp("2025-11-15").date()
    df_dates = pd.to_datetime(df["Arrival_Date"]).dt.date
    pre_mask = df_dates < cutoff_nov
    post_mask = ~pre_mask

    pre_stats = (
        df[pre_mask]
        .groupby(["District", "Market"], observed=True)
        .agg(pre_rows=("Modal_Price", "size"), pre_min=("Arrival_Date", "min"), pre_max=("Arrival_Date", "max"))
    )
    post_stats = (
        df[post_mask]
        .groupby(["District", "Market"], observed=True)
        .agg(post_rows=("Modal_Price", "size"), post_min=("Arrival_Date", "min"), post_max=("Arrival_Date", "max"))
    )

    # Lookup set of legacy non-APMC markets by standardized district
    legacy_bases_by_dist: dict[str, dict[str, tuple[int, object, object]]] = {}
    for _, row in grp.iterrows():
        od = str(row["District"])
        om = str(row["Market"]).strip()
        sd = standardize_district(od)
        if not om.endswith(" APMC") and (od, om) in pre_stats.index:
            p = pre_stats.loc[(od, om)]
            base_clean, _ = standardize_market_tokens(om)
            legacy_bases_by_dist.setdefault(sd, {})[base_clean] = (
                int(p["pre_rows"]),
                p["pre_min"],
                p["pre_max"],
            )

    mapping_rows: list[dict] = []
    market_lookup: dict[tuple[str, str], tuple[str, str, bool]] = {}

    for _, row in grp.iterrows():
        od = str(row["District"])
        om = str(row["Market"])
        sd = standardize_district(od)
        is_vid = sd in VIDARBHA_TARGET_DISTRICTS
        trimmed = om.strip()

        pre_r = int(pre_stats.loc[(od, om), "pre_rows"]) if (od, om) in pre_stats.index else 0
        pre_min = pre_stats.loc[(od, om), "pre_min"] if (od, om) in pre_stats.index else None
        pre_max = pre_stats.loc[(od, om), "pre_max"] if (od, om) in pre_stats.index else None
        post_r = int(post_stats.loc[(od, om), "post_rows"]) if (od, om) in post_stats.index else 0
        post_min = post_stats.loc[(od, om), "post_min"] if (od, om) in post_stats.index else None
        post_max = post_stats.loc[(od, om), "post_max"] if (od, om) in post_stats.index else None

        rules: list[str] = []
        apmc_justified = False
        gap_days: int | None = None

        if trimmed.endswith(" APMC"):
            candidate_raw_base = trimmed[:-5].strip()
            candidate_std_base, tok_notes = standardize_market_tokens(candidate_raw_base)
            leg_info = legacy_bases_by_dist.get(sd, {}).get(candidate_std_base)
            if leg_info is not None and post_r > 0 and pre_r == 0:
                std_mkt = candidate_std_base
                apmc_justified = True
                rules.append("strip_nov2025_APMC_suffix_matched_legacy")
                rules.extend(tok_notes)
                leg_max = pd.Timestamp(leg_info[2]).date()
                p_min_dt = pd.Timestamp(post_min).date()
                gap_days = (p_min_dt - leg_max).days - 1
            else:
                std_mkt, tok_notes = standardize_market_tokens(trimmed)
                rules.append("kept_APMC_unmatched_or_preexisting")
                rules.extend(tok_notes)
        else:
            std_mkt, tok_notes = standardize_market_tokens(trimmed)
            if tok_notes:
                rules.extend(tok_notes)
            else:
                rules.append("identity")

        rule_str = "|".join(rules)
        market_lookup[(od, om)] = (std_mkt, rule_str, apmc_justified)

        mapping_rows.append(
            {
                "original_district": od,
                "standardized_district": sd,
                "is_target_vidarbha_district": is_vid,
                "original_market": om,
                "standardized_market": std_mkt,
                "mapping_rule": rule_str,
                "apmc_suffix_justified": apmc_justified,
                "pre_cutoff_records": pre_r,
                "pre_cutoff_min_date": pd.Timestamp(pre_min).date().isoformat() if pre_min is not None else "",
                "pre_cutoff_max_date": pd.Timestamp(pre_max).date().isoformat() if pre_max is not None else "",
                "post_cutoff_records": post_r,
                "post_cutoff_min_date": pd.Timestamp(post_min).date().isoformat() if post_min is not None else "",
                "post_cutoff_max_date": pd.Timestamp(post_max).date().isoformat() if post_max is not None else "",
                "nov2025_transition_gap_days": gap_days if gap_days is not None else "",
                "total_raw_records": int(row["records"]),
            }
        )

    map_df = pd.DataFrame(mapping_rows).sort_values(
        ["is_target_vidarbha_district", "standardized_district", "standardized_market", "original_market"],
        ascending=[False, True, True, True],
    )
    return map_df, market_lookup


def apply_standardization_and_flags(
    df: pd.DataFrame,
    market_lookup: dict[tuple[str, str], tuple[str, str, bool]],
) -> tuple[pd.DataFrame, dict]:
    """Standardize names, audit cross-year duplicates, flag price anomalies, and separate clean vs excluded."""
    df = df.copy()
    df["Arrival_Date"] = pd.to_datetime(df["Arrival_Date"]).dt.date

    # Preserve originals explicitly
    df["Original_Commodity"] = df["Commodity"].astype(str)
    df["Original_District"] = df["District"].astype(str)
    df["Original_Market"] = df["Market"].astype(str)

    # Apply documented mappings
    df["Commodity"] = df["Original_Commodity"].map(COMMODITY_MAP)
    df["District"] = df["Original_District"].map(standardize_district)
    mkt_tuples = [market_lookup[(d, m)] for d, m in zip(df["Original_District"], df["Original_Market"])]
    df["Market"] = [t[0] for t in mkt_tuples]
    df["Market_Mapping_Rule"] = [t[1] for t in mkt_tuples]
    df["Market_Name_Changed_Nov2025"] = [t[2] for t in mkt_tuples]
    df["Is_Vidarbha_Target_District"] = df["District"].isin(VIDARBHA_TARGET_DISTRICTS)

    # Cross-year duplicate audits (all 3 granularities)
    dup_full_raw = int(
        df.duplicated(
            subset=[
                "State",
                "Original_District",
                "Original_Market",
                "Original_Commodity",
                "Variety",
                "Grade",
                "Arrival_Date",
                "Min_Price",
                "Max_Price",
                "Modal_Price",
                "Commodity_Code",
            ]
        ).sum()
    )
    dup_raw_key = int(
        df.duplicated(
            subset=[
                "State",
                "Original_District",
                "Original_Market",
                "Original_Commodity",
                "Variety",
                "Grade",
                "Arrival_Date",
            ]
        ).sum()
    )
    std_key_cols = ["State", "District", "Market", "Commodity", "Variety", "Grade", "Arrival_Date"]
    std_dup_mask = df.duplicated(subset=std_key_cols, keep="first")
    dup_std_key = int(std_dup_mask.sum())
    df["Flag_Cross_Year_Duplicate_Key"] = std_dup_mask

    # Missing Min_Price / Max_Price preserved strictly as NULL
    df["Flag_Missing_Min_Max"] = df["Min_Price"].isna() | df["Max_Price"].isna()

    # Suspicious price rules (Requirement 8)
    modal = df["Modal_Price"]
    pmin = df["Min_Price"]
    pmax = df["Max_Price"]

    df["Flag_Modal_Lt_1"] = modal.isna() | (modal < 1.0)
    df["Flag_Modal_Gt_100k"] = modal > 100000.0

    inc_min_modal = pmin.notna() & modal.notna() & (pmin > modal)
    inc_modal_max = modal.notna() & pmax.notna() & (modal > pmax)
    inc_min_max = pmin.notna() & pmax.notna() & (pmin > pmax)
    df["Flag_Price_Order_Inconsistent"] = inc_min_modal | inc_modal_max | inc_min_max

    # Commodity-specific bounds & quantiles
    dist_summary: dict[str, dict] = {}
    hard_lo_series = df["Commodity"].map(lambda c: COMMODITY_HARD_BOUNDS[c][0])
    hard_hi_series = df["Commodity"].map(lambda c: COMMODITY_HARD_BOUNDS[c][1])
    p001_map: dict[str, float] = {}
    p999_map: dict[str, float] = {}

    for com, grp in df.groupby("Commodity"):
        qs = grp["Modal_Price"].quantile([0.0, 0.001, 0.01, 0.05, 0.25, 0.5, 0.75, 0.95, 0.99, 0.999, 1.0]).to_dict()
        p001_map[com] = float(qs[0.001])
        p999_map[com] = float(qs[0.999])
        dist_summary[com] = {k: round(float(v), 2) for k, v in qs.items()}

    p001_series = df["Commodity"].map(p001_map)
    p999_series = df["Commodity"].map(p999_map)

    df["Flag_Commodity_Extreme_Low"] = modal.notna() & (modal < hard_lo_series)
    df["Flag_Commodity_Extreme_High"] = modal.notna() & (modal > hard_hi_series)

    # Spread outlier where Min/Max ratio is >= 5x (often single-field Min or Max typo while Modal is intact)
    pos_min = pmin.notna() & (pmin > 0)
    df["Flag_Min_Max_Spread_Outlier"] = pos_min & (
        ((pmax / pmin) >= SPREAD_RATIO_THRESHOLD) | ((modal / pmin) >= SPREAD_RATIO_THRESHOLD)
    )

    # Non-destructive distribution tail warnings (0.1% tails within hard plausible bounds)
    df["Flag_Distribution_Tail_Low"] = (
        modal.notna() & (modal >= hard_lo_series) & (modal < p001_series)
    )
    df["Flag_Distribution_Tail_High"] = (
        modal.notna() & (modal > p999_series) & (modal <= hard_hi_series)
    )

    # Combined anomaly and exclusion flags
    df["Excluded_From_Clean"] = (
        df["Flag_Modal_Lt_1"]
        | df["Flag_Modal_Gt_100k"]
        | df["Flag_Price_Order_Inconsistent"]
        | df["Flag_Commodity_Extreme_Low"]
        | df["Flag_Commodity_Extreme_High"]
        | df["Flag_Cross_Year_Duplicate_Key"]
    )

    flag_cols = [
        ("modal_lt_1", "Flag_Modal_Lt_1"),
        ("modal_gt_100k", "Flag_Modal_Gt_100k"),
        ("price_order_inconsistent", "Flag_Price_Order_Inconsistent"),
        ("commodity_extreme_low", "Flag_Commodity_Extreme_Low"),
        ("commodity_extreme_high", "Flag_Commodity_Extreme_High"),
        ("cross_year_duplicate_key", "Flag_Cross_Year_Duplicate_Key"),
        ("missing_min_max", "Flag_Missing_Min_Max"),
        ("min_max_spread_outlier", "Flag_Min_Max_Spread_Outlier"),
        ("distribution_tail_low_p001", "Flag_Distribution_Tail_Low"),
        ("distribution_tail_high_p999", "Flag_Distribution_Tail_High"),
    ]
    df["Any_Anomaly_Flag"] = False
    for _, col in flag_cols:
        df["Any_Anomaly_Flag"] = df["Any_Anomaly_Flag"] | df[col]

    # Build concise Anomaly_Reasons string ONLY for flagged rows
    anom_idx = df.index[df["Any_Anomaly_Flag"]]
    reasons = pd.Series("", index=df.index, dtype="object")
    if len(anom_idx) > 0:
        sub_flags = df.loc[anom_idx, [c for _, c in flag_cols]]
        reason_list: list[str] = []
        labels = [lbl for lbl, _ in flag_cols]
        for row_vals in sub_flags.to_numpy():
            reason_list.append("|".join(lbl for lbl, triggered in zip(labels, row_vals) if triggered))
        reasons.loc[anom_idx] = reason_list
    df["Anomaly_Reasons"] = reasons

    audit = {
        "dup_full_raw": dup_full_raw,
        "dup_raw_key": dup_raw_key,
        "dup_std_key": dup_std_key,
        "dist_summary": dist_summary,
        "p001_map": p001_map,
        "p999_map": p999_map,
    }
    return df, audit


def write_outputs(
    df: pd.DataFrame,
    map_df: pd.DataFrame,
    audit: dict,
    total_raw_rows_scanned: int,
    elapsed_s: float,
) -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    # Sort deterministically by Commodity, Market, Arrival_Date (Task 13)
    sort_cols = ["Commodity", "Market", "Arrival_Date", "District", "Variety", "Grade"]
    df = df.sort_values(sort_cols, kind="mergesort").reset_index(drop=True)

    clean_df = df[~df["Excluded_From_Clean"]].reset_index(drop=True)
    anom_df = df[df["Any_Anomaly_Flag"]].reset_index(drop=True)

    ordered_cols = [
        "State",
        "District",
        "Market",
        "Commodity",
        "Commodity_Code",
        "Variety",
        "Grade",
        "Arrival_Date",
        "Min_Price",
        "Max_Price",
        "Modal_Price",
        "Original_District",
        "Original_Market",
        "Original_Commodity",
        "Is_Vidarbha_Target_District",
        "Market_Mapping_Rule",
        "Market_Name_Changed_Nov2025",
        "Flag_Missing_Min_Max",
        "Flag_Modal_Lt_1",
        "Flag_Modal_Gt_100k",
        "Flag_Price_Order_Inconsistent",
        "Flag_Commodity_Extreme_Low",
        "Flag_Commodity_Extreme_High",
        "Flag_Min_Max_Spread_Outlier",
        "Flag_Distribution_Tail_Low",
        "Flag_Distribution_Tail_High",
        "Flag_Cross_Year_Duplicate_Key",
        "Any_Anomaly_Flag",
        "Excluded_From_Clean",
        "Anomaly_Reasons",
    ]

    clean_path = OUTPUT_DIR / "maharashtra_target_commodities.parquet"
    anom_path = OUTPUT_DIR / "price_anomalies.parquet"
    clean_df[ordered_cols].to_parquet(clean_path, index=False, compression="snappy")
    anom_df[ordered_cols].to_parquet(anom_path, index=False, compression="snappy")

    # Save market_name_mapping.csv
    mkt_map_path = OUTPUT_DIR / "market_name_mapping.csv"
    map_df.to_csv(mkt_map_path, index=False, encoding="utf-8")

    # Save commodity_name_mapping.csv
    com_rows = []
    for orig_c, std_c in COMMODITY_MAP.items():
        sub = df[df["Original_Commodity"] == orig_c]
        sub_clean = clean_df[clean_df["Original_Commodity"] == orig_c]
        com_rows.append(
            {
                "original_commodity": orig_c,
                "commodity_code": int(sub["Commodity_Code"].dropna().iloc[0]) if len(sub) else "",
                "standardized_commodity": std_c,
                "raw_maharashtra_records": len(sub),
                "retained_clean_records": len(sub_clean),
                "excluded_records": len(sub) - len(sub_clean),
                "flagged_anomalies_total": int(sub["Any_Anomaly_Flag"].sum()),
                "min_date": str(sub_clean["Arrival_Date"].min()) if len(sub_clean) else "",
                "max_date": str(sub_clean["Arrival_Date"].max()) if len(sub_clean) else "",
                "unique_markets_clean": int(sub_clean["Market"].nunique()),
                "vidarbha_clean_records": int(sub_clean["Is_Vidarbha_Target_District"].sum()),
            }
        )
    com_map_df = pd.DataFrame(com_rows)
    com_map_path = OUTPUT_DIR / "commodity_name_mapping.csv"
    com_map_df.to_csv(com_map_path, index=False, encoding="utf-8")

    # Calculate reporting metrics
    total_filtered = len(df)
    retained_count = len(clean_df)
    excluded_count = total_filtered - retained_count
    total_flagged = len(anom_df)
    unique_orig_markets = int(df[["Original_District", "Original_Market"]].drop_duplicates().shape[0])
    unique_std_markets = int(clean_df[["District", "Market"]].drop_duplicates().shape[0])
    unique_std_market_names = int(clean_df["Market"].nunique())
    unique_std_districts = int(clean_df["District"].nunique())
    apmc_mapped_markets = int(map_df["apmc_suffix_justified"].sum())
    apmc_mapped_rows = int(clean_df["Market_Name_Changed_Nov2025"].sum())

    # Check November 2025 gap on clean Maharashtra dataset
    nov_dec_2025 = clean_df[
        (clean_df["Arrival_Date"] >= pd.Timestamp("2025-11-01").date())
        & (clean_df["Arrival_Date"] <= pd.Timestamp("2025-12-31").date())
    ]
    reported_days_nov_dec = sorted(nov_dec_2025["Arrival_Date"].unique())
    gap_start = None
    gap_end = None
    gap_len = 0
    for i in range(1, len(reported_days_nov_dec)):
        diff = (reported_days_nov_dec[i] - reported_days_nov_dec[i - 1]).days - 1
        if diff > gap_len:
            gap_len = diff
            gap_start = reported_days_nov_dec[i - 1]
            gap_end = reported_days_nov_dec[i]

    lines: list[str] = []
    lines.append("# KrishiNirnay AI - Preprocessing Report (Maharashtra 6 Target Commodities, 2015-2025)")
    lines.append("")
    lines.append("## 1. Pipeline Overview & Reproducibility")
    lines.append(f"- **Script**: `D:\\sipna hackthon\\dataset\\preprocess_market_data.py`")
    lines.append(f"- **Raw source directory**: `D:\\sipna hackthon\\dataset\\raw` (`11` yearly Parquet files, `{total_raw_rows_scanned:,}` total All-India rows scanned read-only one file at a time)")
    lines.append(f"- **Maharashtra + 6 target commodities extracted**: `{total_filtered:,}` rows")
    lines.append(f"- **Retained clean records** (`maharashtra_target_commodities.parquet`): `{retained_count:,}` rows")
    lines.append(f"- **Excluded corrupt records**: `{excluded_count:,}` rows ({excluded_count / total_filtered * 100:.4f}%)")
    lines.append(f"- **Total flagged anomaly records** (`price_anomalies.parquet`, includes both excluded + soft-flagged retained rows): `{total_flagged:,}` rows ({total_flagged / total_filtered * 100:.4f}%)")
    lines.append(f"- **Runtime**: `{elapsed_s:.2f}s`")
    lines.append("")
    lines.append("## 2. Geographic & Market Standardization")
    lines.append(f"- **District spelling rules**: `Amarawati -> Amravati`, `Vashim -> Washim`, `Yeotmal -> Yavatmal`")
    lines.append(f"- **Unique Maharashtra districts (clean)**: `{unique_std_districts}` (focus Vidarbha-5: `Akola`, `Amravati`, `Nagpur`, `Washim`, `Yavatmal`)")
    lines.append(f"- **Original `(District, Market)` labels**: `{unique_orig_markets}` -> **Standardized `(District, Market)` entities**: `{unique_std_markets}` (`{unique_std_market_names}` unique standardized market names)")
    lines.append(f"- **November 2025 `' APMC'` suffix mapping**: `{apmc_mapped_markets}` post-Nov-2025 `' APMC'` market labels matched 1-to-1 to exact same-district legacy markets pre-`2025-11-15` (`{apmc_mapped_rows:,}` retained Dec 2025 rows linked seamlessly while preserving `Original_Market`)")
    if gap_start is not None and gap_end is not None:
        lines.append(f"- **Preserved reporting gap**: `{gap_len}` consecutive missing days between `{gap_start}` and `{gap_end}` (zero synthetic interpolation)")
    lines.append("")
    lines.append("## 3. Commodity Coverage & Mapping")
    lines.append("| Standardized | Original AGMARKNET Name | Code | Raw MH Rows | Retained Clean | Excluded | Flagged Anomalies | Date Range | Clean Markets | Vidarbha-5 Rows |")
    lines.append("|---|---|---:|---:|---:|---:|---:|---|---:|---:|")
    for r in com_rows:
        lines.append(
            f"| {r['standardized_commodity']} | {r['original_commodity']} | {r['commodity_code']} | "
            f"{r['raw_maharashtra_records']:,} | {r['retained_clean_records']:,} | {r['excluded_records']:,} | "
            f"{r['flagged_anomalies_total']:,} | {r['min_date']}..{r['max_date']} | {r['unique_markets_clean']} | {r['vidarbha_clean_records']:,} |"
        )
    lines.append("")
    lines.append("## 4. Commodity-Specific Price Distributions & Exclusion Rules")
    lines.append("All `Min_Price`, `Max_Price`, and `Modal_Price` units are INR/quintal. Missing `Min_Price` (`87` rows) are preserved strictly as `NULL` (never imputed).")
    lines.append("")
    lines.append("| Commodity | Min | p0.1% | p1% | Median | p99% | p99.9% | Max | Hard Exclusion Bounds (INR/qtl) |")
    lines.append("|---|---:|---:|---:|---:|---:|---:|---:|---|")
    for com in ["Soybean", "Wheat", "Cotton", "Maize", "Tur", "Chana"]:
        qs = audit["dist_summary"][com]
        lo, hi = COMMODITY_HARD_BOUNDS[com]
        lines.append(
            f"| {com} | {qs[0.0]:,.1f} | {qs[0.001]:,.1f} | {qs[0.01]:,.1f} | {qs[0.5]:,.1f} | "
            f"{qs[0.99]:,.1f} | {qs[0.999]:,.1f} | {qs[1.0]:,.1f} | `[INR {lo:,.0f}, INR {hi:,.0f}]` |"
        )
    lines.append("")
    lines.append("### Anomaly Breakdown")
    lines.append("| Flag Column | Action | Row Count |")
    lines.append("|---|---|---:|")
    for col, action in [
        ("Flag_Modal_Lt_1", "Exclude (`Modal < 1`)"),
        ("Flag_Modal_Gt_100k", "Exclude (`Modal > 100,000`)"),
        ("Flag_Price_Order_Inconsistent", "Exclude (`Min > Modal` / `Modal > Max` / `Min > Max`)"),
        ("Flag_Commodity_Extreme_Low", "Exclude (`Modal < commodity_hard_floor`)"),
        ("Flag_Commodity_Extreme_High", "Exclude (`Modal > commodity_hard_ceiling`)"),
        ("Flag_Cross_Year_Duplicate_Key", "Exclude (Standardized key duplicate)"),
        ("Flag_Missing_Min_Max", "Retain with flag (`Min_Price` or `Max_Price` is NULL)"),
        ("Flag_Min_Max_Spread_Outlier", "Retain with flag (`Max/Min >= 5x` or `Modal/Min >= 5x`)"),
        ("Flag_Distribution_Tail_Low", "Retain with flag (`hard_floor <= Modal < p0.1%`)"),
        ("Flag_Distribution_Tail_High", "Retain with flag (`p99.9% < Modal <= hard_ceiling`)"),
    ]:
        lines.append(f"| `{col}` | {action} | {int(df[col].sum()):,} |")
    lines.append("")
    lines.append("## 5. Cross-Year Duplicate Verification")
    lines.append(f"- Full 11-column exact row duplicates across 2015-2025: `{audit['dup_full_raw']}`")
    lines.append(f"- Raw 7-column key duplicates (`State, Original_District, Original_Market, Original_Commodity, Variety, Grade, Arrival_Date`): `{audit['dup_raw_key']}`")
    lines.append(f"- Standardized 7-column key duplicates after district/market/APMC mapping: `{audit['dup_std_key']}`")
    lines.append("")
    lines.append("## 6. Vidarbha Target Districts (Retained Clean Dataset)")
    lines.append("| Standardized District | Clean Records | Clean Markets | Commodities | Date Range |")
    lines.append("|---|---:|---:|---:|---|")
    for dist in sorted(VIDARBHA_TARGET_DISTRICTS):
        dsub = clean_df[clean_df["District"] == dist]
        lines.append(
            f"| {dist} | {len(dsub):,} | {dsub['Market'].nunique()} | {dsub['Commodity'].nunique()} | "
            f"{dsub['Arrival_Date'].min()}..{dsub['Arrival_Date'].max()} |"
        )
    lines.append("")

    report_path = OUTPUT_DIR / "preprocessing_report.md"
    report_path.write_text("\n".join(lines), encoding="utf-8")

    print(
        f"[done] Saved clean={retained_count:,}, excluded={excluded_count:,}, flagged_anomalies={total_flagged:,}, "
        f"unique_markets={unique_std_markets} ({unique_std_market_names} names) in {elapsed_s:.2f}s",
        flush=True,
    )


def main() -> None:
    t0 = time.perf_counter()
    raw_df, total_raw_scanned = stream_maharashtra_target_records()
    map_df, market_lookup = build_market_mapping(raw_df)
    flagged_df, audit = apply_standardization_and_flags(raw_df, market_lookup)
    del raw_df
    gc.collect()
    elapsed_s = time.perf_counter() - t0
    write_outputs(flagged_df, map_df, audit, total_raw_scanned, elapsed_s)


if __name__ == "__main__":
    main()

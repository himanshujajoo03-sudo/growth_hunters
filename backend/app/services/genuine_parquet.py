from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
import gc
import math
import re
from statistics import mean, stdev
from threading import Lock
from typing import Any

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from app.config import settings
from app.schemas import (
    CommodityComparisonItem,
    CommodityCoverageOut,
    DistrictBenchmarkOut,
    MandiComparisonItem,
    MandiCoverageOut,
    MandiOut,
    MandiWindowComparisonOut,
    MarketPriceOut,
    MonthlySeasonalPriceOut,
    PriceIntelligenceOut,
    PriceTrendPointOut,
    TargetDistrictCoverageOut,
    VolatilityMetricsOut,
)


class GenuineDatasetUnavailableError(RuntimeError):
    """Raised when the processed genuine Parquet dataset is missing or unreadable."""


@dataclass(frozen=True)
class CommoditySpec:
    slug: str
    name: str
    default_variety: str
    season: str
    unit: str
    msp: float | None
    msp_label: str | None
    storage_shelf_life_days: int
    storage_cost_per_qtl_month: float
    moisture_standard_pct: float


TARGET_COMMODITY_SPECS: dict[str, CommoditySpec] = {
    'soybean': CommoditySpec(
        slug='soybean',
        name='Soybean',
        default_variety='Yellow FAQ',
        season='Kharif',
        unit='Quintal',
        msp=4892.0,
        msp_label='KMS 2026-27 MSP',
        storage_shelf_life_days=210,
        storage_cost_per_qtl_month=45.0,
        moisture_standard_pct=10.5,
    ),
    'wheat': CommoditySpec(
        slug='wheat',
        name='Wheat',
        default_variety='Sharbati / Lokwan (FAQ)',
        season='Rabi',
        unit='Quintal',
        msp=2425.0,
        msp_label='RMS 2026-27 MSP',
        storage_shelf_life_days=270,
        storage_cost_per_qtl_month=32.0,
        moisture_standard_pct=12.0,
    ),
    'cotton': CommoditySpec(
        slug='cotton',
        name='Cotton',
        default_variety='Kapas Medium Staple',
        season='Kharif',
        unit='Quintal',
        msp=7121.0,
        msp_label='KMS 2026-27 MSP',
        storage_shelf_life_days=180,
        storage_cost_per_qtl_month=58.0,
        moisture_standard_pct=8.5,
    ),
    'maize': CommoditySpec(
        slug='maize',
        name='Maize',
        default_variety='Yellow / Hybrid FAQ',
        season='Kharif',
        unit='Quintal',
        msp=2225.0,
        msp_label='KMS 2026-27 MSP',
        storage_shelf_life_days=180,
        storage_cost_per_qtl_month=35.0,
        moisture_standard_pct=14.0,
    ),
    'tur': CommoditySpec(
        slug='tur',
        name='Tur',
        default_variety='Arhar / Red Gram (Whole)',
        season='Kharif',
        unit='Quintal',
        msp=7550.0,
        msp_label='KMS 2026-27 MSP',
        storage_shelf_life_days=300,
        storage_cost_per_qtl_month=52.0,
        moisture_standard_pct=12.0,
    ),
    'chana': CommoditySpec(
        slug='chana',
        name='Chana',
        default_variety='Desi Chickpea (Bold)',
        season='Rabi',
        unit='Quintal',
        msp=5650.0,
        msp_label='RMS 2026-27 MSP',
        storage_shelf_life_days=240,
        storage_cost_per_qtl_month=48.0,
        moisture_standard_pct=11.0,
    ),
}

COMMODITY_ALIASES: dict[str, str] = {
    'soybean': 'soybean',
    'soyabean': 'soybean',
    'wheat': 'wheat',
    'cotton': 'cotton',
    'maize': 'maize',
    'tur': 'tur',
    'arhar': 'tur',
    'arhar (tur/red gram)(whole)': 'tur',
    'chana': 'chana',
    'bengal gram (gram)(whole)': 'chana',
    'gram': 'chana',
}

VIDARBHA_TARGET_DISTRICTS = ['Akola', 'Amravati', 'Nagpur', 'Washim', 'Yavatmal']
PARQUET_SOURCE_NAME = 'agmarknet_maharashtra_parquet_2015_2025'

_STORE_LOCK = Lock()
_RESULT_CACHE_LOCK = Lock()
_CACHED_STORE: dict[str, Any] | None = None
_CACHED_PATH_KEY: str | None = None
_INTEL_CACHE_MAX = 48


def resolve_target_commodity_slug(raw: str | None) -> str | None:
    if not raw or not raw.strip():
        return None
    return COMMODITY_ALIASES.get(raw.strip().lower())


def _make_apmc_code(district: str, market: str, used: set[str]) -> str:
    d_tok = re.sub(r'[^A-Z0-9]', '', district.upper())[:3] or 'DST'
    m_tok = re.sub(r'[^A-Z0-9]', '', market.upper())[:10] or 'MKT'
    base = f'MH-{d_tok}-{m_tok}'
    code = base
    idx = 2
    while code in used:
        code = f'{base}-{idx}'
        idx += 1
    used.add(code)
    return code


def clear_parquet_cache() -> None:
    global _CACHED_STORE, _CACHED_PATH_KEY
    with _STORE_LOCK:
        _CACHED_STORE = None
        _CACHED_PATH_KEY = None


def get_parquet_store() -> dict[str, Any]:
    """Load processed genuine Maharashtra Parquet data read-only into indexed memory."""
    global _CACHED_STORE, _CACHED_PATH_KEY
    if not settings.use_genuine_parquet:
        raise GenuineDatasetUnavailableError('Genuine Parquet integration is disabled via configuration.')

    path = settings.resolved_genuine_parquet_path
    path_key = str(path)
    if _CACHED_STORE is not None and _CACHED_PATH_KEY == path_key:
        return _CACHED_STORE

    with _STORE_LOCK:
        if _CACHED_STORE is not None and _CACHED_PATH_KEY == path_key:
            return _CACHED_STORE

        if not path.exists():
            raise GenuineDatasetUnavailableError(
                f'Genuine processed Parquet dataset not found at {path}. '
                'Ensure dataset/processed/maharashtra_target_commodities.parquet exists or configure GENUINE_PARQUET_PATH.'
            )

        try:
            cols = [
                'State',
                'District',
                'Market',
                'Commodity',
                'Variety',
                'Grade',
                'Arrival_Date',
                'Min_Price',
                'Max_Price',
                'Modal_Price',
                'Excluded_From_Clean',
            ]
            pf = pq.ParquetFile(path, memory_map=True)
            chunks: dict[str, list[pd.DataFrame]] = {slug: [] for slug in TARGET_COMMODITY_SPECS}
            entity_pairs: set[tuple[str, str, str]] = set()
            has_excluded = 'Excluded_From_Clean' in pf.schema_arrow.names
            read_cols = [c for c in cols if c in pf.schema_arrow.names]

            for batch in pf.iter_batches(batch_size=100_000, columns=read_cols, use_threads=False):
                if has_excluded:
                    keep_mask = pc.invert(pc.cast(batch['Excluded_From_Clean'], pa.bool_()))
                    batch = batch.filter(keep_mask)
                    if batch.num_rows == 0:
                        continue
                bdf = batch.to_pandas(use_threads=False)
                del batch
                if 'Excluded_From_Clean' in bdf.columns:
                    bdf.drop(columns=['Excluded_From_Clean'], inplace=True)

                bdf['commodity_slug'] = bdf['Commodity'].astype(str).str.lower().map(COMMODITY_ALIASES)
                bdf = bdf[bdf['commodity_slug'].isin(TARGET_COMMODITY_SPECS.keys())].copy()
                if bdf.empty:
                    del bdf
                    continue

                first_dt = bdf['Arrival_Date'].iloc[0]
                if type(first_dt) is not date:
                    bdf['Arrival_Date'] = pd.to_datetime(bdf['Arrival_Date']).dt.date
                for col in ('State', 'District', 'Market', 'Commodity', 'Variety', 'Grade', 'commodity_slug'):
                    if bdf[col].isna().any():
                        bdf[col] = bdf[col].fillna('').astype(str)

                for st, dist, mkt in bdf[['State', 'District', 'Market']].drop_duplicates().itertuples(index=False, name=None):
                    entity_pairs.add((st, dist, mkt))

                for slug, sub_grp in bdf.groupby('commodity_slug', sort=False):
                    chunks[str(slug)].append(sub_grp.reset_index(drop=True))
                del bdf
                pa.default_memory_pool().release_unused()
            del pf
            gc.collect()
        except Exception as exc:
            raise GenuineDatasetUnavailableError(
                f'Failed to load genuine Parquet dataset from {path}: {exc}'
            ) from exc

        # Build deterministic APMC code mapping for all unique (District, Market) entities
        sorted_entities = sorted(entity_pairs, key=lambda item: (item[1], item[2], item[0]))
        used_codes: set[str] = set()
        apmc_map: dict[tuple[str, str], str] = {}
        apmc_meta: dict[str, dict[str, Any]] = {}
        name_to_apmc: dict[str, str] = {}
        seen_dm: set[tuple[str, str]] = set()
        entities_count = 0

        for st, dist, mkt in sorted_entities:
            if (dist, mkt) in seen_dm:
                continue
            seen_dm.add((dist, mkt))
            code = _make_apmc_code(dist, mkt, used_codes)
            apmc_map[(dist, mkt)] = code
            apmc_meta[code] = {
                'id': 10_000 + entities_count,
                'apmc_code': code,
                'name': mkt,
                'district': dist,
                'state': st,
                'distance_km': None,
                'mandi_fee_pct': 1.0,
                'hammali_per_qtl': 22.0,
                'active_buyers': None,
                'procurement_desk_open': False,
            }
            name_to_apmc.setdefault(mkt.lower(), code)
            entities_count += 1

        apmc_cats = sorted(apmc_meta.keys())
        apmc_cat_idx = {c: i for i, c in enumerate(apmc_cats)}

        by_commodity: dict[str, pd.DataFrame] = {}
        total_records = 0
        min_date: date | None = None
        max_date: date | None = None
        missing_min_price = 0
        missing_max_price = 0
        all_districts: set[str] = set()
        mkt_stats: dict[tuple[str, str, str, str], list[Any]] = {}
        vid_stats: dict[tuple[str, str, str], int] = {}

        for slug in TARGET_COMMODITY_SPECS:
            slug_chunks = chunks.pop(slug)
            if not slug_chunks:
                empty_df = pd.DataFrame(
                    columns=[
                        'State', 'District', 'Market', 'Commodity', 'Variety', 'Grade',
                        'Arrival_Date', 'Min_Price', 'Max_Price', 'Modal_Price', 'commodity_slug', 'apmc_code',
                    ]
                )
                by_commodity[slug] = empty_df
                continue

            sub = pd.concat(slug_chunks, ignore_index=True)
            del slug_chunks

            for col in ('State', 'District', 'Market', 'Commodity', 'Variety', 'Grade', 'commodity_slug'):
                sub[col] = sub[col].astype('category')

            # Assign categorical apmc_code via vectorized category codes
            d_cats = sub['District'].cat.categories
            m_cats = sub['Market'].cat.categories
            n_mkts = len(m_cats) + 1
            d_to_idx = {str(v): i for i, v in enumerate(d_cats)}
            m_to_idx = {str(v): i for i, v in enumerate(m_cats)}
            pair_lookup = np.full(len(d_cats) * n_mkts, -1, dtype=np.int32)
            for (dist, mkt), code in apmc_map.items():
                di = d_to_idx.get(dist)
                mi = m_to_idx.get(mkt)
                if di is not None and mi is not None:
                    pair_lookup[di * n_mkts + mi] = apmc_cat_idx[code]
            pair_ids = (
                sub['District'].cat.codes.to_numpy(dtype=np.int32) * n_mkts
                + sub['Market'].cat.codes.to_numpy(dtype=np.int32)
            )
            sub['apmc_code'] = pd.Categorical.from_codes(
                pair_lookup[pair_ids], categories=apmc_cats, ordered=False
            )
            sub['apmc_code'] = sub['apmc_code'].cat.remove_unused_categories()
            del pair_lookup, pair_ids

            if not sub['Arrival_Date'].is_monotonic_increasing:
                sub = sub.sort_values('Arrival_Date').reset_index(drop=True)

            total_records += int(len(sub))
            s_min = sub['Arrival_Date'].min()
            s_max = sub['Arrival_Date'].max()
            if s_min is not None and (min_date is None or s_min < min_date):
                min_date = s_min
            if s_max is not None and (max_date is None or s_max > max_date):
                max_date = s_max
            missing_min_price += int(sub['Min_Price'].isna().sum())
            missing_max_price += int(sub['Max_Price'].isna().sum())
            all_districts.update(str(d) for d in sub['District'].cat.categories)

            mkt_grp = sub.groupby(['apmc_code', 'Market', 'District', 'State'], sort=False, observed=True).agg(
                cnt=('Modal_Price', 'size'),
                min_d=('Arrival_Date', 'min'),
                max_d=('Arrival_Date', 'max'),
            )
            for k, r in mkt_grp.iterrows():
                mk = (str(k[0]), str(k[1]), str(k[2]), str(k[3]))
                cur = mkt_stats.get(mk)
                cnt = int(r['cnt'])
                rmin = r['min_d']
                rmax = r['max_d']
                if cur is None:
                    mkt_stats[mk] = [cnt, rmin, rmax]
                else:
                    cur[0] += cnt
                    if rmin < cur[1]:
                        cur[1] = rmin
                    if rmax > cur[2]:
                        cur[2] = rmax

            vid_sub = sub[sub['District'].isin(VIDARBHA_TARGET_DISTRICTS)]
            if not vid_sub.empty:
                vid_grp = vid_sub.groupby(['Commodity', 'District', 'State'], sort=False, observed=True).size()
                for k, cnt in vid_grp.items():
                    vk = (str(k[0]), str(k[1]), str(k[2]))
                    vid_stats[vk] = vid_stats.get(vk, 0) + int(cnt)

            by_commodity[slug] = sub
            gc.collect()
            pa.default_memory_pool().release_unused()

        quality_mkt_rows = [
            MandiCoverageOut(
                apmc_code=k[0],
                mandi_name=k[1],
                district=k[2],
                state=k[3],
                genuine_records=v[0],
                synthetic_demo_records=0,
                earliest_date=v[1],
                latest_date=v[2],
            )
            for k, v in sorted(mkt_stats.items(), key=lambda kv: kv[1][0], reverse=True)[:30]
        ]
        quality_vid_rows = [
            TargetDistrictCoverageOut(
                commodity=k[0],
                district=k[1],
                state=k[2],
                genuine_records=cnt,
                synthetic_demo_records=0,
            )
            for k, cnt in vid_stats.items()
        ]
        unique_markets = entities_count
        unique_districts = len(all_districts)
        del mkt_stats, vid_stats, entity_pairs
        gc.collect()
        pa.default_memory_pool().release_unused()

        source_label = (
            f'agmarknet_maharashtra_parquet_{min_date.year}_{max_date.year}'
            if min_date is not None and max_date is not None
            else PARQUET_SOURCE_NAME
        )

        store = {
            'path': path,
            'source_name': source_label,
            'by_commodity': by_commodity,
            'apmc_meta': apmc_meta,
            'dm_to_apmc': apmc_map,
            'name_to_apmc': name_to_apmc,
            'total_records': total_records,
            'min_date': min_date,
            'max_date': max_date,
            'missing_min_price': missing_min_price,
            'missing_max_price': missing_max_price,
            'unique_markets': unique_markets,
            'unique_districts': unique_districts,
            'quality_mkt_rows': quality_mkt_rows,
            'quality_vid_rows': quality_vid_rows,
            'default_commodity_comparisons': None,
            'mandi_comparisons_cache': {},
            'intel_cache': {},
        }
        _CACHED_STORE = store
        _CACHED_PATH_KEY = path_key
        return store


def resolve_apmc_code(mandi_input: str | None) -> dict[str, Any] | None:
    if not mandi_input or not mandi_input.strip():
        return None
    store = get_parquet_store()
    term = mandi_input.strip()
    upper = term.upper()
    if upper in store['apmc_meta']:
        return store['apmc_meta'][upper]
    lower = term.lower()
    if lower in store['name_to_apmc']:
        return store['apmc_meta'][store['name_to_apmc'][lower]]
    # Substring fallback matching exact market name cleanly (sorted by code deterministically)
    matches = [
        meta
        for meta in store['apmc_meta'].values()
        if lower in meta['name'].lower() or lower == meta['district'].lower()
    ]
    if matches:
        matches.sort(key=lambda m: (m['name'].lower() != lower, m['name']))
        return matches[0]
    return None


def _state_allows_maharashtra(state: str | None) -> bool:
    if not state or state.strip().upper() == 'ALL':
        return True
    return state.strip().lower() == 'maharashtra'


def list_parquet_mandis(
    state: str | None = None,
    district: str | None = None,
    procurement_desk_open: bool | None = None,
    q: str | None = None,
) -> list[MandiOut]:
    if not _state_allows_maharashtra(state):
        return []
    if procurement_desk_open is True:
        return []
    store = get_parquet_store()
    items = list(store['apmc_meta'].values())
    if district and district.strip():
        dl = district.strip().lower()
        items = [m for m in items if dl in m['district'].lower()]
    if q and q.strip():
        ql = q.strip().lower()
        items = [
            m
            for m in items
            if ql in m['name'].lower() or ql in m['district'].lower() or ql in m['apmc_code'].lower()
        ]
    return [MandiOut(**m) for m in items]


def get_parquet_commodity_comparisons(
    state: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> list[CommodityComparisonItem]:
    store = get_parquet_store()
    if not _state_allows_maharashtra(state):
        return [
            CommodityComparisonItem(
                commodity_slug=spec.slug,
                commodity_name=spec.name,
                variety=spec.default_variety,
                season=spec.season,
                msp=spec.msp,
                observations_count=0,
                latest_date=None,
                avg_modal_price=None,
                min_observed_price=None,
                max_observed_price=None,
                latest_modal_price=None,
                msp_spread_pct=None,
                reported_arrivals_tonnes=None,
                missing_arrival_records=0,
                data_classification='genuine',
                is_historical=True,
            )
            for spec in TARGET_COMMODITY_SPECS.values()
        ]

    if date_from is None and date_to is None and store['default_commodity_comparisons'] is not None:
        return list(store['default_commodity_comparisons'])

    out: list[CommodityComparisonItem] = []
    for slug, spec in TARGET_COMMODITY_SPECS.items():
        sub = store['by_commodity'][slug]
        if date_from is not None:
            sub = sub[sub['Arrival_Date'] >= date_from]
        if date_to is not None:
            sub = sub[sub['Arrival_Date'] <= date_to]

        if sub.empty:
            out.append(
                CommodityComparisonItem(
                    commodity_slug=spec.slug,
                    commodity_name=spec.name,
                    variety=spec.default_variety,
                    season=spec.season,
                    msp=spec.msp,
                    observations_count=0,
                    latest_date=None,
                    avg_modal_price=None,
                    min_observed_price=None,
                    max_observed_price=None,
                    latest_modal_price=None,
                    msp_spread_pct=None,
                    reported_arrivals_tonnes=None,
                    missing_arrival_records=0,
                    data_classification='genuine',
                    is_historical=True,
                )
            )
            continue

        latest_date = sub['Arrival_Date'].max()
        latest_day = sub[sub['Arrival_Date'] == latest_date]
        latest_modal = round(float(latest_day['Modal_Price'].mean()), 2)
        avg_modal = round(float(sub['Modal_Price'].mean()), 2)
        min_obs = round(float(sub['Min_Price'].dropna().min()), 2) if sub['Min_Price'].notna().any() else round(float(sub['Modal_Price'].min()), 2)
        max_obs = round(float(sub['Max_Price'].dropna().max()), 2) if sub['Max_Price'].notna().any() else round(float(sub['Modal_Price'].max()), 2)
        msp_gap = round(((latest_modal - spec.msp) / spec.msp) * 100.0, 2) if spec.msp else None

        out.append(
            CommodityComparisonItem(
                commodity_slug=spec.slug,
                commodity_name=spec.name,
                variety=spec.default_variety,
                season=spec.season,
                msp=spec.msp,
                observations_count=int(len(sub)),
                latest_date=latest_date,
                avg_modal_price=avg_modal,
                min_observed_price=min_obs,
                max_observed_price=max_obs,
                latest_modal_price=latest_modal,
                msp_spread_pct=msp_gap,
                reported_arrivals_tonnes=None,  # Source dataset has zero arrival quantity column
                missing_arrival_records=int(len(sub)),
                data_classification='genuine',
                is_historical=True,
            )
        )
    if date_from is None and date_to is None:
        with _RESULT_CACHE_LOCK:
            if store['default_commodity_comparisons'] is None:
                store['default_commodity_comparisons'] = list(out)
    return out


def get_parquet_mandi_comparisons(
    commodity_slug: str,
    state: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> list[MandiComparisonItem]:
    slug = resolve_target_commodity_slug(commodity_slug)
    if not slug or not _state_allows_maharashtra(state):
        return []
    store = get_parquet_store()
    if date_from is None and date_to is None and slug in store['mandi_comparisons_cache']:
        return list(store['mandi_comparisons_cache'][slug])

    sub = store['by_commodity'][slug]
    if date_from is not None:
        sub = sub[sub['Arrival_Date'] >= date_from]
    if date_to is not None:
        sub = sub[sub['Arrival_Date'] <= date_to]
    if sub.empty:
        return []

    # Latest row per apmc_code (using mean if multiple varieties reported on latest date)
    grp = sub.groupby('apmc_code', sort=False, observed=True).agg(
        observations_count=('Modal_Price', 'size'),
        avg_modal_price=('Modal_Price', 'mean'),
        latest_date=('Arrival_Date', 'max'),
    )
    latest_joined = sub.merge(grp[['latest_date']], left_on=['apmc_code', 'Arrival_Date'], right_on=['apmc_code', 'latest_date'])
    latest_vals = latest_joined.groupby('apmc_code', sort=False, observed=True).agg(
        latest_modal_price=('Modal_Price', 'mean'),
        min_price=('Min_Price', 'min'),
        max_price=('Max_Price', 'max'),
    )
    merged = grp.join(latest_vals)

    apmc_meta = store['apmc_meta']
    source_name = store['source_name']
    items: list[MandiComparisonItem] = []
    for code, obs_cnt, avg_p, l_dt, l_modal, min_v, max_v in zip(
        merged.index,
        merged['observations_count'].tolist(),
        merged['avg_modal_price'].tolist(),
        merged['latest_date'].tolist(),
        merged['latest_modal_price'].tolist(),
        merged['min_price'].tolist(),
        merged['max_price'].tolist(),
    ):
        meta = apmc_meta[str(code)]
        min_p = round(float(min_v), 2) if pd.notna(min_v) else None
        max_p = round(float(max_v), 2) if pd.notna(max_v) else None
        items.append(
            MandiComparisonItem(
                apmc_code=meta['apmc_code'],
                mandi_name=meta['name'],
                district=meta['district'],
                state=meta['state'],
                distance_km=None,
                mandi_fee_pct=meta['mandi_fee_pct'],
                hammali_per_qtl=meta['hammali_per_qtl'],
                procurement_desk_open=meta['procurement_desk_open'],
                latest_date=l_dt,
                latest_modal_price=round(float(l_modal), 2),
                min_price=min_p,
                max_price=max_p,
                avg_modal_price=round(float(avg_p), 2),
                latest_arrival_tonnes=None,
                observations_count=int(obs_cnt),
                source=source_name,
                data_classification='genuine',
                is_historical=True,
            )
        )

    items.sort(key=lambda x: (x.latest_date or date.min, x.latest_modal_price or 0.0), reverse=True)
    if date_from is None and date_to is None:
        with _RESULT_CACHE_LOCK:
            store['mandi_comparisons_cache'].setdefault(slug, list(items))
    return items


def query_parquet_prices(
    commodity: str | None = None,
    mandi: str | None = None,
    district: str | None = None,
    state: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    limit: int = 100,
    offset: int = 0,
) -> tuple[int, list[MarketPriceOut]]:
    if not _state_allows_maharashtra(state):
        return 0, []
    store = get_parquet_store()
    if commodity:
        slug = resolve_target_commodity_slug(commodity)
        if not slug:
            return 0, []
        sub = store['by_commodity'][slug]
    else:
        sub = pd.concat(store['by_commodity'].values(), ignore_index=True)

    if mandi:
        resolved = resolve_apmc_code(mandi)
        if resolved:
            sub = sub[sub['apmc_code'] == resolved['apmc_code']]
        else:
            ml = mandi.strip().lower()
            sub = sub[sub['Market'].str.lower().str.contains(ml, regex=False)]
    if district:
        dl = district.strip().lower()
        sub = sub[sub['District'].str.lower().str.contains(dl, regex=False)]
    if date_from is not None:
        sub = sub[sub['Arrival_Date'] >= date_from]
    if date_to is not None:
        sub = sub[sub['Arrival_Date'] <= date_to]

    total = int(len(sub))
    if total == 0:
        return 0, []

    page = sub.sort_values('Arrival_Date', ascending=False).iloc[offset : offset + limit]
    items: list[MarketPriceOut] = []
    from datetime import datetime, timezone

    now_ts = datetime.now(timezone.utc)
    src_name = store['source_name']
    imp_file = store['path'].name
    for row_idx, c_slug, var, mkt, code, dist, st, arr_dt, min_v, max_v, mod_v in zip(
        page.index.tolist(),
        page['commodity_slug'].tolist(),
        page['Variety'].tolist(),
        page['Market'].tolist(),
        page['apmc_code'].tolist(),
        page['District'].tolist(),
        page['State'].tolist(),
        page['Arrival_Date'].tolist(),
        page['Min_Price'].tolist(),
        page['Max_Price'].tolist(),
        page['Modal_Price'].tolist(),
    ):
        spec = TARGET_COMMODITY_SPECS[str(c_slug)]
        items.append(
            MarketPriceOut(
                id=100_000 + int(row_idx),
                commodity=spec.name,
                commodity_slug=spec.slug,
                variety=str(var),
                mandi=str(mkt),
                apmc_code=str(code),
                district=str(dist),
                state=str(st),
                observation_date=arr_dt,
                min_price=round(float(min_v), 2) if pd.notna(min_v) else None,
                max_price=round(float(max_v), 2) if pd.notna(max_v) else None,
                modal_price=round(float(mod_v), 2),
                arrival_tonnes=None,
                source=src_name,
                source_type='historical_parquet',
                data_classification='genuine',
                import_filename=imp_file,
                is_historical=True,
                fetch_timestamp=now_ts,
            )
        )
    return total, items


def _pct_change(current: float, previous: float | None) -> tuple[float | None, float | None]:
    if previous is None or previous == 0:
        return None, None
    diff = round(current - previous, 2)
    pct = round((diff / previous) * 100.0, 2)
    return diff, pct


def compute_parquet_price_intelligence(
    commodity_slug: str,
    window_days: int = 30,
    apmc_code: str | None = None,
    state: str | None = None,
) -> PriceIntelligenceOut | None:
    slug = resolve_target_commodity_slug(commodity_slug)
    if not slug:
        return None
    spec = TARGET_COMMODITY_SPECS[slug]
    store = get_parquet_store()

    selected_mandi: dict[str, Any] | None = None
    if apmc_code and apmc_code.strip().upper() != 'ALL':
        selected_mandi = resolve_apmc_code(apmc_code)
        if not selected_mandi:
            return None

    if not _state_allows_maharashtra(state):
        return PriceIntelligenceOut(
            commodity_slug=spec.slug,
            commodity_name=spec.name,
            variety=spec.default_variety,
            mandi_code=selected_mandi['apmc_code'] if selected_mandi else None,
            mandi_name=selected_mandi['name'] if selected_mandi else 'All Maharashtra Mandis',
            state=state or 'ALL',
            window_days=window_days,
            total_available_days=0,
            observations=[],
            metrics=VolatilityMetricsOut(
                latest_date=None,
                latest_modal_price=None,
                latest_min_price=None,
                latest_max_price=None,
                period_min_price=None,
                period_max_price=None,
                period_avg_modal_price=None,
                change_1d_abs=None,
                change_1d_pct=None,
                change_7d_abs=None,
                change_7d_pct=None,
                change_30d_abs=None,
                change_30d_pct=None,
                daily_return_std_pct=None,
                annualized_volatility_pct=None,
                coefficient_of_variation_pct=None,
                avg_intraday_spread_pct=None,
            ),
            mandi_comparisons=[],
            district_benchmarks=[],
            monthly_price_seasonality=[],
            data_classification='genuine',
            synthetic_records_excluded=0,
            is_historical=True,
        )

    cache_key = (slug, window_days, selected_mandi['apmc_code'] if selected_mandi else 'ALL')
    cached_intel = store['intel_cache'].get(cache_key)
    if cached_intel is not None:
        return cached_intel

    all_com = store['by_commodity'][slug]
    sub = all_com[all_com['apmc_code'] == selected_mandi['apmc_code']] if selected_mandi else all_com

    if sub.empty:
        return PriceIntelligenceOut(
            commodity_slug=spec.slug,
            commodity_name=spec.name,
            variety=spec.default_variety,
            mandi_code=selected_mandi['apmc_code'] if selected_mandi else None,
            mandi_name=selected_mandi['name'] if selected_mandi else 'All Maharashtra Mandis',
            state='Maharashtra',
            window_days=window_days,
            total_available_days=0,
            observations=[],
            metrics=VolatilityMetricsOut(
                latest_date=None,
                latest_modal_price=None,
                latest_min_price=None,
                latest_max_price=None,
                period_min_price=None,
                period_max_price=None,
                period_avg_modal_price=None,
                change_1d_abs=None,
                change_1d_pct=None,
                change_7d_abs=None,
                change_7d_pct=None,
                change_30d_abs=None,
                change_30d_pct=None,
                daily_return_std_pct=None,
                annualized_volatility_pct=None,
                coefficient_of_variation_pct=None,
                avg_intraday_spread_pct=None,
            ),
            mandi_comparisons=[],
            district_benchmarks=[],
            monthly_price_seasonality=[],
            data_classification='genuine',
            synthetic_records_excluded=0,
            is_historical=True,
        )

    daily = (
        sub.groupby('Arrival_Date', sort=True)
        .agg(
            modal_price=('Modal_Price', 'mean'),
            min_price=('Min_Price', 'min'),
            max_price=('Max_Price', 'max'),
        )
        .reset_index()
    )

    source_name = store['source_name']
    full_series: list[PriceTrendPointOut] = [
        PriceTrendPointOut(
            observation_date=arr_dt,
            min_price=round(float(min_v), 2) if pd.notna(min_v) else None,
            max_price=round(float(max_v), 2) if pd.notna(max_v) else None,
            modal_price=round(float(mod_v), 2),
            arrival_tonnes=None,
            source=source_name,
            is_historical=True,
        )
        for arr_dt, min_v, max_v, mod_v in zip(
            daily['Arrival_Date'].tolist(),
            daily['min_price'].tolist(),
            daily['max_price'].tolist(),
            daily['modal_price'].tolist(),
        )
    ]

    latest_pt = full_series[-1]
    latest_date = latest_pt.observation_date
    cutoff_date = latest_date - timedelta(days=window_days - 1)
    window_series = [pt for pt in full_series if pt.observation_date >= cutoff_date]
    if not window_series:
        window_series = full_series[-min(len(full_series), window_days):]

    prev_1d = full_series[-2].modal_price if len(full_series) >= 2 else None
    target_7d = latest_date - timedelta(days=7)
    cand_7d = [pt for pt in full_series if pt.observation_date <= target_7d]
    prev_7d = cand_7d[-1].modal_price if cand_7d else None
    target_30d = latest_date - timedelta(days=30)
    cand_30d = [pt for pt in full_series if pt.observation_date <= target_30d]
    prev_30d = cand_30d[-1].modal_price if cand_30d else None

    c1_abs, c1_pct = _pct_change(latest_pt.modal_price, prev_1d)
    c7_abs, c7_pct = _pct_change(latest_pt.modal_price, prev_7d)
    c30_abs, c30_pct = _pct_change(latest_pt.modal_price, prev_30d)

    w_modals = [pt.modal_price for pt in window_series]
    w_mins = [pt.min_price for pt in window_series if pt.min_price is not None]
    w_maxs = [pt.max_price for pt in window_series if pt.max_price is not None]
    daily_returns = [
        ((window_series[i].modal_price - window_series[i - 1].modal_price) / window_series[i - 1].modal_price) * 100.0
        for i in range(1, len(window_series))
        if window_series[i - 1].modal_price > 0
    ]
    daily_ret_std = round(stdev(daily_returns), 3) if len(daily_returns) >= 2 else None
    annualized_vol = round(daily_ret_std * math.sqrt(252), 2) if daily_ret_std is not None else None
    avg_modal = round(mean(w_modals), 2)
    cov_pct = round((stdev(w_modals) / avg_modal) * 100, 2) if len(w_modals) >= 2 and avg_modal > 0 else None
    spreads = [
        ((pt.max_price - pt.min_price) / pt.modal_price) * 100.0
        for pt in window_series
        if pt.min_price is not None and pt.max_price is not None and pt.modal_price > 0
    ]
    avg_spread_pct = round(mean(spreads), 2) if spreads else None

    metrics = VolatilityMetricsOut(
        latest_date=latest_pt.observation_date,
        latest_modal_price=latest_pt.modal_price,
        latest_min_price=latest_pt.min_price,
        latest_max_price=latest_pt.max_price,
        period_min_price=round(min(w_mins), 2) if w_mins else round(min(w_modals), 2),
        period_max_price=round(max(w_maxs), 2) if w_maxs else round(max(w_modals), 2),
        period_avg_modal_price=avg_modal,
        change_1d_abs=c1_abs,
        change_1d_pct=c1_pct,
        change_7d_abs=c7_abs,
        change_7d_pct=c7_pct,
        change_30d_abs=c30_abs,
        change_30d_pct=c30_pct,
        daily_return_std_pct=daily_ret_std,
        annualized_volatility_pct=annualized_vol,
        coefficient_of_variation_pct=cov_pct,
        avg_intraday_spread_pct=avg_spread_pct,
    )

    # Cross-mandi comparisons anchored cleanly to recent active markets (within 90d of dataset latest_date)
    global_cutoff = all_com['Arrival_Date'].max() - timedelta(days=90)
    recent_all = all_com[all_com['Arrival_Date'] >= global_cutoff]
    if recent_all.empty:
        recent_all = all_com

    m_stats: list[MandiWindowComparisonOut] = []
    tot_counts = all_com.groupby('apmc_code', sort=False, observed=True).size().to_dict()
    for code, grp in recent_all.groupby('apmc_code', sort=False, observed=True):
        dates_list = grp['Arrival_Date'].tolist()
        modals_list = grp['Modal_Price'].tolist()
        m_latest_date = dates_list[-1]
        m_cutoff = m_latest_date - timedelta(days=window_days - 1)
        m_modals = [m for dt_v, m in zip(dates_list, modals_list) if dt_v >= m_cutoff]
        m_rets = [
            ((m_modals[i] - m_modals[i - 1]) / m_modals[i - 1]) * 100.0
            for i in range(1, len(m_modals))
            if m_modals[i - 1] > 0
        ]
        m_vol = round(stdev(m_rets), 3) if len(m_rets) >= 2 else None
        m_win_pct = (
            round(((m_modals[-1] - m_modals[0]) / m_modals[0]) * 100.0, 2)
            if len(m_modals) > 1 and m_modals[0] > 0
            else None
        )
        last_min = grp['Min_Price'].iloc[-1]
        last_max = grp['Max_Price'].iloc[-1]
        meta = store['apmc_meta'][str(code)]
        m_stats.append(
            MandiWindowComparisonOut(
                apmc_code=meta['apmc_code'],
                mandi_name=meta['name'],
                district=meta['district'],
                state=meta['state'],
                observations_in_window=int(len(m_modals)),
                total_observations=int(tot_counts.get(str(code), len(dates_list))),
                latest_date=m_latest_date,
                latest_modal_price=round(float(modals_list[-1]), 2),
                min_price=round(float(last_min), 2) if pd.notna(last_min) else None,
                max_price=round(float(last_max), 2) if pd.notna(last_max) else None,
                window_avg_modal_price=round(float(mean(m_modals)), 2),
                window_change_pct=m_win_pct,
                daily_return_std_pct=m_vol,
                latest_arrival_tonnes=None,
                is_historical=True,
            )
        )
    m_stats.sort(key=lambda x: (x.latest_date, x.latest_modal_price), reverse=True)

    # District-level genuine benchmarks (top 12 active districts by observations in recent window)
    dist_grp = recent_all.groupby('District', sort=False, observed=True).agg(
        observations_count=('Modal_Price', 'size'),
        markets_count=('apmc_code', 'nunique'),
        avg_modal_price=('Modal_Price', 'mean'),
        latest_date=('Arrival_Date', 'max'),
    )
    dist_benchmarks: list[DistrictBenchmarkOut] = []
    for dname, dr in dist_grp.iterrows():
        avg_p = round(float(dr['avg_modal_price']), 2)
        msp_gap = round(((avg_p - spec.msp) / spec.msp) * 100.0, 2) if spec.msp else None
        dist_benchmarks.append(
            DistrictBenchmarkOut(
                district=str(dname),
                is_vidarbha_5=str(dname) in VIDARBHA_TARGET_DISTRICTS,
                observations_count=int(dr['observations_count']),
                markets_count=int(dr['markets_count']),
                avg_modal_price=avg_p,
                latest_date=dr['latest_date'],
                msp_gap_pct=msp_gap,
            )
        )
    dist_benchmarks.sort(key=lambda d: (not d.is_vidarbha_5, -d.observations_count))

    # Real historical seasonal modal price index across retained years (Price-Only, NO fake arrivals)
    month_names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    mon_arr = np.fromiter((d.month for d in sub['Arrival_Date']), dtype=np.int8, count=len(sub))
    overall_avg = float(sub['Modal_Price'].mean()) if not sub.empty else 0.0
    m_grp = sub.assign(_m=mon_arr).groupby('_m', sort=True).agg(
        avg_modal=('Modal_Price', 'mean'),
        obs=('Modal_Price', 'size'),
    )
    seasonal_rows: list[MonthlySeasonalPriceOut] = []
    for m_idx in range(1, 13):
        if m_idx in m_grp.index and overall_avg > 0:
            avg_m = float(m_grp.loc[m_idx, 'avg_modal'])
            seasonal_rows.append(
                MonthlySeasonalPriceOut(
                    month=month_names[m_idx - 1],
                    month_number=m_idx,
                    price_index=round((avg_m / overall_avg) * 100.0, 1),
                    avg_modal_price=round(avg_m, 2),
                    observations_count=int(m_grp.loc[m_idx, 'obs']),
                )
            )

    result = PriceIntelligenceOut(
        commodity_slug=spec.slug,
        commodity_name=spec.name,
        variety=spec.default_variety,
        mandi_code=selected_mandi['apmc_code'] if selected_mandi else None,
        mandi_name=selected_mandi['name'] if selected_mandi else 'All Maharashtra Mandis',
        state='Maharashtra',
        window_days=window_days,
        total_available_days=len(full_series),
        observations=window_series,
        metrics=metrics,
        mandi_comparisons=m_stats,
        district_benchmarks=dist_benchmarks[:14],
        monthly_price_seasonality=seasonal_rows,
        data_classification='genuine',
        synthetic_records_excluded=0,
        is_historical=True,
    )
    with _RESULT_CACHE_LOCK:
        if len(store['intel_cache']) >= _INTEL_CACHE_MAX:
            store['intel_cache'].pop(next(iter(store['intel_cache'])))
        store['intel_cache'][cache_key] = result
    return result


def get_parquet_quality_contributions() -> dict[str, Any]:
    """Provide summary statistics from the processed genuine Parquet dataset for DataQualityReport."""
    store = get_parquet_store()

    com_rows: list[CommodityCoverageOut] = []
    for slug, spec in TARGET_COMMODITY_SPECS.items():
        sub = store['by_commodity'][slug]
        com_rows.append(
            CommodityCoverageOut(
                commodity_slug=slug,
                commodity_name=spec.name,
                genuine_records=int(len(sub)),
                synthetic_demo_records=0,
                earliest_date=sub['Arrival_Date'].min() if not sub.empty else None,
                latest_date=sub['Arrival_Date'].max() if not sub.empty else None,
                missing_arrival_pct=100.0,
            )
        )

    return {
        'total_records': store['total_records'],
        'earliest_date': store['min_date'],
        'latest_date': store['max_date'],
        'missing_min_price': store['missing_min_price'],
        'missing_max_price': store['missing_max_price'],
        'commodity_coverage': com_rows,
        'mandi_coverage': store['quality_mkt_rows'],
        'vidarbha_coverage': store['quality_vid_rows'],
        'source_name': store['source_name'],
    }

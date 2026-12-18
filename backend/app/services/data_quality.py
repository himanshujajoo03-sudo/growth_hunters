from datetime import datetime, timezone
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from app.config import settings
from app.models import Commodity, IngestionLog, Mandi, MarketArrival, MarketPrice
from app.schemas import (
    CommodityCoverageOut,
    DataQualityReportOut,
    IngestionLogOut,
    MandiCoverageOut,
    TargetDistrictCoverageOut,
)
from app.services.ceda_client import CEDA_ATTRIBUTION
from app.services.genuine_parquet import get_parquet_quality_contributions

TARGET_VIDARBHA_DISTRICTS = ['Akola', 'Amravati', 'Nagpur', 'Washim', 'Yavatmal']
TARGET_COMMODITIES = ['Soybean', 'Wheat', 'Cotton', 'Maize', 'Tur', 'Gram']


def generate_data_quality_report(db: Session) -> DataQualityReportOut:
    total_prices = db.scalar(select(func.count(MarketPrice.id))) or 0
    genuine_count = (
        db.scalar(
            select(func.count(MarketPrice.id)).where(MarketPrice.data_classification == 'genuine')
        )
        or 0
    )
    synthetic_count = (
        db.scalar(
            select(func.count(MarketPrice.id)).where(
                MarketPrice.data_classification == 'synthetic_demo'
            )
        )
        or 0
    )

    total_arrivals = db.scalar(select(func.count(MarketArrival.id))) or 0
    missing_arrivals = (
        db.scalar(
            select(func.count(MarketArrival.id)).where(MarketArrival.arrival_tonnes.is_(None))
        )
        or 0
    )
    missing_min = (
        db.scalar(select(func.count(MarketPrice.id)).where(MarketPrice.min_price.is_(None))) or 0
    )
    missing_max = (
        db.scalar(select(func.count(MarketPrice.id)).where(MarketPrice.max_price.is_(None))) or 0
    )

    missing_arr_pct = (
        round((missing_arrivals / total_arrivals) * 100, 2) if total_arrivals > 0 else None
    )
    missing_min_pct = round((missing_min / total_prices) * 100, 2) if total_prices > 0 else None
    missing_max_pct = round((missing_max / total_prices) * 100, 2) if total_prices > 0 else None

    earliest_all = db.scalar(select(func.min(MarketPrice.observation_date)))
    latest_all = db.scalar(select(func.max(MarketPrice.observation_date)))
    genuine_earliest = db.scalar(
        select(func.min(MarketPrice.observation_date)).where(
            MarketPrice.data_classification == 'genuine'
        )
    )
    genuine_latest = db.scalar(
        select(func.max(MarketPrice.observation_date)).where(
            MarketPrice.data_classification == 'genuine'
        )
    )

    # Source provenance breakdown
    source_rows = db.execute(
        select(MarketPrice.source, MarketPrice.data_classification, func.count(MarketPrice.id))
        .group_by(MarketPrice.source, MarketPrice.data_classification)
    ).all()
    sources = {f'{src} ({cls})': cnt for src, cls, cnt in source_rows}

    # Commodity coverage
    comm_cov: list[CommodityCoverageOut] = []
    for c in db.scalars(select(Commodity).order_by(Commodity.name)).all():
        gen_c = (
            db.scalar(
                select(func.count(MarketPrice.id)).where(
                    MarketPrice.commodity_id == c.id,
                    MarketPrice.data_classification == 'genuine',
                )
            )
            or 0
        )
        syn_c = (
            db.scalar(
                select(func.count(MarketPrice.id)).where(
                    MarketPrice.commodity_id == c.id,
                    MarketPrice.data_classification == 'synthetic_demo',
                )
            )
            or 0
        )
        c_min_d = db.scalar(
            select(func.min(MarketPrice.observation_date)).where(MarketPrice.commodity_id == c.id)
        )
        c_max_d = db.scalar(
            select(func.max(MarketPrice.observation_date)).where(MarketPrice.commodity_id == c.id)
        )
        c_arr_tot = (
            db.scalar(
                select(func.count(MarketArrival.id)).where(MarketArrival.commodity_id == c.id)
            )
            or 0
        )
        c_arr_miss = (
            db.scalar(
                select(func.count(MarketArrival.id)).where(
                    MarketArrival.commodity_id == c.id,
                    MarketArrival.arrival_tonnes.is_(None),
                )
            )
            or 0
        )
        comm_cov.append(
            CommodityCoverageOut(
                commodity_slug=c.slug,
                commodity_name=c.name,
                genuine_records=gen_c,
                synthetic_demo_records=syn_c,
                earliest_date=c_min_d,
                latest_date=c_max_d,
                missing_arrival_pct=round((c_arr_miss / c_arr_tot) * 100, 2)
                if c_arr_tot > 0
                else None,
            )
        )

    # Mandi coverage
    mandi_cov: list[MandiCoverageOut] = []
    for m in db.scalars(select(Mandi).order_by(Mandi.state, Mandi.name)).all():
        gen_m = (
            db.scalar(
                select(func.count(MarketPrice.id)).where(
                    MarketPrice.mandi_id == m.id,
                    MarketPrice.data_classification == 'genuine',
                )
            )
            or 0
        )
        syn_m = (
            db.scalar(
                select(func.count(MarketPrice.id)).where(
                    MarketPrice.mandi_id == m.id,
                    MarketPrice.data_classification == 'synthetic_demo',
                )
            )
            or 0
        )
        m_min_d = db.scalar(
            select(func.min(MarketPrice.observation_date)).where(MarketPrice.mandi_id == m.id)
        )
        m_max_d = db.scalar(
            select(func.max(MarketPrice.observation_date)).where(MarketPrice.mandi_id == m.id)
        )
        mandi_cov.append(
            MandiCoverageOut(
                apmc_code=m.apmc_code,
                mandi_name=m.name,
                district=m.district,
                state=m.state,
                genuine_records=gen_m,
                synthetic_demo_records=syn_m,
                earliest_date=m_min_d,
                latest_date=m_max_d,
            )
        )

    # Target Vidarbha (Maharashtra) coverage matrix
    vidarbha_cov: list[TargetDistrictCoverageOut] = []
    for comm_name in TARGET_COMMODITIES:
        comm_row = db.scalar(select(Commodity).where(Commodity.name.ilike(comm_name)))
        for dist_name in TARGET_VIDARBHA_DISTRICTS:
            if not comm_row:
                gen_v = 0
                syn_v = 0
            else:
                gen_v = (
                    db.scalar(
                        select(func.count(MarketPrice.id)).where(
                            MarketPrice.commodity_id == comm_row.id,
                            MarketPrice.state.ilike('Maharashtra'),
                            MarketPrice.district.ilike(dist_name),
                            MarketPrice.data_classification == 'genuine',
                        )
                    )
                    or 0
                )
                syn_v = (
                    db.scalar(
                        select(func.count(MarketPrice.id)).where(
                            MarketPrice.commodity_id == comm_row.id,
                            MarketPrice.state.ilike('Maharashtra'),
                            MarketPrice.district.ilike(dist_name),
                            MarketPrice.data_classification == 'synthetic_demo',
                        )
                    )
                    or 0
                )
            vidarbha_cov.append(
                TargetDistrictCoverageOut(
                    commodity=comm_name,
                    district=dist_name,
                    state='Maharashtra',
                    genuine_records=gen_v,
                    synthetic_demo_records=syn_v,
                )
            )

    logs = db.scalars(select(IngestionLog).order_by(IngestionLog.created_at.desc()).limit(20)).all()
    total_dups = db.scalar(select(func.coalesce(func.sum(IngestionLog.records_skipped_duplicate), 0))) or 0
    total_invalid = db.scalar(select(func.coalesce(func.sum(IngestionLog.records_failed), 0))) or 0

    notes = [
        CEDA_ATTRIBUTION,
        'SYNTHETIC DEMO DATA: historical_agmarknet_csv_fallback is strictly isolated for UI demonstration and excluded from forecasting.',
    ]

    if settings.use_genuine_parquet:
        pq_info = get_parquet_quality_contributions()
        pq_rows = pq_info['total_records']
        total_prices += pq_rows
        genuine_count += pq_rows
        missing_min += pq_info['missing_min_price']
        missing_max += pq_info['missing_max_price']
        total_arrivals += pq_rows
        missing_arrivals += pq_rows
        missing_arr_pct = round((missing_arrivals / total_arrivals) * 100, 2) if total_arrivals > 0 else None
        missing_min_pct = round((missing_min / total_prices) * 100, 2) if total_prices > 0 else None
        missing_max_pct = round((missing_max / total_prices) * 100, 2) if total_prices > 0 else None
        sources[f"{pq_info['source_name']} (genuine)"] = pq_rows
        if earliest_all is None or pq_info['earliest_date'] < earliest_all:
            earliest_all = pq_info['earliest_date']
        if latest_all is None or pq_info['latest_date'] > latest_all:
            latest_all = pq_info['latest_date']
        if genuine_earliest is None or pq_info['earliest_date'] < genuine_earliest:
            genuine_earliest = pq_info['earliest_date']
        if genuine_latest is None or pq_info['latest_date'] > genuine_latest:
            genuine_latest = pq_info['latest_date']

        # Merge genuine Parquet commodity/mandi/Vidarbha coverage cleanly
        comm_by_slug = {c.commodity_slug: c for c in comm_cov}
        for pc in pq_info['commodity_coverage']:
            if pc.commodity_slug in comm_by_slug:
                existing = comm_by_slug[pc.commodity_slug]
                existing.genuine_records += pc.genuine_records
                existing.earliest_date = min(d for d in (existing.earliest_date, pc.earliest_date) if d is not None)
                existing.latest_date = max(d for d in (existing.latest_date, pc.latest_date) if d is not None)
                existing.missing_arrival_pct = pc.missing_arrival_pct
            else:
                comm_cov.append(pc)
        mandi_cov = pq_info['mandi_coverage'] + mandi_cov
        vid_map = {(v.commodity, v.district): v for v in vidarbha_cov}
        for pv in pq_info['vidarbha_coverage']:
            k = (pv.commodity, pv.district)
            if k in vid_map:
                vid_map[k].genuine_records += pv.genuine_records
            else:
                vidarbha_cov.append(pv)
        notes.insert(
            0,
            f"GENUINE PARQUET DATASET: {pq_info['source_name']} provides {pq_rows:,} cleaned Maharashtra AGMARKNET observations (2015–2025) across 6 target crops with zero fabricated arrival volumes (100% arrival NULL).",
        )

    return DataQualityReportOut(
        generated_at=datetime.now(timezone.utc),
        total_price_records=total_prices,
        genuine_records_count=genuine_count,
        synthetic_demo_records_count=synthetic_count,
        total_arrival_records=total_arrivals,
        missing_arrival_count=missing_arrivals,
        missing_arrival_pct=missing_arr_pct,
        missing_min_price_pct=missing_min_pct,
        missing_max_price_pct=missing_max_pct,
        earliest_observation_date=earliest_all,
        latest_observation_date=latest_all,
        genuine_earliest_date=genuine_earliest,
        genuine_latest_date=genuine_latest,
        total_duplicates_skipped=total_dups,
        total_invalid_records=total_invalid,
        sources=sources,
        attribution_notes=notes,
        commodity_coverage=comm_cov,
        mandi_coverage=mandi_cov,
        target_vidarbha_coverage=vidarbha_cov,
        recent_imports=[IngestionLogOut.model_validate(l) for l in logs],
    )

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.config import settings
from app.database import get_db
from app.models import Commodity, MarketArrival, MarketPrice
from app.schemas import CommodityCreate, CommodityOut, DataClassificationFilter
from app.services.genuine_parquet import (
    TARGET_COMMODITY_SPECS,
    get_parquet_commodity_comparisons,
    resolve_target_commodity_slug,
)

router = APIRouter(prefix='/api/v1/commodities', tags=['Commodities'])


def _build_commodity_out(
    db: Session,
    c: Commodity,
    data_classification: DataClassificationFilter = 'genuine',
) -> CommodityOut:
    price_stmt = select(MarketPrice).where(MarketPrice.commodity_id == c.id)
    if data_classification != 'all':
        price_stmt = price_stmt.where(MarketPrice.data_classification == data_classification)

    latest_prices = db.scalars(
        price_stmt.order_by(MarketPrice.observation_date.desc()).limit(20)
    ).all()

    latest_date = latest_prices[0].observation_date if latest_prices else None
    latest_modal = None
    is_historical = True
    latest_arrival = None

    if latest_date:
        day_rows = [p for p in latest_prices if p.observation_date == latest_date]
        latest_modal = round(sum(p.modal_price for p in day_rows) / len(day_rows), 2)
        is_historical = any(p.is_historical for p in day_rows)

        arr_stmt = select(MarketArrival.arrival_tonnes).where(
            MarketArrival.commodity_id == c.id,
            MarketArrival.observation_date == latest_date,
            MarketArrival.arrival_tonnes.is_not(None),
        )
        if data_classification != 'all':
            arr_stmt = arr_stmt.where(MarketArrival.data_classification == data_classification)
        arrivals = db.scalars(arr_stmt).all()
        if arrivals:
            latest_arrival = round(sum(a for a in arrivals if a is not None), 2)

    msp_gap_pct = (
        round(((latest_modal - c.msp) / c.msp) * 100, 2)
        if (latest_modal is not None and c.msp)
        else None
    )

    return CommodityOut(
        id=c.id,
        slug=c.slug,
        name=c.name,
        default_variety=c.default_variety,
        season=c.season,
        unit=c.unit,
        msp=c.msp,
        msp_label=c.msp_label,
        storage_shelf_life_days=c.storage_shelf_life_days,
        storage_cost_per_qtl_month=c.storage_cost_per_qtl_month,
        moisture_standard_pct=c.moisture_standard_pct,
        latest_modal_price=latest_modal,
        latest_observation_date=latest_date,
        latest_arrival_tonnes=latest_arrival,
        msp_gap_pct=msp_gap_pct,
        data_is_historical=is_historical,
    )


@router.get('', response_model=list[CommodityOut], summary='List all commodities with latest benchmark summary')
def list_commodities(
    data_classification: DataClassificationFilter = Query(default='genuine'),
    db: Session = Depends(get_db),
):
    if settings.use_genuine_parquet and data_classification == 'genuine':
        comps = {c.commodity_slug: c for c in get_parquet_commodity_comparisons()}
        out: list[CommodityOut] = []
        for idx, (slug, spec) in enumerate(TARGET_COMMODITY_SPECS.items(), 1):
            c_item = comps.get(slug)
            out.append(
                CommodityOut(
                    id=idx,
                    slug=spec.slug,
                    name=spec.name,
                    default_variety=spec.default_variety,
                    season=spec.season,
                    unit=spec.unit,
                    msp=spec.msp,
                    msp_label=spec.msp_label,
                    storage_shelf_life_days=spec.storage_shelf_life_days,
                    storage_cost_per_qtl_month=spec.storage_cost_per_qtl_month,
                    moisture_standard_pct=spec.moisture_standard_pct,
                    latest_modal_price=c_item.latest_modal_price if c_item else None,
                    latest_observation_date=c_item.latest_date if c_item else None,
                    latest_arrival_tonnes=None,
                    msp_gap_pct=c_item.msp_spread_pct if c_item else None,
                    data_is_historical=True,
                )
            )
        out.sort(key=lambda x: x.name)
        return out
    rows = db.scalars(select(Commodity).order_by(Commodity.name)).all()
    return [_build_commodity_out(db, row, data_classification=data_classification) for row in rows]


@router.get('/{slug}', response_model=CommodityOut, summary='Get commodity profile by slug')
def get_commodity(
    slug: str,
    data_classification: DataClassificationFilter = Query(default='genuine'),
    db: Session = Depends(get_db),
):
    if settings.use_genuine_parquet and data_classification == 'genuine':
        resolved = resolve_target_commodity_slug(slug)
        if resolved and resolved in TARGET_COMMODITY_SPECS:
            spec = TARGET_COMMODITY_SPECS[resolved]
            comp = next(
                (c for c in get_parquet_commodity_comparisons() if c.commodity_slug == resolved),
                None,
            )
            return CommodityOut(
                id=list(TARGET_COMMODITY_SPECS.keys()).index(resolved) + 1,
                slug=spec.slug,
                name=spec.name,
                default_variety=spec.default_variety,
                season=spec.season,
                unit=spec.unit,
                msp=spec.msp,
                msp_label=spec.msp_label,
                storage_shelf_life_days=spec.storage_shelf_life_days,
                storage_cost_per_qtl_month=spec.storage_cost_per_qtl_month,
                moisture_standard_pct=spec.moisture_standard_pct,
                latest_modal_price=comp.latest_modal_price if comp else None,
                latest_observation_date=comp.latest_date if comp else None,
                latest_arrival_tonnes=None,
                msp_gap_pct=comp.msp_spread_pct if comp else None,
                data_is_historical=True,
            )
    row = db.scalar(select(Commodity).where(Commodity.slug == slug.lower()))
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Commodity '{slug}' was not found.",
        )
    return _build_commodity_out(db, row, data_classification=data_classification)


@router.post(
    '',
    response_model=CommodityOut,
    status_code=status.HTTP_201_CREATED,
    summary='Register a new agricultural commodity',
)
def create_commodity(payload: CommodityCreate, db: Session = Depends(get_db)):
    existing = db.scalar(
        select(Commodity).where(
            (Commodity.slug == payload.slug) | (Commodity.name.ilike(payload.name))
        )
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Commodity '{payload.name}' ({payload.slug}) already exists.",
        )
    row = Commodity(**payload.model_dump())
    db.add(row)
    db.commit()
    db.refresh(row)
    return _build_commodity_out(db, row)

from datetime import date
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session
from app.config import settings
from app.database import get_db
from app.models import Commodity, Mandi, MarketArrival, MarketPrice
from app.schemas import (
    DataClassificationFilter,
    MarketPriceCreate,
    MarketPriceOut,
    PaginatedMarketPricesOut,
)
from app.services.genuine_parquet import query_parquet_prices
from app.services.ingestion import upsert_single_observation

router = APIRouter(prefix='/api/v1/prices', tags=['Market Prices & Arrivals'])


@router.get(
    '',
    response_model=PaginatedMarketPricesOut,
    summary='Query historical market prices and arrivals with multi-dimensional filters',
)
def list_market_prices(
    commodity: str | None = Query(default=None, description='Commodity slug or name'),
    variety: str | None = Query(default=None, description='Variety filter (partial match)'),
    mandi: str | None = Query(default=None, description='Mandi name or APMC code'),
    district: str | None = Query(default=None, description='District name'),
    state: str | None = Query(default=None, description='State name (or ALL)'),
    date_from: date | None = Query(default=None, description='Start observation date (YYYY-MM-DD)'),
    date_to: date | None = Query(default=None, description='End observation date (YYYY-MM-DD)'),
    source: str | None = Query(default=None, description='Provenance source identifier'),
    data_classification: DataClassificationFilter = Query(
        default='genuine',
        description="Filter by 'genuine' (default), 'synthetic_demo', or 'all'",
    ),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
):
    if date_from and date_to and date_from > date_to:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail='date_from cannot be later than date_to.',
        )

    if settings.use_genuine_parquet and data_classification == 'genuine' and not source:
        total, items = query_parquet_prices(
            commodity=commodity,
            mandi=mandi,
            district=district,
            state=state,
            date_from=date_from,
            date_to=date_to,
            limit=limit,
            offset=offset,
        )
        return PaginatedMarketPricesOut(
            total=total,
            limit=limit,
            offset=offset,
            data_classification_filter=data_classification,
            is_historical_dataset=True,
            items=items,
        )

    stmt = (
        select(MarketPrice, Commodity, Mandi, MarketArrival)
        .join(Commodity, MarketPrice.commodity_id == Commodity.id)
        .join(Mandi, MarketPrice.mandi_id == Mandi.id)
        .outerjoin(
            MarketArrival,
            and_(
                MarketArrival.commodity_id == MarketPrice.commodity_id,
                MarketArrival.mandi_id == MarketPrice.mandi_id,
                MarketArrival.observation_date == MarketPrice.observation_date,
                MarketArrival.data_classification == MarketPrice.data_classification,
            ),
        )
    )

    if commodity:
        c_term = commodity.strip()
        stmt = stmt.where(
            (Commodity.slug == c_term.lower()) | (Commodity.name.ilike(c_term))
        )
    if variety:
        stmt = stmt.where(MarketPrice.variety.ilike(f'%{variety.strip()}%'))
    if mandi:
        m_term = mandi.strip()
        stmt = stmt.where(
            (Mandi.apmc_code.ilike(m_term)) | (Mandi.name.ilike(f'%{m_term}%'))
        )
    if district:
        stmt = stmt.where(MarketPrice.district.ilike(f'%{district.strip()}%'))
    if state and state.upper() != 'ALL':
        stmt = stmt.where(MarketPrice.state.ilike(state.strip()))
    if date_from:
        stmt = stmt.where(MarketPrice.observation_date >= date_from)
    if date_to:
        stmt = stmt.where(MarketPrice.observation_date <= date_to)
    if source:
        stmt = stmt.where(MarketPrice.source.ilike(f'%{source.strip()}%'))
    if data_classification != 'all':
        stmt = stmt.where(MarketPrice.data_classification == data_classification)

    count_stmt = select(func.count()).select_from(stmt.subquery())
    total = db.scalar(count_stmt) or 0

    rows = db.execute(
        stmt.order_by(MarketPrice.observation_date.desc(), MarketPrice.id.desc())
        .offset(offset)
        .limit(limit)
    ).all()

    items = [
        MarketPriceOut(
            id=price.id,
            commodity=comm.name,
            commodity_slug=comm.slug,
            variety=price.variety,
            mandi=m.name,
            apmc_code=m.apmc_code,
            district=price.district,
            state=price.state,
            observation_date=price.observation_date,
            min_price=price.min_price,
            max_price=price.max_price,
            modal_price=price.modal_price,
            arrival_tonnes=arrival.arrival_tonnes if arrival else None,
            source=price.source,
            source_type=price.source_type,
            data_classification='synthetic_demo' if price.data_classification == 'synthetic_demo' else 'genuine',
            import_filename=price.import_filename,
            is_historical=price.is_historical,
            fetch_timestamp=price.fetch_timestamp,
        )
        for price, comm, m, arrival in rows
    ]

    return PaginatedMarketPricesOut(
        total=total,
        limit=limit,
        offset=offset,
        data_classification_filter=data_classification,
        is_historical_dataset=any(item.is_historical for item in items) if items else True,
        items=items,
    )


@router.post(
    '',
    response_model=MarketPriceOut,
    status_code=status.HTTP_201_CREATED,
    summary='Validate and insert a single market price observation (duplicate-safe)',
)
def create_market_price(payload: MarketPriceCreate, db: Session = Depends(get_db)):
    inserted, price_row = upsert_single_observation(db, payload)
    if not inserted or price_row is None:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Duplicate observation rejected for {payload.commodity} ({payload.variety}) "
                f"at {payload.mandi} on {payload.observation_date.isoformat()}."
            ),
        )
    db.commit()
    db.refresh(price_row)

    comm = db.get(Commodity, price_row.commodity_id)
    m = db.get(Mandi, price_row.mandi_id)
    arrival = db.scalar(
        select(MarketArrival).where(
            MarketArrival.commodity_id == price_row.commodity_id,
            MarketArrival.mandi_id == price_row.mandi_id,
            MarketArrival.observation_date == price_row.observation_date,
        )
    )

    return MarketPriceOut(
        id=price_row.id,
        commodity=comm.name if comm else payload.commodity,
        commodity_slug=comm.slug if comm else payload.commodity.lower(),
        variety=price_row.variety,
        mandi=m.name if m else payload.mandi,
        apmc_code=m.apmc_code if m else '',
        district=price_row.district,
        state=price_row.state,
        observation_date=price_row.observation_date,
        min_price=price_row.min_price,
        max_price=price_row.max_price,
        modal_price=price_row.modal_price,
        arrival_tonnes=arrival.arrival_tonnes if arrival else None,
        source=price_row.source,
        source_type=price_row.source_type,
        data_classification='synthetic_demo' if price_row.data_classification == 'synthetic_demo' else 'genuine',
        import_filename=price_row.import_filename,
        is_historical=price_row.is_historical,
        fetch_timestamp=price_row.fetch_timestamp,
    )

from datetime import date, datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.config import settings
from app.database import get_db
from app.models import Commodity
from app.schemas import (
    CommodityComparisonItem,
    DataClassificationFilter,
    ForecastOut,
    MandiComparisonItem,
)
from app.services.analytics import compare_commodities, compare_mandis
from app.services.forecasting import generate_commodity_forecast
from app.services.genuine_parquet import (
    get_parquet_commodity_comparisons,
    get_parquet_mandi_comparisons,
    resolve_target_commodity_slug,
)

router = APIRouter(prefix='/api/v1', tags=['Comparisons & Forecasts'])


@router.get(
    '/comparisons/commodities',
    response_model=list[CommodityComparisonItem],
    summary='Compare commodities across modal prices, MSP spread, and reported arrivals',
)
def get_commodity_comparison(
    state: str | None = Query(default=None, description='State filter or ALL'),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    data_classification: DataClassificationFilter = Query(
        default='genuine',
        description="Defaults to 'genuine' market records; pass 'synthetic_demo' for UI demo preview",
    ),
    db: Session = Depends(get_db),
):
    if date_from and date_to and date_from > date_to:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail='date_from cannot be later than date_to.',
        )
    if settings.use_genuine_parquet and data_classification == 'genuine':
        return get_parquet_commodity_comparisons(
            state=state,
            date_from=date_from,
            date_to=date_to,
        )
    return compare_commodities(
        db,
        state=state,
        date_from=date_from,
        date_to=date_to,
        data_classification=data_classification,
    )


@router.get(
    '/comparisons/mandis',
    response_model=list[MandiComparisonItem],
    summary='Compare mandis for a selected commodity',
)
def get_mandi_comparison(
    commodity: str = Query(..., description='Commodity slug or name (e.g. wheat)'),
    state: str | None = Query(default=None, description='State filter or ALL'),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    data_classification: DataClassificationFilter = Query(
        default='genuine',
        description="Defaults to 'genuine' market records; pass 'synthetic_demo' for UI demo preview",
    ),
    db: Session = Depends(get_db),
):
    if date_from and date_to and date_from > date_to:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail='date_from cannot be later than date_to.',
        )
    if settings.use_genuine_parquet and data_classification == 'genuine':
        slug = resolve_target_commodity_slug(commodity)
        if not slug:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Commodity '{commodity}' was not found in processed target commodities.",
            )
        return get_parquet_mandi_comparisons(
            commodity_slug=slug,
            state=state,
            date_from=date_from,
            date_to=date_to,
        )
    exists = db.scalar(
        select(Commodity).where(
            (Commodity.slug == commodity.lower()) | (Commodity.name.ilike(commodity))
        )
    )
    if not exists:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Commodity '{commodity}' was not found.",
        )
    return compare_mandis(
        db,
        commodity_slug=commodity,
        state=state,
        date_from=date_from,
        date_to=date_to,
        data_classification=data_classification,
    )


@router.get(
    '/forecasts',
    response_model=list[ForecastOut],
    summary='Retrieve rolling-origin evaluated 7-day projections (without synthetic confidence percentages)',
)
def list_forecasts(
    commodity: str | None = Query(default=None, description='Commodity slug or name'),
    db: Session = Depends(get_db),
):
    stmt = select(Commodity).order_by(Commodity.name)
    if commodity:
        stmt = stmt.where(
            (Commodity.slug == commodity.lower()) | (Commodity.name.ilike(commodity))
        )
    comms = db.scalars(stmt).all()
    results: list[ForecastOut] = []
    now_ts = datetime.now(timezone.utc)
    idx = 1

    for c in comms:
        report = generate_commodity_forecast(db, commodity_slug=c.slug)
        if not report or not report.forecast_horizon:
            continue
        signal_label = (
            'XGBoost Rolling-Origin'
            if report.model_status == 'xgboost_ready'
            else 'Last-Observed Baseline'
        )
        for pt in report.forecast_horizon:
            results.append(
                ForecastOut(
                    id=idx,
                    commodity_slug=c.slug,
                    commodity_name=c.name,
                    mandi_name=report.mandi_name,
                    forecast_date=pt.forecast_date,
                    horizon_days=pt.horizon_day,
                    predicted_modal_price=pt.predicted_modal_price,
                    confidence_low=pt.lower_bound,
                    confidence_high=pt.upper_bound,
                    confidence_pct=None,  # Never fabricate arbitrary confidence percentages
                    signal=signal_label,
                    model_version=report.model_name,
                    source='rolling_origin_evaluation',
                    is_historical=report.is_historical,
                    generated_at=now_ts,
                )
            )
            idx += 1

    return results

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from app.config import settings
from app.database import get_db
from app.models import Commodity, MarketPrice
from app.schemas import (
    DataClassificationFilter,
    ForecastEvaluationOut,
    ForecastReportOut,
    PriceIntelligenceOut,
)
from app.services.forecasting import generate_commodity_forecast
from app.services.genuine_parquet import (
    TARGET_COMMODITY_SPECS,
    compute_parquet_price_intelligence,
    resolve_target_commodity_slug,
)
from app.services.price_intelligence import compute_price_intelligence
from app.services.soybean_forecaster import predict_soybean_series

router = APIRouter(prefix='/api/v1/intelligence', tags=['Price Intelligence & Forecasting'])


@router.get(
    '/prices',
    response_model=PriceIntelligenceOut,
    summary='Get 7D/30D/90D/1Y historical price trends, volatility metrics, and cross-mandi comparison',
)
def get_price_intelligence(
    commodity: str = Query(..., description='Commodity slug or name (e.g. soybean, wheat)'),
    window_days: int = Query(default=30, ge=3, le=365, description='Lookback window in days (7, 30, 90, or 365)'),
    mandi: str | None = Query(default=None, description='Optional APMC mandi code or market name'),
    state: str | None = Query(default=None, description='Optional state filter (or ALL)'),
    data_classification: DataClassificationFilter = Query(
        default='genuine',
        description="Defaults to 'genuine' market records; pass 'synthetic_demo' for UI demo preview",
    ),
    db: Session = Depends(get_db),
):
    if settings.use_genuine_parquet and data_classification == 'genuine':
        report = compute_parquet_price_intelligence(
            commodity_slug=commodity,
            window_days=window_days,
            apmc_code=mandi,
            state=state,
        )
        if report:
            return report

    report = compute_price_intelligence(
        db,
        commodity_slug=commodity,
        window_days=window_days,
        apmc_code=mandi,
        state=state,
        data_classification=data_classification,
    )
    if not report:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Commodity '{commodity}' or mandi '{mandi}' was not found.",
        )
    return report


@router.get(
    '/forecast',
    response_model=ForecastReportOut,
    summary='Run verified Soybean XGBoost inference or report honest unavailable state (GENUINE DATA ONLY)',
)
def get_price_forecast(
    commodity: str = Query(..., description='Commodity slug or name (e.g. soybean)'),
    mandi: str | None = Query(default=None, description='Optional APMC mandi code or market name'),
    state: str | None = Query(default=None, description='Optional state filter (or ALL)'),
    variety: str | None = Query(default=None, description='Optional Soybean variety filter (e.g. Yellow, Other)'),
    grade: str | None = Query(default=None, description='Optional Soybean grade filter (e.g. FAQ, Non-FAQ)'),
    db: Session = Depends(get_db),
):
    if settings.use_genuine_parquet:
        slug = resolve_target_commodity_slug(commodity)
        if not slug:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Commodity '{commodity}' was not found.",
            )
        spec = TARGET_COMMODITY_SPECS[slug]
        syn_count = (
            db.scalar(
                select(func.count(MarketPrice.id))
                .join(Commodity, MarketPrice.commodity_id == Commodity.id)
                .where(
                    Commodity.slug == slug,
                    MarketPrice.data_classification == 'synthetic_demo',
                )
            )
            or 0
        )

        if slug == 'soybean':
            if state and state.strip().upper() != 'ALL' and state.strip().lower() != 'maharashtra':
                return ForecastReportOut(
                    commodity_slug='soybean',
                    commodity_name='Soybean',
                    mandi_code=mandi,
                    mandi_name=f'{state} Aggregate',
                    forecast_horizon_label='Next available market observation within 1–7 calendar days',
                    model_status='unavailable',
                    model_name='Soybean Panel XGBoost (Maharashtra Tier-1/2 Only)',
                    observations_count=0,
                    sufficiency_threshold=15,
                    status_reason=f"Soybean XGBoost is trained strictly on Maharashtra Tier-1/Tier-2 mandis; no genuine model exists for '{state}'.",
                    data_classification='genuine',
                    synthetic_records_excluded=syn_count,
                    is_historical=True,
                    evaluation=ForecastEvaluationOut(
                        validation_method='None (out-of-region filter)',
                        folds_evaluated=0,
                        test_observations=0,
                        model_mae=None,
                        model_rmse=None,
                        baseline_mae=None,
                        baseline_rmse=None,
                        mae_improvement_pct=None,
                        beats_baseline=None,
                        uncertainty_estimated=False,
                        uncertainty_note='Forecast unavailable outside Maharashtra Tier-1/Tier-2 Soybean markets.',
                    ),
                    backtest=[],
                    forecast_horizon=[],
                )
            return predict_soybean_series(
                apmc_code=mandi,
                variety=variety,
                grade=grade,
                synthetic_excluded=syn_count,
            )

        # Honest unavailable state for Wheat, Cotton, Maize, Tur, Chana (no trained model yet)
        return ForecastReportOut(
            commodity_slug=spec.slug,
            commodity_name=spec.name,
            mandi_code=mandi,
            mandi_name=mandi or 'All Maharashtra Mandis',
            forecast_horizon_label='No trained forecasting model available for this commodity',
            model_status='unavailable',
            model_name='No Trained Model (Forecast Unavailable)',
            observations_count=0,
            sufficiency_threshold=0,
            status_reason=(
                f'Forecasting is currently unavailable for {spec.name}: only Maharashtra Soybean has a genuinely '
                f'trained and verified XGBoost model (models/soybean/xgboost_model.json). Historical analytics remain '
                f'available for {spec.name}; no synthetic or ad-hoc model is generated.'
            ),
            data_classification='genuine',
            synthetic_records_excluded=syn_count,
            is_historical=True,
            evaluation=ForecastEvaluationOut(
                validation_method='None (model not trained yet)',
                folds_evaluated=0,
                test_observations=0,
                model_mae=None,
                model_rmse=None,
                baseline_mae=None,
                baseline_rmse=None,
                mae_improvement_pct=None,
                beats_baseline=None,
                uncertainty_estimated=False,
                uncertainty_note=f'No forecasting model has been trained or validated for {spec.name} yet.',
            ),
            backtest=[],
            forecast_horizon=[],
        )

    report = generate_commodity_forecast(
        db,
        commodity_slug=commodity,
        apmc_code=mandi,
        state=state,
    )
    if not report:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Commodity '{commodity}' or mandi '{mandi}' was not found.",
        )
    return report

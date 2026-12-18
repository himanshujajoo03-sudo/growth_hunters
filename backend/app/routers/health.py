from fastapi import APIRouter, Depends
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session
from app.config import settings
from app.database import get_db
from app.models import IngestionLog, MarketArrival, MarketPrice
from app.services.ceda_client import CedaApiClient
from app.services.genuine_parquet import (
    PARQUET_SOURCE_NAME,
    GenuineDatasetUnavailableError,
    get_parquet_store,
)
from app.services.soybean_forecaster import (
    SoybeanModelUnavailableError,
    get_soybean_model_bundle,
)

router = APIRouter(prefix='/api/v1/health', tags=['System Health & Provenance'])


@router.get('', summary='Check backend health, database engine, CEDA status, and data provenance summary')
def get_health(db: Session = Depends(get_db)):
    db.execute(text('SELECT 1'))
    sql_total_prices = db.scalar(select(func.count(MarketPrice.id))) or 0
    sql_genuine_prices = (
        db.scalar(
            select(func.count(MarketPrice.id)).where(MarketPrice.data_classification == 'genuine')
        )
        or 0
    )
    synthetic_prices = (
        db.scalar(
            select(func.count(MarketPrice.id)).where(
                MarketPrice.data_classification == 'synthetic_demo'
            )
        )
        or 0
    )
    historical_prices = (
        db.scalar(select(func.count(MarketPrice.id)).where(MarketPrice.is_historical.is_(True)))
        or 0
    )
    missing_arrivals = (
        db.scalar(
            select(func.count(MarketArrival.id)).where(MarketArrival.arrival_tonnes.is_(None))
        )
        or 0
    )
    last_log = db.scalar(select(IngestionLog).order_by(IngestionLog.created_at.desc()).limit(1))
    ceda_status = CedaApiClient().check_status()

    parquet_available = False
    parquet_records = 0
    parquet_error: str | None = None
    soybean_model_available = False
    soybean_model_error: str | None = None

    if settings.use_genuine_parquet:
        try:
            store = get_parquet_store()
            parquet_available = True
            parquet_records = store['total_records']
            try:
                get_soybean_model_bundle()
                soybean_model_available = True
            except SoybeanModelUnavailableError as exc:
                soybean_model_error = str(exc)
        except GenuineDatasetUnavailableError as exc:
            parquet_error = str(exc)

    genuine_total = sql_genuine_prices + parquet_records
    status_label = 'ok' if (not settings.use_genuine_parquet or parquet_available) else 'degraded'

    return {
        'status': status_label,
        'service': settings.app_name,
        'version': settings.app_version,
        'database_backend': 'supabase_postgresql' if settings.is_postgres else 'sqlite_local_dev',
        'ceda_status': ceda_status.status,
        'ceda_token_configured': ceda_status.token_configured,
        'official_ogd_configured': bool(settings.data_gov_api_key.strip()),
        'official_ogd_resource_id': settings.data_gov_resource_id,
        'total_price_records': sql_total_prices + parquet_records,
        'genuine_price_records': genuine_total,
        'sql_genuine_price_records': sql_genuine_prices,
        'parquet_genuine_records': parquet_records,
        'genuine_dataset_available': parquet_available,
        'genuine_dataset_source': PARQUET_SOURCE_NAME if parquet_available else None,
        'genuine_dataset_error': parquet_error,
        'soybean_model_available': soybean_model_available,
        'soybean_model_error': soybean_model_error,
        'synthetic_demo_price_records': synthetic_prices,
        'historical_price_records': historical_prices + parquet_records,
        'missing_arrival_records_preserved_as_null': missing_arrivals + parquet_records,
        'latest_ingestion': (
            {
                'source_name': last_log.source_name,
                'source_type': last_log.source_type,
                'data_classification': last_log.data_classification,
                'import_filename': last_log.import_filename,
                'is_historical': last_log.is_historical,
                'status': last_log.status,
                'created_at': last_log.created_at.isoformat(),
            }
            if last_log
            else None
        ),
    }

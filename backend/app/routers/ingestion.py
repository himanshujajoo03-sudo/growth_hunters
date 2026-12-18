from datetime import date
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.database import get_db
from app.models import IngestionLog
from app.schemas import (
    CedaStatusOut,
    DataClassification,
    DataQualityReportOut,
    IngestionLogOut,
    IngestionResultOut,
)
from app.services.agmarknet_client import sync_from_official_ogd_or_fallback
from app.services.ceda_client import CedaApiClient, sync_ceda_market_data
from app.services.data_quality import generate_data_quality_report
from app.services.ingestion import ingest_csv_content

router = APIRouter(prefix='/api/v1/ingestion', tags=['Data Ingestion & Provenance'])


class CedaSyncRequest(BaseModel):
    commodities: list[str] = Field(
        default_factory=lambda: ['Soybean', 'Wheat', 'Cotton', 'Maize', 'Tur', 'Gram']
    )
    state: str = Field(default='Maharashtra')
    districts: list[str] = Field(
        default_factory=lambda: ['Akola', 'Amravati', 'Nagpur', 'Washim', 'Yavatmal']
    )
    from_date: date
    to_date: date


@router.post(
    '/csv',
    response_model=IngestionResultOut,
    summary='Import genuine AGMARKNET/CEDA CSV exports (or labeled synthetic demo CSV)',
)
async def upload_market_csv(
    file: UploadFile = File(..., description='CSV file with AGMARKNET or CEDA market headers'),
    source_name: str = Query(default='agmarknet_csv_export', min_length=2, max_length=120),
    data_classification: DataClassification = Query(
        default='genuine',
        description="Classify records as 'genuine' (for verified AGMARKNET/CEDA CSVs) or 'synthetic_demo'",
    ),
    is_historical: bool = Query(default=True),
    db: Session = Depends(get_db),
):
    if not file.filename or not file.filename.lower().endswith('.csv'):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail='Uploaded file must have a .csv extension.',
        )
    raw_bytes = await file.read()
    try:
        csv_text = raw_bytes.decode('utf-8')
    except UnicodeDecodeError:
        csv_text = raw_bytes.decode('latin-1')

    try:
        return ingest_csv_content(
            db,
            csv_text=csv_text,
            source_name=source_name,
            source_type='historical_csv',
            data_classification=data_classification,
            import_filename=file.filename,
            is_historical=is_historical,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc


@router.get(
    '/ceda/status',
    response_model=CedaStatusOut,
    summary='Inspect CEDA Agri Market Data API connection status (credentials_missing | connected | error)',
)
def get_ceda_status():
    return CedaApiClient().check_status()


@router.post(
    '/ceda/sync',
    response_model=IngestionResultOut,
    summary='Sync genuine records from CEDA API (never runs live ingestion when CEDA_API_TOKEN is missing)',
)
def trigger_ceda_sync(payload: CedaSyncRequest, db: Session = Depends(get_db)):
    if payload.from_date > payload.to_date:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail='from_date cannot exceed to_date.',
        )
    return sync_ceda_market_data(
        db,
        commodity_names=payload.commodities,
        state_name=payload.state,
        district_names=payload.districts,
        from_date=payload.from_date,
        to_date=payload.to_date,
    )


@router.post(
    '/sync-official',
    response_model=IngestionResultOut,
    summary='Attempt official data.gov.in AGMARKNET sync; optional synthetic CSV fallback',
)
def trigger_official_sync(
    commodity: str | None = Query(default=None),
    state: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    fallback_to_csv: bool = Query(
        default=False,
        description='If true and official OGD API is unconfigured, seed SYNTHETIC DEMO CSV explicitly',
    ),
    db: Session = Depends(get_db),
):
    return sync_from_official_ogd_or_fallback(
        db,
        commodity_filter=commodity,
        state_filter=state,
        limit=limit,
        fallback_to_csv=fallback_to_csv,
    )


@router.get(
    '/quality-report',
    response_model=DataQualityReportOut,
    summary='Generate machine-readable Data Quality Report (genuine vs synthetic counts, missing %, coverage)',
)
def get_data_quality_report(db: Session = Depends(get_db)):
    return generate_data_quality_report(db)


@router.get(
    '/logs',
    response_model=list[IngestionLogOut],
    summary='Inspect ingestion provenance audit logs',
)
def list_ingestion_logs(
    limit: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
):
    return db.scalars(
        select(IngestionLog).order_by(IngestionLog.created_at.desc()).limit(limit)
    ).all()

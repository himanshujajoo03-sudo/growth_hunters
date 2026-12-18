from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.config import settings
from app.database import get_db
from app.models import Mandi
from app.schemas import DataClassificationFilter, MandiCreate, MandiOut
from app.services.genuine_parquet import list_parquet_mandis, resolve_apmc_code

router = APIRouter(prefix='/api/v1/mandis', tags=['Mandis'])


@router.get('', response_model=list[MandiOut], summary='List APMC mandis with optional filters')
def list_mandis(
    state: str | None = Query(default=None, description='Filter by state name'),
    district: str | None = Query(default=None, description='Filter by district name'),
    procurement_desk_open: bool | None = Query(default=None, description='Filter by MSP desk status'),
    q: str | None = Query(default=None, description='Search by mandi name, district, or APMC code'),
    data_classification: DataClassificationFilter = Query(
        default='genuine',
        description="Defaults to genuine processed mandis; pass 'synthetic_demo' for demo SQL mandis",
    ),
    db: Session = Depends(get_db),
):
    if settings.use_genuine_parquet and data_classification == 'genuine':
        return list_parquet_mandis(
            state=state,
            district=district,
            procurement_desk_open=procurement_desk_open,
            q=q,
        )
    stmt = select(Mandi).order_by(Mandi.state, Mandi.name)
    if state and state.upper() != 'ALL':
        stmt = stmt.where(Mandi.state.ilike(state.strip()))
    if district:
        stmt = stmt.where(Mandi.district.ilike(f'%{district.strip()}%'))
    if procurement_desk_open is not None:
        stmt = stmt.where(Mandi.procurement_desk_open.is_(procurement_desk_open))
    if q and q.strip():
        term = f'%{q.strip()}%'
        stmt = stmt.where(
            (Mandi.name.ilike(term))
            | (Mandi.district.ilike(term))
            | (Mandi.apmc_code.ilike(term))
        )
    return db.scalars(stmt).all()


@router.get('/{apmc_code}', response_model=MandiOut, summary='Get mandi details by APMC code')
def get_mandi(
    apmc_code: str,
    data_classification: DataClassificationFilter = Query(default='genuine'),
    db: Session = Depends(get_db),
):
    if settings.use_genuine_parquet and data_classification == 'genuine':
        resolved = resolve_apmc_code(apmc_code)
        if resolved:
            return MandiOut(**resolved)
    mandi = db.scalar(select(Mandi).where(Mandi.apmc_code.ilike(apmc_code.strip())))
    if not mandi:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Mandi with APMC code '{apmc_code}' was not found.",
        )
    return mandi


@router.post(
    '',
    response_model=MandiOut,
    status_code=status.HTTP_201_CREATED,
    summary='Create a new APMC mandi record',
)
def create_mandi(payload: MandiCreate, db: Session = Depends(get_db)):
    existing = db.scalar(
        select(Mandi).where(Mandi.apmc_code.ilike(payload.apmc_code.strip()))
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Mandi with APMC code '{payload.apmc_code}' already exists.",
        )
    mandi = Mandi(**payload.model_dump())
    db.add(mandi)
    db.commit()
    db.refresh(mandi)
    return mandi

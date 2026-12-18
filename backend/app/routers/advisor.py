from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from app.database import get_db
from app.schemas import AdvisorRequest, AdvisorResponseOut
from app.services.advisor import run_grounded_market_advisor

router = APIRouter(prefix='/api/v1/advisor', tags=['AI Market Advisor'])


@router.post(
    '/recommend',
    response_model=AdvisorResponseOut,
    summary='Generate an evidence-grounded agricultural market recommendation via Gemini API (with deterministic grounded fallback)',
)
def recommend_market_action(payload: AdvisorRequest, db: Session = Depends(get_db)):
    return run_grounded_market_advisor(db, payload)

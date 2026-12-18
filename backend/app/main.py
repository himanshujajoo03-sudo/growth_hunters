from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError
from app.config import settings
from app.database import Base, engine, ensure_schema_upgrades
from app.routers import advisor, commodities, comparisons, health, ingestion, intelligence, mandis, prices
from app.services.genuine_parquet import GenuineDatasetUnavailableError
from app.services.soybean_forecaster import SoybeanModelUnavailableError


@asynccontextmanager
async def lifespan(_app: FastAPI):
    # Initialize schema tables & safe column upgrades; bulk seeding runs via `python -m app.seed`
    Base.metadata.create_all(bind=engine)
    ensure_schema_upgrades()
    yield


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description=(
        'KrishiNirnay AI backend service for multi-commodity Indian agricultural market '
        'intelligence, APMC mandi comparisons, historical CSV ingestion, and data.gov.in OGD integration.'
    ),
    docs_url='/docs',
    redoc_url='/redoc',
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=settings.cors_origin_regex.strip() or None,
    allow_credentials=True,
    allow_methods=['GET', 'POST', 'OPTIONS'],
    allow_headers=['Authorization', 'Content-Type'],
)


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={
            'error': {
                'code': f'HTTP_{exc.status_code}',
                'message': str(exc.detail),
            }
        },
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_request: Request, exc: RequestValidationError):
    clean_details = [
        {
            'loc': [str(part) for part in err.get('loc', ())],
            'message': str(err.get('msg', 'Validation error')),
            'type': str(err.get('type', 'value_error')),
        }
        for err in exc.errors()
    ]
    return JSONResponse(
        status_code=422,
        content=jsonable_encoder(
            {
                'error': {
                    'code': 'VALIDATION_ERROR',
                    'message': 'Request validation failed.',
                    'details': clean_details,
                }
            }
        ),
    )


@app.exception_handler(IntegrityError)
async def integrity_exception_handler(_request: Request, _exc: IntegrityError):
    return JSONResponse(
        status_code=409,
        content={
            'error': {
                'code': 'DUPLICATE_OR_INTEGRITY_CONFLICT',
                'message': 'Operation violates a database uniqueness or foreign-key constraint.',
            }
        },
    )


@app.exception_handler(GenuineDatasetUnavailableError)
async def dataset_unavailable_handler(_request: Request, exc: GenuineDatasetUnavailableError):
    return JSONResponse(
        status_code=503,
        content={
            'error': {
                'code': 'GENUINE_DATASET_UNAVAILABLE',
                'message': str(exc),
            }
        },
    )


@app.exception_handler(SoybeanModelUnavailableError)
async def model_unavailable_handler(_request: Request, exc: SoybeanModelUnavailableError):
    return JSONResponse(
        status_code=503,
        content={
            'error': {
                'code': 'MODEL_ARTIFACT_UNAVAILABLE',
                'message': str(exc),
            }
        },
    )


app.include_router(health.router)
app.include_router(commodities.router)
app.include_router(mandis.router)
app.include_router(prices.router)
app.include_router(comparisons.router)
app.include_router(intelligence.router)
app.include_router(advisor.router)
app.include_router(ingestion.router)


@app.get('/', tags=['Root'])
def root():
    return {
        'service': settings.app_name,
        'version': settings.app_version,
        'docs': '/docs',
        'health': '/api/v1/health',
    }

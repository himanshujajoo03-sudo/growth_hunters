"""Explicit database seeding CLI for KrishiNirnay AI.

Usage (from backend/ directory, or with PYTHONPATH=backend):
    python -m app.seed
"""

from app.config import settings
from app.database import Base, SessionLocal, engine
from app.services.ingestion import seed_initial_reference_and_historical_data


def run_seed() -> None:
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        result = seed_initial_reference_and_historical_data(db, settings.historical_csv_path)
    if result:
        print(f'[seed] {result.source_name}: {result.detail}')
    else:
        print('[seed] Reference commodities/mandis ensured (no CSV file found).')


if __name__ == '__main__':
    run_seed()

from collections.abc import Generator
from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from app.config import settings


class Base(DeclarativeBase):
    pass


def _build_engine():
    url = settings.resolved_database_url
    if url.startswith('sqlite'):
        engine = create_engine(
            url,
            connect_args={'check_same_thread': False},
            future=True,
        )

        @event.listens_for(engine, 'connect')
        def _enable_sqlite_fk(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute('PRAGMA foreign_keys=ON')
            cursor.close()

        return engine

    # Supabase PostgreSQL connection with pre-ping & pool recycling
    return create_engine(
        url,
        pool_pre_ping=True,
        pool_recycle=300,
        future=True,
    )


engine = _build_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def ensure_schema_upgrades() -> None:
    """Safely add Phase 2 data-classification columns to existing SQLite/Postgres tables."""
    tables = ('market_prices', 'market_arrivals', 'ingestion_logs')
    with engine.begin() as conn:
        if settings.is_postgres:
            for tbl in tables:
                conn.execute(
                    text(
                        f"ALTER TABLE {tbl} ADD COLUMN IF NOT EXISTS data_classification VARCHAR(32) NOT NULL DEFAULT 'synthetic_demo'"
                    )
                )
                conn.execute(
                    text(f'ALTER TABLE {tbl} ADD COLUMN IF NOT EXISTS import_filename VARCHAR(255)')
                )
        else:
            for tbl in tables:
                cols = {
                    row[1]
                    for row in conn.execute(text(f'PRAGMA table_info({tbl})')).fetchall()
                }
                if cols and 'data_classification' not in cols:
                    conn.execute(
                        text(
                            f"ALTER TABLE {tbl} ADD COLUMN data_classification VARCHAR(32) NOT NULL DEFAULT 'synthetic_demo'"
                        )
                    )
                if cols and 'import_filename' not in cols:
                    conn.execute(text(f'ALTER TABLE {tbl} ADD COLUMN import_filename VARCHAR(255)'))


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

from datetime import date, datetime, timezone
from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Commodity(Base):
    __tablename__ = 'commodities'

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    slug: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    default_variety: Mapped[str] = mapped_column(String(120), nullable=False)
    season: Mapped[str] = mapped_column(String(40), nullable=False)
    unit: Mapped[str] = mapped_column(String(32), nullable=False, default='Quintal')
    msp: Mapped[float | None] = mapped_column(Float, nullable=True)
    msp_label: Mapped[str | None] = mapped_column(String(80), nullable=True)
    storage_shelf_life_days: Mapped[int] = mapped_column(Integer, nullable=False, default=180)
    storage_cost_per_qtl_month: Mapped[float] = mapped_column(Float, nullable=False, default=40.0)
    moisture_standard_pct: Mapped[float] = mapped_column(Float, nullable=False, default=12.0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    prices: Mapped[list['MarketPrice']] = relationship(back_populates='commodity', cascade='all, delete-orphan')
    arrivals: Mapped[list['MarketArrival']] = relationship(back_populates='commodity', cascade='all, delete-orphan')
    forecasts: Mapped[list['Forecast']] = relationship(back_populates='commodity', cascade='all, delete-orphan')


class Mandi(Base):
    __tablename__ = 'mandis'
    __table_args__ = (Index('ix_mandis_state_district', 'state', 'district'),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    apmc_code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    district: Mapped[str] = mapped_column(String(100), nullable=False)
    state: Mapped[str] = mapped_column(String(100), nullable=False)
    distance_km: Mapped[float | None] = mapped_column(Float, nullable=True)
    mandi_fee_pct: Mapped[float] = mapped_column(Float, nullable=False, default=1.5)
    hammali_per_qtl: Mapped[float] = mapped_column(Float, nullable=False, default=20.0)
    active_buyers: Mapped[int | None] = mapped_column(Integer, nullable=True)
    procurement_desk_open: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    prices: Mapped[list['MarketPrice']] = relationship(back_populates='mandi', cascade='all, delete-orphan')
    arrivals: Mapped[list['MarketArrival']] = relationship(back_populates='mandi', cascade='all, delete-orphan')


class MarketPrice(Base):
    __tablename__ = 'market_prices'
    __table_args__ = (
        UniqueConstraint(
            'commodity_id',
            'variety',
            'mandi_id',
            'observation_date',
            'data_classification',
            name='uq_market_price_obs',
        ),
        Index('ix_market_prices_lookup', 'commodity_id', 'state', 'observation_date'),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    commodity_id: Mapped[int] = mapped_column(ForeignKey('commodities.id', ondelete='CASCADE'), nullable=False)
    variety: Mapped[str] = mapped_column(String(120), nullable=False)
    mandi_id: Mapped[int] = mapped_column(ForeignKey('mandis.id', ondelete='CASCADE'), nullable=False)
    district: Mapped[str] = mapped_column(String(100), nullable=False)
    state: Mapped[str] = mapped_column(String(100), nullable=False)
    observation_date: Mapped[date] = mapped_column(Date, nullable=False)
    min_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    max_price: Mapped[float | None] = mapped_column(Float, nullable=True)
    modal_price: Mapped[float] = mapped_column(Float, nullable=False)
    source: Mapped[str] = mapped_column(String(120), nullable=False)
    source_type: Mapped[str] = mapped_column(String(40), nullable=False, default='historical_csv')
    data_classification: Mapped[str] = mapped_column(String(32), nullable=False, default='synthetic_demo', index=True)
    import_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    is_historical: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    fetch_timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    commodity: Mapped['Commodity'] = relationship(back_populates='prices')
    mandi: Mapped['Mandi'] = relationship(back_populates='prices')


class MarketArrival(Base):
    __tablename__ = 'market_arrivals'
    __table_args__ = (
        UniqueConstraint(
            'commodity_id',
            'mandi_id',
            'observation_date',
            'data_classification',
            name='uq_market_arrival_obs',
        ),
        Index('ix_market_arrivals_lookup', 'commodity_id', 'observation_date'),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    commodity_id: Mapped[int] = mapped_column(ForeignKey('commodities.id', ondelete='CASCADE'), nullable=False)
    mandi_id: Mapped[int] = mapped_column(ForeignKey('mandis.id', ondelete='CASCADE'), nullable=False)
    observation_date: Mapped[date] = mapped_column(Date, nullable=False)
    # Preserved strictly as NULL when missing in upstream source; never coerced to 0
    arrival_tonnes: Mapped[float | None] = mapped_column(Float, nullable=True)
    unit: Mapped[str] = mapped_column(String(32), nullable=False, default='Tonnes')
    source: Mapped[str] = mapped_column(String(120), nullable=False)
    data_classification: Mapped[str] = mapped_column(String(32), nullable=False, default='synthetic_demo', index=True)
    import_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    is_historical: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    fetch_timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    commodity: Mapped['Commodity'] = relationship(back_populates='arrivals')
    mandi: Mapped['Mandi'] = relationship(back_populates='arrivals')


class Forecast(Base):
    __tablename__ = 'forecasts'
    __table_args__ = (
        UniqueConstraint(
            'commodity_id',
            'mandi_id',
            'forecast_date',
            'horizon_days',
            'model_version',
            name='uq_forecast_point',
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    commodity_id: Mapped[int] = mapped_column(ForeignKey('commodities.id', ondelete='CASCADE'), nullable=False)
    mandi_id: Mapped[int | None] = mapped_column(ForeignKey('mandis.id', ondelete='SET NULL'), nullable=True)
    forecast_date: Mapped[date] = mapped_column(Date, nullable=False)
    horizon_days: Mapped[int] = mapped_column(Integer, nullable=False)
    predicted_modal_price: Mapped[float] = mapped_column(Float, nullable=False)
    confidence_low: Mapped[float | None] = mapped_column(Float, nullable=True)
    confidence_high: Mapped[float | None] = mapped_column(Float, nullable=True)
    confidence_pct: Mapped[float | None] = mapped_column(Float, nullable=True)
    signal: Mapped[str] = mapped_column(String(64), nullable=False)
    model_version: Mapped[str] = mapped_column(String(64), nullable=False)
    source: Mapped[str] = mapped_column(String(120), nullable=False)
    is_historical: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    generated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

    commodity: Mapped['Commodity'] = relationship(back_populates='forecasts')


class IngestionLog(Base):
    __tablename__ = 'ingestion_logs'

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    source_name: Mapped[str] = mapped_column(String(120), nullable=False)
    source_type: Mapped[str] = mapped_column(String(40), nullable=False)
    data_classification: Mapped[str] = mapped_column(String(32), nullable=False, default='synthetic_demo')
    import_filename: Mapped[str | None] = mapped_column(String(255), nullable=True)
    is_historical: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    status: Mapped[str] = mapped_column(String(40), nullable=False)
    records_received: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    records_inserted: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    records_skipped_duplicate: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    records_failed: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    detail: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, nullable=False)

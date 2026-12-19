-- KrishiNirnay AI — Supabase PostgreSQL Schema
-- Matches SQLAlchemy models in backend/app/models.py

CREATE TABLE IF NOT EXISTS commodities (
    id SERIAL PRIMARY KEY,
    slug VARCHAR(64) NOT NULL UNIQUE,
    name VARCHAR(120) NOT NULL UNIQUE,
    default_variety VARCHAR(120) NOT NULL,
    season VARCHAR(40) NOT NULL,
    unit VARCHAR(32) NOT NULL DEFAULT 'Quintal',
    msp NUMERIC(10, 2),
    msp_label VARCHAR(80),
    storage_shelf_life_days INTEGER NOT NULL DEFAULT 180,
    storage_cost_per_qtl_month NUMERIC(10, 2) NOT NULL DEFAULT 40.00,
    moisture_standard_pct NUMERIC(5, 2) NOT NULL DEFAULT 12.00,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS mandis (
    id SERIAL PRIMARY KEY,
    apmc_code VARCHAR(40) NOT NULL UNIQUE,
    name VARCHAR(160) NOT NULL,
    district VARCHAR(100) NOT NULL,
    state VARCHAR(100) NOT NULL,
    distance_km NUMERIC(8, 2),
    mandi_fee_pct NUMERIC(5, 2) NOT NULL DEFAULT 1.50,
    hammali_per_qtl NUMERIC(8, 2) NOT NULL DEFAULT 20.00,
    active_buyers INTEGER,
    procurement_desk_open BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_mandis_state_district ON mandis (state, district);

CREATE TABLE IF NOT EXISTS market_prices (
    id SERIAL PRIMARY KEY,
    commodity_id INTEGER NOT NULL REFERENCES commodities(id) ON DELETE CASCADE,
    variety VARCHAR(120) NOT NULL,
    mandi_id INTEGER NOT NULL REFERENCES mandis(id) ON DELETE CASCADE,
    district VARCHAR(100) NOT NULL,
    state VARCHAR(100) NOT NULL,
    observation_date DATE NOT NULL,
    min_price NUMERIC(10, 2),
    max_price NUMERIC(10, 2),
    modal_price NUMERIC(10, 2) NOT NULL,
    source VARCHAR(120) NOT NULL,
    source_type VARCHAR(40) NOT NULL DEFAULT 'historical_csv',
    data_classification VARCHAR(32) NOT NULL DEFAULT 'synthetic_demo',
    import_filename VARCHAR(255),
    is_historical BOOLEAN NOT NULL DEFAULT TRUE,
    fetch_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_market_price_obs UNIQUE (commodity_id, variety, mandi_id, observation_date, data_classification)
);

CREATE INDEX IF NOT EXISTS ix_market_prices_lookup
    ON market_prices (commodity_id, state, observation_date DESC);
CREATE INDEX IF NOT EXISTS ix_market_prices_classification
    ON market_prices (data_classification, commodity_id, observation_date DESC);

CREATE TABLE IF NOT EXISTS market_arrivals (
    id SERIAL PRIMARY KEY,
    commodity_id INTEGER NOT NULL REFERENCES commodities(id) ON DELETE CASCADE,
    mandi_id INTEGER NOT NULL REFERENCES mandis(id) ON DELETE CASCADE,
    observation_date DATE NOT NULL,
    -- NULL indicates arrival volume was not reported; NEVER coerce missing to 0
    arrival_tonnes NUMERIC(12, 2),
    unit VARCHAR(32) NOT NULL DEFAULT 'Tonnes',
    source VARCHAR(120) NOT NULL,
    data_classification VARCHAR(32) NOT NULL DEFAULT 'synthetic_demo',
    import_filename VARCHAR(255),
    is_historical BOOLEAN NOT NULL DEFAULT TRUE,
    fetch_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_market_arrival_obs UNIQUE (commodity_id, mandi_id, observation_date, data_classification)
);

CREATE INDEX IF NOT EXISTS ix_market_arrivals_lookup
    ON market_arrivals (commodity_id, observation_date DESC);

CREATE TABLE IF NOT EXISTS forecasts (
    id SERIAL PRIMARY KEY,
    commodity_id INTEGER NOT NULL REFERENCES commodities(id) ON DELETE CASCADE,
    mandi_id INTEGER REFERENCES mandis(id) ON DELETE SET NULL,
    forecast_date DATE NOT NULL,
    horizon_days INTEGER NOT NULL,
    predicted_modal_price NUMERIC(10, 2) NOT NULL,
    confidence_low NUMERIC(10, 2),
    confidence_high NUMERIC(10, 2),
    confidence_pct NUMERIC(5, 2),
    signal VARCHAR(64) NOT NULL,
    model_version VARCHAR(64) NOT NULL,
    source VARCHAR(120) NOT NULL,
    is_historical BOOLEAN NOT NULL DEFAULT TRUE,
    generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_forecast_point UNIQUE (commodity_id, mandi_id, forecast_date, horizon_days, model_version)
);

CREATE TABLE IF NOT EXISTS ingestion_logs (
    id SERIAL PRIMARY KEY,
    source_name VARCHAR(120) NOT NULL,
    source_type VARCHAR(40) NOT NULL,
    data_classification VARCHAR(32) NOT NULL DEFAULT 'synthetic_demo',
    import_filename VARCHAR(255),
    is_historical BOOLEAN NOT NULL DEFAULT TRUE,
    status VARCHAR(40) NOT NULL,
    records_received INTEGER NOT NULL DEFAULT 0,
    records_inserted INTEGER NOT NULL DEFAULT 0,
    records_skipped_duplicate INTEGER NOT NULL DEFAULT 0,
    records_failed INTEGER NOT NULL DEFAULT 0,
    detail TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

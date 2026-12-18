from datetime import date, datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def parse_optional_float(value: object) -> float | None:
    """Parse numeric field while strictly preserving missing values as None (never 0)."""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        cleaned = value.strip()
        if cleaned == '' or cleaned.lower() in {'na', 'n/a', 'null', 'none', '-', 'nr', 'nil'}:
            return None
        return float(cleaned.replace(',', ''))
    raise ValueError(f'Unsupported numeric value: {value!r}')


class CommodityCreate(BaseModel):
    slug: str = Field(..., min_length=2, max_length=64, pattern=r'^[a-z0-9-]+$')
    name: str = Field(..., min_length=2, max_length=120)
    default_variety: str = Field(..., min_length=2, max_length=120)
    season: Literal['Rabi', 'Kharif', 'Horticulture', 'Zaid']
    unit: str = Field(default='Quintal', max_length=32)
    msp: float | None = Field(default=None, gt=0)
    msp_label: str | None = Field(default=None, max_length=80)
    storage_shelf_life_days: int = Field(default=180, gt=0)
    storage_cost_per_qtl_month: float = Field(default=40.0, ge=0)
    moisture_standard_pct: float = Field(default=12.0, gt=0, le=35)


class CommodityOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    slug: str
    name: str
    default_variety: str
    season: str
    unit: str
    msp: float | None
    msp_label: str | None
    storage_shelf_life_days: int
    storage_cost_per_qtl_month: float
    moisture_standard_pct: float
    latest_modal_price: float | None = None
    latest_observation_date: date | None = None
    latest_arrival_tonnes: float | None = None
    msp_gap_pct: float | None = None
    data_is_historical: bool = True


class MandiCreate(BaseModel):
    apmc_code: str = Field(..., min_length=3, max_length=40)
    name: str = Field(..., min_length=2, max_length=160)
    district: str = Field(..., min_length=2, max_length=100)
    state: str = Field(..., min_length=2, max_length=100)
    distance_km: float | None = Field(default=None, ge=0)
    mandi_fee_pct: float = Field(default=1.5, ge=0, le=10)
    hammali_per_qtl: float = Field(default=20.0, ge=0)
    active_buyers: int | None = Field(default=None, ge=0)
    procurement_desk_open: bool = False


class MandiOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    apmc_code: str
    name: str
    district: str
    state: str
    distance_km: float | None
    mandi_fee_pct: float
    hammali_per_qtl: float
    active_buyers: int | None
    procurement_desk_open: bool


DataClassification = Literal['genuine', 'synthetic_demo']
DataClassificationFilter = Literal['genuine', 'synthetic_demo', 'all']


class MarketPriceCreate(BaseModel):
    commodity: str = Field(..., min_length=2, max_length=120, description='Commodity name or slug')
    variety: str = Field(..., min_length=1, max_length=120)
    mandi: str = Field(..., min_length=2, max_length=160, description='Mandi name or APMC code')
    district: str = Field(..., min_length=2, max_length=100)
    state: str = Field(..., min_length=2, max_length=100)
    observation_date: date
    min_price: float | None = Field(default=None, gt=0)
    max_price: float | None = Field(default=None, gt=0)
    modal_price: float = Field(..., gt=0)
    arrival_tonnes: float | None = Field(
        default=None,
        ge=0,
        description='Null if missing in source; never coerced to 0',
    )
    source: str = Field(..., min_length=2, max_length=120)
    source_type: Literal['official_api', 'historical_csv', 'manual_entry'] = 'manual_entry'
    data_classification: DataClassification = 'genuine'
    import_filename: str | None = None
    is_historical: bool = True
    fetch_timestamp: datetime | None = None

    @field_validator('min_price', 'max_price', 'arrival_tonnes', mode='before')
    @classmethod
    def _preserve_null_numerics(cls, v: object) -> float | None:
        return parse_optional_float(v)

    @field_validator('commodity', 'variety', 'mandi', 'district', 'state', 'source', mode='before')
    @classmethod
    def _strip_text(cls, v: object) -> str:
        if v is None:
            raise ValueError('Field cannot be null')
        text = str(v).strip()
        if not text:
            raise ValueError('Field cannot be blank')
        return text

    @model_validator(mode='after')
    def _validate_price_bounds(self):
        if self.min_price is not None and self.min_price > self.modal_price:
            raise ValueError('min_price cannot exceed modal_price')
        if self.max_price is not None and self.modal_price > self.max_price:
            raise ValueError('modal_price cannot exceed max_price')
        if (
            self.min_price is not None
            and self.max_price is not None
            and self.min_price > self.max_price
        ):
            raise ValueError('min_price cannot exceed max_price')
        return self


class MarketPriceOut(BaseModel):
    id: int
    commodity: str
    commodity_slug: str
    variety: str
    mandi: str
    apmc_code: str
    district: str
    state: str
    observation_date: date
    min_price: float | None
    max_price: float | None
    modal_price: float
    arrival_tonnes: float | None
    source: str
    source_type: str
    data_classification: DataClassification
    import_filename: str | None = None
    is_historical: bool
    fetch_timestamp: datetime


class PaginatedMarketPricesOut(BaseModel):
    total: int
    limit: int
    offset: int
    data_classification_filter: DataClassificationFilter
    is_historical_dataset: bool
    items: list[MarketPriceOut]


class CommodityComparisonItem(BaseModel):
    commodity_slug: str
    commodity_name: str
    variety: str
    season: str
    msp: float | None
    observations_count: int
    latest_date: date | None
    avg_modal_price: float | None
    min_observed_price: float | None
    max_observed_price: float | None
    latest_modal_price: float | None
    msp_spread_pct: float | None
    reported_arrivals_tonnes: float | None
    missing_arrival_records: int
    data_classification: DataClassificationFilter = 'genuine'
    is_historical: bool


class MandiComparisonItem(BaseModel):
    apmc_code: str
    mandi_name: str
    district: str
    state: str
    distance_km: float | None
    mandi_fee_pct: float
    hammali_per_qtl: float
    procurement_desk_open: bool
    latest_date: date | None
    latest_modal_price: float | None
    min_price: float | None
    max_price: float | None
    avg_modal_price: float | None
    latest_arrival_tonnes: float | None
    observations_count: int
    source: str | None
    data_classification: DataClassificationFilter = 'genuine'
    is_historical: bool


class ForecastOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    commodity_slug: str
    commodity_name: str
    mandi_name: str | None
    forecast_date: date
    horizon_days: int
    predicted_modal_price: float
    confidence_low: float | None
    confidence_high: float | None
    confidence_pct: float | None
    signal: str
    model_version: str
    source: str
    is_historical: bool
    generated_at: datetime


class IngestionRowError(BaseModel):
    row_number: int
    reason: str


class IngestionResultOut(BaseModel):
    source_name: str
    source_type: str
    data_classification: DataClassification
    import_filename: str | None = None
    is_historical: bool
    status: str
    records_received: int
    records_inserted: int
    records_skipped_duplicate: int
    records_failed: int
    invalid_price_count: int = 0
    missing_arrival_count: int = 0
    detail: str
    errors: list[IngestionRowError] = Field(default_factory=list)


class IngestionLogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    source_name: str
    source_type: str
    data_classification: str
    import_filename: str | None = None
    is_historical: bool
    status: str
    records_received: int
    records_inserted: int
    records_skipped_duplicate: int
    records_failed: int
    detail: str | None
    created_at: datetime


class CedaStatusOut(BaseModel):
    provider: str = 'CEDA Agri Market Data API (Ashoka University)'
    base_url: str
    status: Literal['credentials_missing', 'connected', 'error']
    token_configured: bool
    attribution: str
    cached_commodities: int = 0
    cached_states: int = 0
    detail: str


class CommodityCoverageOut(BaseModel):
    commodity_slug: str
    commodity_name: str
    genuine_records: int
    synthetic_demo_records: int
    earliest_date: date | None
    latest_date: date | None
    missing_arrival_pct: float | None


class MandiCoverageOut(BaseModel):
    apmc_code: str
    mandi_name: str
    district: str
    state: str
    genuine_records: int
    synthetic_demo_records: int
    earliest_date: date | None
    latest_date: date | None


class TargetDistrictCoverageOut(BaseModel):
    commodity: str
    district: str
    state: str
    genuine_records: int
    synthetic_demo_records: int


class DataQualityReportOut(BaseModel):
    generated_at: datetime
    total_price_records: int
    genuine_records_count: int
    synthetic_demo_records_count: int
    total_arrival_records: int
    missing_arrival_count: int
    missing_arrival_pct: float | None
    missing_min_price_pct: float | None
    missing_max_price_pct: float | None
    earliest_observation_date: date | None
    latest_observation_date: date | None
    genuine_earliest_date: date | None
    genuine_latest_date: date | None
    total_duplicates_skipped: int
    total_invalid_records: int
    sources: dict[str, int]
    attribution_notes: list[str]
    commodity_coverage: list[CommodityCoverageOut]
    mandi_coverage: list[MandiCoverageOut]
    target_vidarbha_coverage: list[TargetDistrictCoverageOut]
    recent_imports: list[IngestionLogOut]


class PriceTrendPointOut(BaseModel):
    observation_date: date
    min_price: float | None
    max_price: float | None
    modal_price: float
    arrival_tonnes: float | None
    source: str
    is_historical: bool


class VolatilityMetricsOut(BaseModel):
    latest_date: date | None
    latest_modal_price: float | None
    latest_min_price: float | None
    latest_max_price: float | None
    period_min_price: float | None
    period_max_price: float | None
    period_avg_modal_price: float | None
    change_1d_abs: float | None
    change_1d_pct: float | None
    change_7d_abs: float | None
    change_7d_pct: float | None
    change_30d_abs: float | None
    change_30d_pct: float | None
    daily_return_std_pct: float | None
    annualized_volatility_pct: float | None
    coefficient_of_variation_pct: float | None
    avg_intraday_spread_pct: float | None


class MandiWindowComparisonOut(BaseModel):
    apmc_code: str
    mandi_name: str
    district: str
    state: str
    observations_in_window: int
    total_observations: int
    latest_date: date
    latest_modal_price: float
    min_price: float | None
    max_price: float | None
    window_avg_modal_price: float
    window_change_pct: float | None
    daily_return_std_pct: float | None
    latest_arrival_tonnes: float | None
    is_historical: bool


class DistrictBenchmarkOut(BaseModel):
    district: str
    is_vidarbha_5: bool
    observations_count: int
    markets_count: int
    avg_modal_price: float
    latest_date: date
    msp_gap_pct: float | None = None


class MonthlySeasonalPriceOut(BaseModel):
    month: str
    month_number: int
    price_index: float
    avg_modal_price: float
    observations_count: int


class PriceIntelligenceOut(BaseModel):
    commodity_slug: str
    commodity_name: str
    variety: str
    mandi_code: str | None
    mandi_name: str
    state: str
    window_days: int
    total_available_days: int
    observations: list[PriceTrendPointOut]
    metrics: VolatilityMetricsOut
    mandi_comparisons: list[MandiWindowComparisonOut]
    district_benchmarks: list[DistrictBenchmarkOut] = Field(default_factory=list)
    monthly_price_seasonality: list[MonthlySeasonalPriceOut] = Field(default_factory=list)
    data_classification: DataClassificationFilter = 'genuine'
    synthetic_records_excluded: int = 0
    is_historical: bool


class BacktestPointOut(BaseModel):
    observation_date: date
    actual_modal_price: float
    model_predicted_price: float | None
    baseline_predicted_price: float | None


class ForecastHorizonPointOut(BaseModel):
    forecast_date: date
    horizon_day: int
    predicted_modal_price: float
    lower_bound: float | None
    upper_bound: float | None
    baseline_price: float
    horizon_label: str | None = None


class ForecastEvaluationOut(BaseModel):
    validation_method: str
    folds_evaluated: int
    test_observations: int
    model_mae: float | None
    model_rmse: float | None
    baseline_mae: float | None
    baseline_rmse: float | None
    mae_improvement_pct: float | None
    beats_baseline: bool | None
    uncertainty_estimated: bool
    uncertainty_note: str


class ForecastReportOut(BaseModel):
    commodity_slug: str
    commodity_name: str
    mandi_code: str | None
    mandi_name: str
    variety: str | None = None
    grade: str | None = None
    origin_date: date | None = None
    last_observed_modal_price: float | None = None
    predicted_delta: float | None = None
    predicted_modal_price: float | None = None
    forecast_horizon_label: str | None = None
    model_status: Literal['xgboost_ready', 'insufficient_data_baseline', 'unavailable']
    model_name: str
    observations_count: int
    sufficiency_threshold: int
    status_reason: str
    data_classification: DataClassification = 'genuine'
    synthetic_records_excluded: int = 0
    is_historical: bool
    evaluation: ForecastEvaluationOut
    backtest: list[BacktestPointOut]
    forecast_horizon: list[ForecastHorizonPointOut]
    eligible_mandis_sample: list[str] = Field(default_factory=list)


AdvisorRole = Literal['farmer', 'trader', 'procurement_agency']
AdvisorDecision = Literal[
    'sell',
    'consider_storing',
    'partial_selling',
    'wait_for_more_information',
]
AdvisorUrgency = Literal['immediate', 'flexible', 'patient']
AdvisorLanguage = Literal['en', 'hi']


class AdvisorRequest(BaseModel):
    user_role: AdvisorRole = 'farmer'
    commodity: str | None = Field(default=None, max_length=120)
    preferred_mandi: str | None = Field(default=None, max_length=160)
    state: str | None = Field(default=None, max_length=100)
    quantity_qtl: float | None = Field(default=None, gt=0, le=100000)
    selling_urgency: AdvisorUrgency | None = None
    storage_available: bool | None = None
    expected_storage_duration_days: int | None = Field(default=None, ge=0, le=365)
    estimated_transport_cost_per_qtl: float | None = Field(default=None, ge=0, le=5000)
    estimated_storage_cost_per_qtl_month: float | None = Field(default=None, ge=0, le=2000)
    language: AdvisorLanguage = 'en'
    question: str = Field(
        default='Provide a structured market decision recommendation for my inputs.',
        max_length=1000,
    )


class AdvisorMarketDataRef(BaseModel):
    commodity: str | None
    variety: str | None
    mandi_name: str | None
    apmc_code: str | None
    district: str | None
    state: str | None
    observation_date: date | None
    latest_modal_price: float | None
    latest_min_price: float | None
    latest_max_price: float | None
    latest_arrival_tonnes: float | None
    msp: float | None
    msp_gap_inr: float | None
    msp_gap_pct: float | None
    change_7d_pct: float | None
    change_30d_pct: float | None
    daily_volatility_std_pct: float | None
    source: str | None
    data_classification: DataClassification = 'genuine'
    is_historical: bool
    forecast_status: str | None
    forecast_model_name: str | None
    forecast_7d_price: float | None
    forecast_7d_lower: float | None
    forecast_7d_upper: float | None
    model_mae: float | None
    baseline_mae: float | None
    net_spot_per_qtl: float | None
    gross_spot_value_inr: float | None
    estimated_net_spot_total_inr: float | None
    estimated_storage_cost_total_inr: float | None


class AdvisorResponseOut(BaseModel):
    user_role: AdvisorRole
    language: AdvisorLanguage
    data_classification: DataClassification = 'genuine'
    synthetic_records_excluded: int = 0
    data_sufficiency: Literal['sufficient', 'partial', 'insufficient']
    generation_mode: Literal['gemini_api', 'deterministic_grounded_fallback']
    gemini_used: bool
    gemini_model: str | None = None
    gemini_unavailable_reason: str | None = None
    current_market_situation: str
    relevant_price_trend: str
    suggested_decision: AdvisorDecision
    reasons: list[str]
    potential_risks: list[str]
    relevant_market_data: AdvisorMarketDataRef
    important_assumptions: list[str]
    missing_inputs: list[str]
    disclaimer: str

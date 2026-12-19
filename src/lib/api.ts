/**
 * Typed FastAPI client for KrishiNirnay AI backend (/api/v1/*).
 */

import { asArray, ensureApiArray, parseApiJsonBody } from './responseGuards'

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? ''

export type DataClassification = 'genuine' | 'synthetic_demo'
export type DataClassificationFilter = 'genuine' | 'synthetic_demo' | 'all'

export interface ApiErrorBody {
  error?: {
    code?: string
    message?: string
    details?: unknown
  }
  detail?: string
}

export class ApiRequestError extends Error {
  status: number
  code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers ?? {}),
    },
  })

  const rawText = await res.text()
  try {
    return parseApiJsonBody<T>(rawText, res.status, res.ok, res.headers.get('content-type'))
  } catch (err) {
    if (err instanceof Error && 'status' in err && 'code' in err) {
      const typed = err as { status: number; code: string; message: string }
      throw new ApiRequestError(typed.status, typed.code, typed.message)
    }
    throw err
  }
}

async function requestArray<T>(path: string, init?: RequestInit): Promise<T[]> {
  const data = await requestJson<unknown>(path, init)
  try {
    return ensureApiArray<T>(data, path)
  } catch (err) {
    if (err instanceof Error && 'status' in err && 'code' in err) {
      const typed = err as { status: number; code: string; message: string }
      throw new ApiRequestError(typed.status, typed.code, typed.message)
    }
    throw err
  }
}

export interface HealthResponse {
  status: string
  service: string
  version: string
  database_backend: string
  ceda_status: 'credentials_missing' | 'connected' | 'error'
  ceda_token_configured: boolean
  official_ogd_configured: boolean
  official_ogd_resource_id: string
  total_price_records: number
  genuine_price_records: number
  sql_genuine_price_records?: number
  parquet_genuine_records?: number
  genuine_dataset_available?: boolean
  genuine_dataset_source?: string | null
  genuine_dataset_error?: string | null
  soybean_model_available?: boolean
  soybean_model_error?: string | null
  synthetic_demo_price_records: number
  historical_price_records: number
  missing_arrival_records_preserved_as_null: number
  latest_ingestion: {
    source_name: string
    source_type: string
    data_classification: string
    import_filename: string | null
    is_historical: boolean
    status: string
    created_at: string
  } | null
}

export interface ApiCedaStatus {
  provider: string
  base_url: string
  status: 'credentials_missing' | 'connected' | 'error'
  token_configured: boolean
  attribution: string
  cached_commodities: number
  cached_states: number
  detail: string
}

export interface ApiCommodity {
  id: number
  slug: string
  name: string
  default_variety: string
  season: string
  unit: string
  msp: number | null
  msp_label: string | null
  storage_shelf_life_days: number
  storage_cost_per_qtl_month: number
  moisture_standard_pct: number
  latest_modal_price: number | null
  latest_observation_date: string | null
  latest_arrival_tonnes: number | null
  msp_gap_pct: number | null
  data_is_historical: boolean
}

export interface ApiMarketPriceRow {
  id: number
  commodity: string
  commodity_slug: string
  variety: string
  mandi: string
  apmc_code: string
  district: string
  state: string
  observation_date: string
  min_price: number | null
  max_price: number | null
  modal_price: number
  arrival_tonnes: number | null
  source: string
  source_type: string
  data_classification: DataClassification
  import_filename: string | null
  is_historical: boolean
  fetch_timestamp: string
}

export interface PaginatedPricesResponse {
  total: number
  limit: number
  offset: number
  data_classification_filter: DataClassificationFilter
  is_historical_dataset: boolean
  items: ApiMarketPriceRow[]
}

export interface ApiMandiComparison {
  apmc_code: string
  mandi_name: string
  district: string
  state: string
  distance_km: number | null
  mandi_fee_pct: number
  hammali_per_qtl: number
  procurement_desk_open: boolean
  latest_date: string | null
  latest_modal_price: number | null
  min_price: number | null
  max_price: number | null
  avg_modal_price: number | null
  latest_arrival_tonnes: number | null
  observations_count: number
  source: string | null
  data_classification: DataClassificationFilter
  is_historical: boolean
}

export interface ApiCommodityComparison {
  commodity_slug: string
  commodity_name: string
  variety: string
  season: string
  msp: number | null
  observations_count: number
  latest_date: string | null
  avg_modal_price: number | null
  min_observed_price: number | null
  max_observed_price: number | null
  latest_modal_price: number | null
  msp_spread_pct: number | null
  reported_arrivals_tonnes: number | null
  missing_arrival_records: number
  data_classification: DataClassificationFilter
  is_historical: boolean
}

export interface ApiForecast {
  id: number
  commodity_slug: string
  commodity_name: string
  mandi_name: string | null
  forecast_date: string
  horizon_days: number
  predicted_modal_price: number
  confidence_low: number | null
  confidence_high: number | null
  confidence_pct: number | null
  signal: string
  model_version: string
  source: string
  is_historical: boolean
  generated_at: string
}

export interface ApiIngestionResult {
  source_name: string
  source_type: string
  data_classification: DataClassification
  import_filename: string | null
  is_historical: boolean
  status: string
  records_received: number
  records_inserted: number
  records_skipped_duplicate: number
  records_failed: number
  invalid_price_count: number
  missing_arrival_count: number
  detail: string
  errors: { row_number: number; reason: string }[]
}

export interface ApiDataQualityReport {
  generated_at: string
  total_price_records: number
  genuine_records_count: number
  synthetic_demo_records_count: number
  total_arrival_records: number
  missing_arrival_count: number
  missing_arrival_pct: number | null
  missing_min_price_pct: number | null
  missing_max_price_pct: number | null
  earliest_observation_date: string | null
  latest_observation_date: string | null
  genuine_earliest_date: string | null
  genuine_latest_date: string | null
  total_duplicates_skipped: number
  total_invalid_records: number
  sources: Record<string, number>
  attribution_notes: string[]
  commodity_coverage: {
    commodity_slug: string
    commodity_name: string
    genuine_records: number
    synthetic_demo_records: number
    earliest_date: string | null
    latest_date: string | null
    missing_arrival_pct: number | null
  }[]
  mandi_coverage: {
    apmc_code: string
    mandi_name: string
    district: string
    state: string
    genuine_records: number
    synthetic_demo_records: number
    earliest_date: string | null
    latest_date: string | null
  }[]
  target_vidarbha_coverage: {
    commodity: string
    district: string
    state: string
    genuine_records: number
    synthetic_demo_records: number
  }[]
  recent_imports: {
    id: number
    source_name: string
    source_type: string
    data_classification: string
    import_filename: string | null
    is_historical: boolean
    status: string
    records_received: number
    records_inserted: number
    records_skipped_duplicate: number
    records_failed: number
    detail: string | null
    created_at: string
  }[]
}

export interface ApiPriceTrendPoint {
  observation_date: string
  min_price: number | null
  max_price: number | null
  modal_price: number
  arrival_tonnes: number | null
  source: string
  is_historical: boolean
}

export interface ApiVolatilityMetrics {
  latest_date: string | null
  latest_modal_price: number | null
  latest_min_price: number | null
  latest_max_price: number | null
  period_min_price: number | null
  period_max_price: number | null
  period_avg_modal_price: number | null
  change_1d_abs: number | null
  change_1d_pct: number | null
  change_7d_abs: number | null
  change_7d_pct: number | null
  change_30d_abs: number | null
  change_30d_pct: number | null
  daily_return_std_pct: number | null
  annualized_volatility_pct: number | null
  coefficient_of_variation_pct: number | null
  avg_intraday_spread_pct: number | null
}

export interface ApiMandiWindowComparison {
  apmc_code: string
  mandi_name: string
  district: string
  state: string
  observations_in_window: number
  total_observations: number
  latest_date: string
  latest_modal_price: number
  min_price: number | null
  max_price: number | null
  window_avg_modal_price: number
  window_change_pct: number | null
  daily_return_std_pct: number | null
  latest_arrival_tonnes: number | null
  is_historical: boolean
}

export interface ApiDistrictBenchmark {
  district: string
  is_vidarbha_5: boolean
  observations_count: number
  markets_count: number
  avg_modal_price: number
  latest_date: string
  msp_gap_pct: number | null
}

export interface ApiMonthlySeasonalPrice {
  month: string
  month_number: number
  price_index: number
  avg_modal_price: number
  observations_count: number
}

export interface ApiPriceIntelligence {
  commodity_slug: string
  commodity_name: string
  variety: string
  mandi_code: string | null
  mandi_name: string
  state: string
  window_days: number
  total_available_days: number
  observations: ApiPriceTrendPoint[]
  metrics: ApiVolatilityMetrics
  mandi_comparisons: ApiMandiWindowComparison[]
  district_benchmarks?: ApiDistrictBenchmark[]
  monthly_price_seasonality?: ApiMonthlySeasonalPrice[]
  data_classification: DataClassificationFilter
  synthetic_records_excluded: number
  is_historical: boolean
}

export interface ApiBacktestPoint {
  observation_date: string
  actual_modal_price: number
  model_predicted_price: number | null
  baseline_predicted_price: number | null
}

export interface ApiForecastHorizonPoint {
  forecast_date: string
  horizon_day: number
  predicted_modal_price: number
  lower_bound: number | null
  upper_bound: number | null
  baseline_price: number
  horizon_label?: string | null
}

export interface ApiForecastEvaluation {
  validation_method: string
  folds_evaluated: number
  test_observations: number
  model_mae: number | null
  model_rmse: number | null
  baseline_mae: number | null
  baseline_rmse: number | null
  mae_improvement_pct: number | null
  beats_baseline: boolean | null
  uncertainty_estimated: boolean
  uncertainty_note: string
}

export type AdvisorRoleApi = 'farmer' | 'trader' | 'procurement_agency'
export type AdvisorDecisionApi =
  | 'sell'
  | 'consider_storing'
  | 'partial_selling'
  | 'wait_for_more_information'
export type AdvisorUrgencyApi = 'immediate' | 'flexible' | 'patient'
export type AdvisorLanguageApi = 'en' | 'hi'

export interface ApiAdvisorRequest {
  user_role: AdvisorRoleApi
  commodity?: string | null
  preferred_mandi?: string | null
  state?: string | null
  quantity_qtl?: number | null
  selling_urgency?: AdvisorUrgencyApi | null
  storage_available?: boolean | null
  expected_storage_duration_days?: number | null
  estimated_transport_cost_per_qtl?: number | null
  estimated_storage_cost_per_qtl_month?: number | null
  language: AdvisorLanguageApi
  question: string
}

export interface ApiAdvisorMarketDataRef {
  commodity: string | null
  variety: string | null
  mandi_name: string | null
  apmc_code: string | null
  district: string | null
  state: string | null
  observation_date: string | null
  latest_modal_price: number | null
  latest_min_price: number | null
  latest_max_price: number | null
  latest_arrival_tonnes: number | null
  msp: number | null
  msp_gap_inr: number | null
  msp_gap_pct: number | null
  change_7d_pct: number | null
  change_30d_pct: number | null
  daily_volatility_std_pct: number | null
  source: string | null
  data_classification: DataClassification
  is_historical: boolean
  forecast_status: string | null
  forecast_model_name: string | null
  forecast_7d_price: number | null
  forecast_7d_lower: number | null
  forecast_7d_upper: number | null
  model_mae: number | null
  baseline_mae: number | null
  net_spot_per_qtl: number | null
  gross_spot_value_inr: number | null
  estimated_net_spot_total_inr: number | null
  estimated_storage_cost_total_inr: number | null
}

export interface ApiAdvisorResponse {
  user_role: AdvisorRoleApi
  language: AdvisorLanguageApi
  data_classification: DataClassification
  synthetic_records_excluded: number
  data_sufficiency: 'sufficient' | 'partial' | 'insufficient'
  generation_mode: 'gemini_api' | 'deterministic_grounded_fallback'
  gemini_used: boolean
  gemini_model: string | null
  gemini_unavailable_reason: string | null
  current_market_situation: string
  relevant_price_trend: string
  suggested_decision: AdvisorDecisionApi
  reasons: string[]
  potential_risks: string[]
  relevant_market_data: ApiAdvisorMarketDataRef
  important_assumptions: string[]
  missing_inputs: string[]
  disclaimer: string
}

export interface ApiForecastReport {
  commodity_slug: string
  commodity_name: string
  mandi_code: string | null
  mandi_name: string
  variety?: string | null
  grade?: string | null
  origin_date?: string | null
  last_observed_modal_price?: number | null
  predicted_delta?: number | null
  predicted_modal_price?: number | null
  forecast_horizon_label?: string | null
  model_status: 'xgboost_ready' | 'insufficient_data_baseline' | 'unavailable'
  model_name: string
  observations_count: number
  sufficiency_threshold: number
  status_reason: string
  data_classification: DataClassification
  synthetic_records_excluded: number
  is_historical: boolean
  evaluation: ApiForecastEvaluation
  backtest: ApiBacktestPoint[]
  forecast_horizon: ApiForecastHorizonPoint[]
  eligible_mandis_sample?: string[]
}

export const apiClient = {
  getHealth: () => requestJson<HealthResponse>('/api/v1/health'),
  getCedaStatus: () => requestJson<ApiCedaStatus>('/api/v1/ingestion/ceda/status'),
  getDataQualityReport: async (): Promise<ApiDataQualityReport> => {
    const res = await requestJson<ApiDataQualityReport>('/api/v1/ingestion/quality-report')
    return {
      ...res,
      commodity_coverage: asArray(res.commodity_coverage),
      mandi_coverage: asArray(res.mandi_coverage),
      target_vidarbha_coverage: asArray(res.target_vidarbha_coverage),
    }
  },
  getCommodities: (dataClassification: DataClassificationFilter = 'genuine') =>
    requestArray<ApiCommodity>(`/api/v1/commodities?data_classification=${dataClassification}`),
  getPrices: async (params: {
    commodity?: string
    variety?: string
    mandi?: string
    district?: string
    state?: string
    date_from?: string
    date_to?: string
    data_classification?: DataClassificationFilter
    limit?: number
  }): Promise<PaginatedPricesResponse> => {
    const qs = new URLSearchParams()
    if (params.commodity) qs.set('commodity', params.commodity)
    if (params.variety) qs.set('variety', params.variety)
    if (params.mandi && params.mandi !== 'ALL') qs.set('mandi', params.mandi)
    if (params.district && params.district !== 'ALL') qs.set('district', params.district)
    if (params.state && params.state !== 'ALL') qs.set('state', params.state)
    if (params.date_from) qs.set('date_from', params.date_from)
    if (params.date_to) qs.set('date_to', params.date_to)
    qs.set('data_classification', params.data_classification ?? 'genuine')
    qs.set('limit', String(params.limit ?? 300))
    const res = await requestJson<PaginatedPricesResponse>(`/api/v1/prices?${qs.toString()}`)
    return {
      ...res,
      items: asArray(res.items),
    }
  },
  getMandiComparisons: (
    commodity: string,
    state?: string,
    dataClassification: DataClassificationFilter = 'genuine'
  ) => {
    const qs = new URLSearchParams({ commodity, data_classification: dataClassification })
    if (state && state !== 'ALL') qs.set('state', state)
    return requestArray<ApiMandiComparison>(`/api/v1/comparisons/mandis?${qs.toString()}`)
  },
  getCommodityComparisons: (
    state?: string,
    dataClassification: DataClassificationFilter = 'genuine'
  ) => {
    const qs = new URLSearchParams({ data_classification: dataClassification })
    if (state && state !== 'ALL') qs.set('state', state)
    return requestArray<ApiCommodityComparison>(`/api/v1/comparisons/commodities?${qs.toString()}`)
  },
  getForecasts: (commodity: string) => {
    const qs = new URLSearchParams({ commodity })
    return requestArray<ApiForecast>(`/api/v1/forecasts?${qs.toString()}`)
  },
  uploadCsv: (
    file: File,
    sourceName = 'agmarknet_csv_export',
    dataClassification: DataClassification = 'genuine'
  ) => {
    const formData = new FormData()
    formData.append('file', file)
    const qs = new URLSearchParams({
      source_name: sourceName,
      data_classification: dataClassification,
      is_historical: 'true',
    })
    return requestJson<ApiIngestionResult>(`/api/v1/ingestion/csv?${qs.toString()}`, {
      method: 'POST',
      body: formData,
    })
  },
  syncOfficialOrFallback: (fallbackToCsv = false) => {
    const qs = new URLSearchParams({ fallback_to_csv: String(fallbackToCsv) })
    return requestJson<ApiIngestionResult>(`/api/v1/ingestion/sync-official?${qs.toString()}`, {
      method: 'POST',
    })
  },
  getPriceIntelligence: async (params: {
    commodity: string
    window_days: number
    mandi?: string
    state?: string
    data_classification?: DataClassificationFilter
  }): Promise<ApiPriceIntelligence> => {
    const qs = new URLSearchParams({
      commodity: params.commodity,
      window_days: String(params.window_days),
      data_classification: params.data_classification ?? 'genuine',
    })
    if (params.mandi && params.mandi !== 'ALL') qs.set('mandi', params.mandi)
    if (params.state && params.state !== 'ALL') qs.set('state', params.state)
    const res = await requestJson<ApiPriceIntelligence>(`/api/v1/intelligence/prices?${qs.toString()}`)
    return {
      ...res,
      observations: asArray(res.observations),
      mandi_comparisons: asArray(res.mandi_comparisons),
      district_benchmarks: asArray(res.district_benchmarks),
      monthly_price_seasonality: asArray(res.monthly_price_seasonality),
    }
  },
  getPriceForecast: async (params: {
    commodity: string
    mandi?: string
    state?: string
    variety?: string
    grade?: string
  }): Promise<ApiForecastReport> => {
    const qs = new URLSearchParams({ commodity: params.commodity })
    if (params.mandi && params.mandi !== 'ALL') qs.set('mandi', params.mandi)
    if (params.state && params.state !== 'ALL') qs.set('state', params.state)
    if (params.variety) qs.set('variety', params.variety)
    if (params.grade) qs.set('grade', params.grade)
    const res = await requestJson<ApiForecastReport>(`/api/v1/intelligence/forecast?${qs.toString()}`)
    return {
      ...res,
      backtest: asArray(res.backtest),
      forecast_horizon: asArray(res.forecast_horizon),
      eligible_mandis_sample: res.eligible_mandis_sample ? asArray(res.eligible_mandis_sample) : undefined,
    }
  },
  getAdvisorRecommendation: async (payload: ApiAdvisorRequest): Promise<ApiAdvisorResponse> => {
    const res = await requestJson<ApiAdvisorResponse>('/api/v1/advisor/recommend', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    return {
      ...res,
      reasons: asArray(res.reasons),
      potential_risks: asArray(res.potential_risks),
      important_assumptions: asArray(res.important_assumptions),
      missing_inputs: asArray(res.missing_inputs),
    }
  },
}

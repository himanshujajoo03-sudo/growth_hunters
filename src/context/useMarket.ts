import { createContext, useContext } from 'react'
import type {
  ApiCedaStatus,
  ApiCommodityComparison,
  ApiDataQualityReport,
  ApiForecastReport,
  ApiIngestionResult,
  ApiVolatilityMetrics,
  DataClassification,
  HealthResponse,
} from '@/lib/api'
import type {
  CommodityId,
  CommodityIntelligence,
  CommodityProfile,
  DateRangeKey,
  IndianState,
  MandiRecord,
  PricePoint,
} from '@/data/types'

import type { AppLanguage } from '@/i18n/translations'

export type ViewStateMode = 'ready' | 'loading' | 'empty' | 'error'
export type UserPersona = 'Farmer' | 'Trader' | 'Procurement'

export interface ComputedMandi extends MandiRecord {
  modalPrice: number
  minPrice: number | null
  maxPrice: number | null
  arrivalsTonnes: number | null
  mspDeltaPct: number | null
  source?: string | null
  isHistorical?: boolean
}

export interface MarketContextValue {
  commodityId: CommodityId
  setCommodityId: (id: CommodityId) => void
  dateRange: DateRangeKey
  setDateRange: (range: DateRangeKey) => void
  stateFilter: IndianState
  setStateFilter: (state: IndianState) => void
  districtFilter: string
  setDistrictFilter: (district: string) => void
  selectedMandiCode: string
  setSelectedMandiCode: (code: string) => void
  availableDistricts: string[]
  language: AppLanguage
  setLanguage: (lang: AppLanguage) => void
  dataScope: DataClassification
  setDataScope: (scope: DataClassification) => void
  persona: UserPersona
  setPersona: (persona: UserPersona) => void
  viewState: ViewStateMode
  setViewState: (mode: ViewStateMode) => void
  refreshFeed: () => void
  resetFilters: () => void
  commodity: CommodityProfile
  intelligence: CommodityIntelligence
  filteredHistory: PricePoint[]
  activeMandis: ComputedMandi[]
  savedMandiIds: string[]
  toggleSavedMandi: (id: string) => void
  selectedSimulatorMandiId: string
  setSelectedSimulatorMandiId: (id: string) => void
  backendConnected: boolean
  backendLoading: boolean
  backendHealth: HealthResponse | null
  backendError: string | null
  cedaStatus: ApiCedaStatus | null
  dataQualityReport: ApiDataQualityReport | null
  commodityComparisons: ApiCommodityComparison[]
  overviewMetrics: ApiVolatilityMetrics | null
  overviewForecast: ApiForecastReport | null
  overviewSourceName: string | null
  uploadGenuineCsv: (file: File) => Promise<ApiIngestionResult>
  triggerOfficialSync: (fallbackToCsv?: boolean) => Promise<ApiIngestionResult>
}

export const MarketContext = createContext<MarketContextValue | null>(null)

export function useMarket() {
  const ctx = useContext(MarketContext)
  if (!ctx) throw new Error('useMarket must be used inside MarketProvider')
  return ctx
}

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { DEMO_COMMODITIES } from '@/data/commodities'
import { DEMO_INTELLIGENCE } from '@/data/intelligence'
import { DEMO_MANDIS } from '@/data/mandis'
import type { CommodityId, DateRangeKey, IndianState, PricePoint } from '@/data/types'
import type { AppLanguage } from '@/i18n/translations'
import {
  apiClient,
  type ApiCedaStatus,
  type ApiCommodityComparison,
  type ApiDataQualityReport,
  type ApiForecastReport,
  type ApiIngestionResult,
  type ApiMandiComparison,
  type ApiPriceIntelligence,
  type DataClassification,
  type HealthResponse,
} from '@/lib/api'
import {
  MarketContext,
  type ComputedMandi,
  type MarketContextValue,
  type UserPersona,
  type ViewStateMode,
} from './useMarket'

const RANGE_DAYS: Record<DateRangeKey, number> = {
  '7D': 7,
  '30D': 30,
  '90D': 90,
  '1Y': 365,
}

export function MarketProvider({ children }: { children: ReactNode }) {
  const [commodityId, setCommodityIdState] = useState<CommodityId>('soybean')
  const [dateRange, setDateRange] = useState<DateRangeKey>('30D')
  const [stateFilter, setStateFilter] = useState<IndianState>('ALL')
  const [districtFilter, setDistrictFilter] = useState<string>('ALL')
  const [selectedMandiCode, setSelectedMandiCode] = useState<string>('ALL')
  const [language, setLanguage] = useState<AppLanguage>('en')
  // Default strictly to genuine market data; never silently fall back to synthetic prices
  const [dataScope, setDataScope] = useState<DataClassification>('genuine')
  const [persona, setPersona] = useState<UserPersona>('Farmer')
  const [viewState, setViewState] = useState<ViewStateMode>('ready')
  const [savedMandiIds, setSavedMandiIds] = useState<string[]>(['MH-WAS-WASHIM', 'MH-AKO-AKOLA'])
  const [selectedSimulatorMandiId, setSelectedSimulatorMandiId] = useState<string>('MH-WAS-WASHIM')

  // Live API state
  const [backendConnected, setBackendConnected] = useState<boolean>(false)
  const [backendLoading, setBackendLoading] = useState<boolean>(true)
  const [backendHealth, setBackendHealth] = useState<HealthResponse | null>(null)
  const [backendError, setBackendError] = useState<string | null>(null)
  const [cedaStatus, setCedaStatus] = useState<ApiCedaStatus | null>(null)
  const [dataQualityReport, setDataQualityReport] = useState<ApiDataQualityReport | null>(null)
  const [overviewIntel, setOverviewIntel] = useState<ApiPriceIntelligence | null>(null)
  const [overviewForecast, setOverviewForecast] = useState<ApiForecastReport | null>(null)
  const [apiMandiComparisons, setApiMandiComparisons] = useState<ApiMandiComparison[]>([])
  const [commodityComparisons, setCommodityComparisons] = useState<ApiCommodityComparison[]>([])
  const [reloadNonce, setReloadNonce] = useState<number>(0)
  const pendingRefreshRef = useRef<boolean>(false)

  const commodity = useMemo(() => {
    const base = DEMO_COMMODITIES[commodityId]
    const list = Array.isArray(commodityComparisons) ? commodityComparisons : []
    const comp = list.find((c) => c.commodity_slug === commodityId)
    if (!backendConnected) {
      return dataScope === 'genuine'
        ? {
            ...base,
            benchmarkModal: null,
            dailyArrivalsTonnes: null,
            signal: null,
          }
        : base
    }
    if (!comp || comp.latest_modal_price === null) {
      return {
        ...base,
        benchmarkModal: null,
        dailyArrivalsTonnes: null,
        signal: null,
      }
    }

    return {
      ...base,
      msp: comp.msp ?? base.msp,
      benchmarkModal: Math.round(comp.latest_modal_price),
      dailyArrivalsTonnes:
        comp.reported_arrivals_tonnes !== null
          ? Math.round(comp.reported_arrivals_tonnes)
          : null,
      signal: null,
    }
  }, [commodityId, commodityComparisons, backendConnected, dataScope])

  const intelligence = DEMO_INTELLIGENCE[commodityId]

  useEffect(() => {
    let cancelled = false
    const windowDays = RANGE_DAYS[dateRange]

    async function loadFromBackend() {
      try {
        const forecastTargetMandi =
          selectedMandiCode !== 'ALL'
            ? selectedMandiCode
            : commodityId === 'soybean'
              ? 'MH-WAS-WASHIM'
              : undefined

        const [
          health,
          cedaResp,
          qualityResp,
          priceIntelResp,
          forecastResp,
          mandiCompResp,
          commCompResp,
        ] = await Promise.all([
          apiClient.getHealth(),
          apiClient.getCedaStatus(),
          apiClient.getDataQualityReport(),
          apiClient.getPriceIntelligence({
            commodity: commodityId,
            window_days: windowDays,
            mandi: selectedMandiCode !== 'ALL' ? selectedMandiCode : undefined,
            state: stateFilter,
            data_classification: dataScope,
          }),
          // Forecasting ALWAYS queries genuine data only
          apiClient.getPriceForecast({
            commodity: commodityId,
            mandi: forecastTargetMandi,
            state: stateFilter,
          }),
          apiClient.getMandiComparisons(commodityId, stateFilter, dataScope),
          apiClient.getCommodityComparisons(stateFilter, dataScope),
        ])

        if (cancelled) return
        const safeMandiComparisons = Array.isArray(mandiCompResp) ? mandiCompResp : []
        const safeCommodityComparisons = Array.isArray(commCompResp) ? commCompResp : []
        setBackendConnected(true)
        setBackendHealth(health)
        setCedaStatus(cedaResp)
        setDataQualityReport(qualityResp)
        setBackendError(null)
        setOverviewIntel(priceIntelResp)
        setOverviewForecast(forecastResp)
        setApiMandiComparisons(safeMandiComparisons)
        setCommodityComparisons(safeCommodityComparisons)

        if (safeMandiComparisons.length > 0) {
          setSelectedSimulatorMandiId((prev) =>
            safeMandiComparisons.some((m) => m.apmc_code === prev)
              ? prev
              : safeMandiComparisons[0].apmc_code
          )
        }
      } catch (err) {
        if (cancelled) return
        setBackendConnected(false)
        setBackendHealth(null)
        setCedaStatus(null)
        setDataQualityReport(null)
        setOverviewIntel(null)
        setOverviewForecast(null)
        setApiMandiComparisons([])
        setCommodityComparisons([])
        setBackendError(
          err instanceof Error ? err.message : 'FastAPI backend unreachable on /api/v1'
        )
      } finally {
        if (!cancelled) {
          setBackendLoading(false)
          if (pendingRefreshRef.current) {
            pendingRefreshRef.current = false
            setViewState('ready')
          }
        }
      }
    }

    void loadFromBackend()
    return () => {
      cancelled = true
    }
  }, [commodityId, stateFilter, selectedMandiCode, dateRange, dataScope, reloadNonce])

  const setCommodityId = useCallback((id: CommodityId) => {
    setCommodityIdState(id)
    setDistrictFilter('ALL')
    setSelectedMandiCode('ALL')
  }, [])

  const refreshFeed = useCallback(() => {
    pendingRefreshRef.current = true
    setViewState('loading')
    setReloadNonce((n) => n + 1)
  }, [])

  const resetFilters = useCallback(() => {
    setCommodityId('soybean')
    setDateRange('30D')
    setStateFilter('ALL')
    setDistrictFilter('ALL')
    setSelectedMandiCode('ALL')
    setViewState('ready')
  }, [setCommodityId])

  const toggleSavedMandi = useCallback((id: string) => {
    setSavedMandiIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }, [])

  const uploadGenuineCsv = useCallback(async (file: File): Promise<ApiIngestionResult> => {
    const res = await apiClient.uploadCsv(file, 'agmarknet_csv_export', 'genuine')
    setReloadNonce((n) => n + 1)
    return res
  }, [])

  const triggerOfficialSync = useCallback(
    async (fallbackToCsv = false): Promise<ApiIngestionResult> => {
      const res = await apiClient.syncOfficialOrFallback(fallbackToCsv)
      setReloadNonce((n) => n + 1)
      return res
    },
    []
  )

  const stateMultiplier = useMemo(() => {
    if (stateFilter === 'ALL') return 1
    const match = intelligence.regionalParity.find((r) => r.state === stateFilter)
    if (!match || !commodity.benchmarkModal) return 1
    return match.modalPrice / commodity.benchmarkModal
  }, [stateFilter, intelligence, commodity.benchmarkModal])

  const filteredHistory = useMemo<PricePoint[]>(() => {
    if (backendConnected) {
      const obsList = Array.isArray(overviewIntel?.observations) ? overviewIntel.observations : []
      if (obsList.length === 0) {
        // Strict data separation: never substitute synthetic data when genuine observations are missing
        return []
      }

      const historicalPoints: PricePoint[] = obsList.map((pt) => {
        const d = new Date(`${pt.observation_date}T00:00:00`)
        return {
          date: pt.observation_date,
          label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
          modalPrice: pt.modal_price,
          minPrice: pt.min_price,
          maxPrice: pt.max_price,
          msp: commodity.msp,
          arrivalsTonnes: pt.arrival_tonnes,
          isForecast: false,
        }
      })

      // Only overlay forecast horizon onto genuine history
      const horizonPts =
        dataScope === 'genuine' && Array.isArray(overviewForecast?.forecast_horizon)
          ? overviewForecast.forecast_horizon
          : []
      if (horizonPts.length > 0 && historicalPoints.length > 0) {
        const lastHist = historicalPoints[historicalPoints.length - 1]
        historicalPoints[historicalPoints.length - 1] = {
          ...lastHist,
          forecastModal: lastHist.modalPrice ?? undefined,
          forecastLow: lastHist.modalPrice ?? undefined,
          forecastHigh: lastHist.modalPrice ?? undefined,
        }

        for (const fpt of horizonPts) {
          const fd = new Date(`${fpt.forecast_date}T00:00:00`)
          historicalPoints.push({
            date: fpt.forecast_date,
            label: fd.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
            modalPrice: null,
            minPrice: null,
            maxPrice: null,
            msp: commodity.msp,
            arrivalsTonnes: null,
            forecastModal: fpt.predicted_modal_price,
            forecastLow: fpt.lower_bound ?? undefined,
            forecastHigh: fpt.upper_bound ?? undefined,
            isForecast: true,
          })
        }
      }

      return historicalPoints
    }

    // Offline without backend: only return local synthetic demo arrays if user selected Synthetic Demo mode
    if (dataScope === 'genuine') {
      return []
    }

    const days = RANGE_DAYS[dateRange]
    const sliced = commodity.priceHistory365.slice(-days)
    if (stateMultiplier === 1) return sliced

    return sliced.map((pt) => ({
      ...pt,
      modalPrice: pt.modalPrice !== null ? Math.round((pt.modalPrice * stateMultiplier) / 5) * 5 : null,
      minPrice: pt.minPrice !== null ? Math.round((pt.minPrice * stateMultiplier) / 5) * 5 : null,
      maxPrice: pt.maxPrice !== null ? Math.round((pt.maxPrice * stateMultiplier) / 5) * 5 : null,
      forecastModal: pt.forecastModal
        ? Math.round((pt.forecastModal * stateMultiplier) / 5) * 5
        : undefined,
      forecastLow: pt.forecastLow
        ? Math.round((pt.forecastLow * stateMultiplier) / 5) * 5
        : undefined,
      forecastHigh: pt.forecastHigh
        ? Math.round((pt.forecastHigh * stateMultiplier) / 5) * 5
        : undefined,
    }))
  }, [backendConnected, overviewIntel, overviewForecast, commodity, dateRange, stateMultiplier, dataScope])

  const activeMandis = useMemo<ComputedMandi[]>(() => {
    if (backendConnected) {
      const mandiRows = Array.isArray(apiMandiComparisons) ? apiMandiComparisons : []
      if (mandiRows.length === 0) return []
      return mandiRows.map((m) => {
        const modalPrice = Math.round(m.latest_modal_price ?? 0)
        const minPrice = m.min_price !== null ? Math.round(m.min_price) : null
        const maxPrice = m.max_price !== null ? Math.round(m.max_price) : null
        const mspDeltaPct =
          commodity.msp !== null && modalPrice > 0
            ? Number((((modalPrice - commodity.msp) / commodity.msp) * 100).toFixed(1))
            : null

        return {
          id: m.apmc_code,
          name: m.mandi_name,
          apmcCode: m.apmc_code,
          district: m.district,
          state: m.state as Exclude<IndianState, 'ALL'>,
          distanceKm: m.distance_km ?? null,
          activeCommodities: [commodityId],
          priceFactor: {
            wheat: 1,
            soybean: 1,
            maize: 1,
            cotton: 1,
            chana: 1,
            tur: 1,
          },
          arrivalsShare: {
            wheat: 0.1,
            soybean: 0.1,
            maize: 0.1,
            cotton: 0.1,
            chana: 0.1,
            tur: 0.1,
          },
          mandiFeePct: m.mandi_fee_pct,
          hammaliPerQtl: m.hammali_per_qtl,
          activeBuyers: null,
          procurementDeskOpen: m.procurement_desk_open,
          gradeStandard: commodity.variety,
          moistureCutoffPct: commodity.moistureStandardPct,
          lastUpdated: m.latest_date ?? 'Historical',
          dayChangePct: 0,
          modalPrice,
          minPrice,
          maxPrice,
          arrivalsTonnes: m.latest_arrival_tonnes,
          mspDeltaPct,
          source: m.source,
          isHistorical: m.is_historical,
        }
      })
    }

    if (dataScope === 'genuine') {
      return []
    }

    return DEMO_MANDIS.filter((m) => {
      const hasCommodity = m.activeCommodities.includes(commodityId)
      const matchesState = stateFilter === 'ALL' || m.state === stateFilter
      return hasCommodity && matchesState
    })
      .map((m) => {
        const factor = m.priceFactor[commodityId] ?? 1
        const share = m.arrivalsShare[commodityId] ?? 0.05
        const baseModal = commodity.benchmarkModal ?? 0
        const baseArrivals = commodity.dailyArrivalsTonnes ?? 0
        const modalPrice = Math.round((baseModal * factor) / 5) * 5
        const spread = Math.round((modalPrice * (0.03 + commodity.volatilityIndex * 0.0005)) / 5) * 5
        const minPrice = modalPrice - spread
        const maxPrice = modalPrice + spread
        const arrivalsTonnes =
          baseArrivals > 0 ? Math.max(45, Math.round(baseArrivals * share)) : null
        const mspDeltaPct =
          commodity.msp !== null
            ? Number((((modalPrice - commodity.msp) / commodity.msp) * 100).toFixed(1))
            : null

        return {
          ...m,
          id: m.apmcCode,
          modalPrice,
          minPrice,
          maxPrice,
          arrivalsTonnes,
          mspDeltaPct,
          source: 'frontend_synthetic_demo',
          isHistorical: true,
        }
      })
      .sort((a, b) => b.modalPrice - a.modalPrice)
  }, [backendConnected, apiMandiComparisons, commodity, commodityId, stateFilter, dataScope])

  const availableDistricts = useMemo(() => {
    const set = new Set(activeMandis.map((m) => m.district).filter(Boolean))
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [activeMandis])

  const overviewObservations = Array.isArray(overviewIntel?.observations)
    ? overviewIntel.observations
    : []
  const overviewSourceName =
    overviewObservations[overviewObservations.length - 1]?.source ?? null

  const value: MarketContextValue = {
    commodityId,
    setCommodityId,
    dateRange,
    setDateRange,
    stateFilter,
    setStateFilter,
    districtFilter,
    setDistrictFilter,
    selectedMandiCode,
    setSelectedMandiCode,
    availableDistricts,
    language,
    setLanguage,
    dataScope,
    setDataScope,
    persona,
    setPersona,
    viewState,
    setViewState,
    refreshFeed,
    resetFilters,
    commodity,
    intelligence,
    filteredHistory,
    activeMandis,
    savedMandiIds,
    toggleSavedMandi,
    selectedSimulatorMandiId,
    setSelectedSimulatorMandiId,
    backendConnected,
    backendLoading,
    backendHealth,
    backendError,
    cedaStatus,
    dataQualityReport,
    commodityComparisons,
    overviewMetrics: overviewIntel?.metrics ?? null,
    overviewForecast,
    overviewSourceName,
    uploadGenuineCsv,
    triggerOfficialSync,
  }

  return <MarketContext.Provider value={value}>{children}</MarketContext.Provider>
}

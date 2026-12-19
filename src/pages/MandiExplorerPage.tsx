import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  AlertTriangle,
  Bot,
  Calculator,
  ChevronDown,
  ChevronUp,
  MapPin,
  Search,
  Sparkles,
  Star,
  TrendingUp,
} from 'lucide-react'
import { COMMODITY_LIST } from '@/data/commodities'
import type { CommodityId } from '@/data/types'
import { useMarket } from '@/context/useMarket'
import { apiClient, type ApiMarketPriceRow } from '@/lib/api'
import { CROP_NAMES_I18N, TRANSLATIONS } from '@/i18n/translations'
import { calculateMandiNetRealization } from '@/lib/marketCalculations'
import { ChartCard } from '@/components/shared/ChartCard'
import { InfoTooltip } from '@/components/shared/InfoTooltip'
import { EmptyStatePanel, ErrorStatePanel, LoadingPanel } from '@/components/shared/StateFeedback'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn, formatINR, formatNumberIN } from '@/lib/utils'

type SortKey = 'price_desc' | 'net_desc' | 'fee_asc'

export function MandiExplorerPage() {
  const navigate = useNavigate()
  const {
    commodity,
    commodityId,
    setCommodityId,
    districtFilter,
    setDistrictFilter,
    availableDistricts,
    activeMandis,
    savedMandiIds,
    toggleSavedMandi,
    setSelectedMandiCode,
    setSelectedSimulatorMandiId,
    viewState,
    dataScope,
    backendConnected,
    refreshFeed,
    language,
  } = useMarket()

  const t = TRANSLATIONS[language]
  const cropNames = CROP_NAMES_I18N[language]

  const [searchText, setSearchText] = useState('')
  const [sortBy, setSortBy] = useState<SortKey>('price_desc')
  const [showExpenses, setShowExpenses] = useState(false)
  const [quantityQtl, setQuantityQtl] = useState(50)
  const [transportPerQtl, setTransportPerQtl] = useState(45)
  const [handlingPerQtl, setHandlingPerQtl] = useState(20)

  // Real variety-level lot observations from /api/v1/prices
  const [varietySelection, setVarietySelection] = useState<{ crop: string; district: string; val: string }>({
    crop: commodityId,
    district: districtFilter,
    val: 'ALL',
  })
  const varietyFilter =
    varietySelection.crop === commodityId && varietySelection.district === districtFilter
      ? varietySelection.val
      : 'ALL'
  const setVarietyFilter = (val: string) =>
    setVarietySelection({ crop: commodityId, district: districtFilter, val })

  const [lotsState, setLotsState] = useState<{ key: string; rows: ApiMarketPriceRow[] }>({
    key: '',
    rows: [],
  })
  const lotsRequestKey = `${commodityId}|${districtFilter}|${dataScope}`

  useEffect(() => {
    if (!backendConnected) return
    let cancelled = false
    apiClient
      .getPrices({
        commodity: commodityId,
        district: districtFilter !== 'ALL' ? districtFilter : undefined,
        data_classification: dataScope,
        limit: 250,
      })
      .then((res) => {
        if (!cancelled) setLotsState({ key: lotsRequestKey, rows: Array.isArray(res?.items) ? res.items : [] })
      })
      .catch(() => {
        if (!cancelled) setLotsState({ key: lotsRequestKey, rows: [] })
      })
    return () => {
      cancelled = true
    }
  }, [backendConnected, commodityId, districtFilter, dataScope, lotsRequestKey])

  const loadingLots = backendConnected && lotsState.key !== lotsRequestKey
  const lotRows = useMemo(
    () => (backendConnected && lotsState.key === lotsRequestKey ? lotsState.rows : []),
    [backendConnected, lotsState, lotsRequestKey]
  )

  const availableVarieties = useMemo(() => {
    const set = new Set(lotRows.map((r) => r.variety).filter(Boolean))
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [lotRows])

  // If a variety filter is active, determine mandis observed in that variety and their latest modal quote
  const filteredVarietyMandis = useMemo(() => {
    if (varietyFilter === 'ALL') return null
    const map = new Map<string, ApiMarketPriceRow>()
    for (const row of lotRows) {
      if (row.variety !== varietyFilter) continue
      const existing = map.get(row.apmc_code)
      if (!existing || row.observation_date > existing.observation_date) {
        map.set(row.apmc_code, row)
      }
    }
    return map
  }, [varietyFilter, lotRows])

  const enrichedMandis = useMemo(() => {
    const q = searchText.trim().toLowerCase()
    return activeMandis
      .filter((m) => m.modalPrice > 0)
      .filter((m) => {
        if (districtFilter !== 'ALL' && m.district !== districtFilter) return false
        if (filteredVarietyMandis && !filteredVarietyMandis.has(m.apmcCode)) return false
        if (!q) return true
        return (
          m.name.toLowerCase().includes(q) ||
          m.district.toLowerCase().includes(q) ||
          m.apmcCode.toLowerCase().includes(q)
        )
      })
      .map((m) => {
        const varietyQuote = filteredVarietyMandis?.get(m.apmcCode)
        const modalPrice = varietyQuote ? Math.round(varietyQuote.modal_price) : m.modalPrice
        const minPrice = varietyQuote
          ? varietyQuote.min_price !== null
            ? Math.round(varietyQuote.min_price)
            : null
          : m.minPrice
        const maxPrice = varietyQuote
          ? varietyQuote.max_price !== null
            ? Math.round(varietyQuote.max_price)
            : null
          : m.maxPrice
        const obsDate = varietyQuote ? varietyQuote.observation_date : m.lastUpdated
        const realized = calculateMandiNetRealization({
          quantityQtl,
          sellingPricePerQtl: modalPrice,
          userTransportCostPerQtl: showExpenses ? transportPerQtl : 0,
          userHandlingCostPerQtl: showExpenses ? handlingPerQtl : 0,
          mandiFeePct: m.mandiFeePct,
        })
        return {
          ...m,
          modalPrice,
          minPrice,
          maxPrice,
          obsDate,
          varietyLabel: varietyQuote?.variety ?? m.gradeStandard,
          ...realized,
        }
      })
      .sort((a, b) => {
        if (sortBy === 'net_desc') return b.netRealization - a.netRealization
        if (sortBy === 'fee_asc') return a.mandiFeePct - b.mandiFeePct
        return b.modalPrice - a.modalPrice
      })
  }, [
    activeMandis,
    districtFilter,
    filteredVarietyMandis,
    searchText,
    quantityQtl,
    showExpenses,
    transportPerQtl,
    handlingPerQtl,
    sortBy,
  ])

  const topChartData = useMemo(
    () =>
      enrichedMandis.slice(0, 8).map((m) => ({
        name: m.name.length > 14 ? `${m.name.slice(0, 12)}…` : m.name,
        fullName: `${m.name} (${m.district})`,
        value: showExpenses ? m.netPerQtl : m.modalPrice,
      })),
    [enrichedMandis, showExpenses]
  )

  const filteredLots = useMemo(
    () =>
      lotRows
        .filter((r) => (varietyFilter === 'ALL' ? true : r.variety === varietyFilter))
        .slice(0, 20),
    [lotRows, varietyFilter]
  )

  return (
    <div className="space-y-6">
      {/* Explorer Filter Bar */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">{t.mandis.title}</CardTitle>
              <CardDescription>{t.mandis.subtitle}</CardDescription>
            </div>
            <Button
              variant={showExpenses ? 'default' : 'outline'}
              size="sm"
              onClick={() => setShowExpenses((v) => !v)}
              className="self-start sm:self-center"
            >
              <Calculator className="h-3.5 w-3.5" />
              {t.mandis.calcToggle}
              {showExpenses ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-1">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-ink-secondary">Crop</label>
              <Select value={commodityId} onValueChange={(v) => setCommodityId(v as CommodityId)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {COMMODITY_LIST.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {cropNames[c.id]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-ink-secondary">District</label>
              <Select value={districtFilter} onValueChange={setDistrictFilter}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">{t.overview.allDistricts}</SelectItem>
                  {availableDistricts.map((d) => (
                    <SelectItem key={d} value={d}>
                      {d}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-ink-secondary">Variety / Grade</label>
              <Select value={varietyFilter} onValueChange={setVarietyFilter}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">
                    All Varieties ({availableVarieties.length})
                  </SelectItem>
                  {availableVarieties.map((v) => (
                    <SelectItem key={v} value={v}>
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-ink-secondary">Search</label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
                <Input
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder={t.mandis.searchPlaceholder}
                  className="pl-8"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-ink-secondary">Sort By</label>
              <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortKey)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="price_desc">Highest Modal Price</SelectItem>
                  <SelectItem value="net_desc">Highest Est. Net Take-Home</SelectItem>
                  <SelectItem value="fee_asc">Lowest Market Fee</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Optional Expense Calculator Strip */}
          {showExpenses && (
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-canvas p-4 sm:grid-cols-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-ink-secondary">
                  Your Quantity (Quintals)
                </label>
                <Input
                  type="number"
                  min={1}
                  max={10000}
                  value={quantityQtl}
                  onChange={(e) => setQuantityQtl(Math.max(1, Number(e.target.value) || 1))}
                  className="bg-surface tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-medium text-ink-secondary">
                    Est. Transport (₹/Qtl)
                  </label>
                  <span className="text-[10px] text-amber-text font-medium">User Estimate</span>
                </div>
                <Input
                  type="number"
                  min={0}
                  value={transportPerQtl}
                  onChange={(e) => setTransportPerQtl(Math.max(0, Number(e.target.value) || 0))}
                  className="bg-surface tabular-nums"
                />
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-medium text-ink-secondary">
                    Est. Handling / Weighing (₹/Qtl)
                  </label>
                  <span className="text-[10px] text-amber-text font-medium">User Estimate</span>
                </div>
                <Input
                  type="number"
                  min={0}
                  value={handlingPerQtl}
                  onChange={(e) => setHandlingPerQtl(Math.max(0, Number(e.target.value) || 0))}
                  className="bg-surface tabular-nums"
                />
              </div>
            </div>
          )}

          {/* Variety / Grade Comparison Notice */}
          <div className="flex items-start gap-2 rounded-lg border border-border bg-canvas px-3.5 py-2.5 text-xs text-ink-secondary">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-text" />
            <span>{t.mandis.varietyWarning}</span>
          </div>
        </CardContent>
      </Card>

      {/* Top Mandis Bar Comparison Chart */}
      <ChartCard
        title={
          showExpenses
            ? `Estimated Net Take-Home per Quintal (${cropNames[commodityId]})`
            : `Top Recorded Mandi Modal Prices (${cropNames[commodityId]})`
        }
        description={
          showExpenses
            ? `After APMC fee and your entered ₹${transportPerQtl}/qtl transport + ₹${handlingPerQtl}/qtl handling estimates`
            : 'Highest latest modal quotes (₹/Quintal) across matching mandis'
        }
        viewState={viewState}
        isEmpty={topChartData.length === 0}
        onReset={() => {
          setDistrictFilter('ALL')
          setSearchText('')
          setVarietyFilter('ALL')
        }}
        onRetry={refreshFeed}
        heightClass="h-72"
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={topChartData} margin={{ top: 26, right: 16, left: 6, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
            <XAxis
              dataKey="name"
              tick={{ fontSize: 11, fill: '#64748B' }}
              tickLine={false}
              axisLine={{ stroke: '#E2E8F0' }}
            />
            <YAxis
              domain={['auto', 'auto']}
              tick={{ fontSize: 11, fill: '#64748B' }}
              tickLine={false}
              axisLine={false}
              width={56}
              tickFormatter={(v) => `₹${formatNumberIN(Number(v))}`}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#FFFFFF',
                borderColor: '#E2E8F0',
                borderRadius: '8px',
                fontSize: '12px',
              }}
              labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName ?? ''}
              formatter={(v) => [
                `${formatINR(Number(v))}/qtl`,
                showExpenses ? 'Est. Net / Qtl' : 'Modal Price',
              ]}
            />
            <Bar
              dataKey="value"
              fill="#047857"
              radius={[6, 6, 0, 0]}
              maxBarSize={48}
              isAnimationActive={false}
            >
              <LabelList
                dataKey="value"
                position="top"
                formatter={(v) => formatINR(Number(v))}
                style={{
                  fill: '#0F172A',
                  fontSize: 11,
                  fontWeight: 600,
                  fontVariantNumeric: 'tabular-nums',
                }}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>

      {/* Mandi Directory Table (Desktop) + Cards (Mobile) */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-1.5">
                Mandi Comparison Directory ({enrichedMandis.length})
                <InfoTooltip
                  text="Prices reflect each mandi's latest recorded observation date. Click Trend or Forecast to inspect market-level history."
                  label="Comparison table note"
                />
              </CardTitle>
              <CardDescription>
                {varietyFilter === 'ALL'
                  ? 'Showing latest reported mandi rates across all observed varieties'
                  : `Filtered strictly to variety: ${varietyFilter}`}
              </CardDescription>
            </div>
            {commodityId === 'soybean' && (
              <Badge variant="info" className="text-[11px]">
                <Sparkles className="mr-1 h-3 w-3" />
                Forecasting supported for Tier-1/2 Soybean mandis
              </Badge>
            )}
          </div>
        </CardHeader>

        <CardContent className="pt-0">
          {viewState === 'loading' ? (
            <LoadingPanel heightClass="h-64" rows={5} />
          ) : viewState === 'error' ? (
            <ErrorStatePanel onRetry={refreshFeed} className="h-64" />
          ) : enrichedMandis.length === 0 ? (
            <EmptyStatePanel
              title={`No matching ${commodity.name} mandis`}
              description="Clear the district, variety, or search filter to see all recorded APMCs."
              onAction={() => {
                setDistrictFilter('ALL')
                setVarietyFilter('ALL')
                setSearchText('')
              }}
              className="h-56"
            />
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[11px] font-medium text-ink-muted">
                      <th className="py-2.5 pr-3">Mandi & District</th>
                      <th className="py-2.5 px-3 text-right">Modal Price</th>
                      <th className="py-2.5 px-3 text-right">Min – Max</th>
                      {showExpenses && (
                        <th className="py-2.5 px-3 text-right">
                          Est. Take-Home ({quantityQtl} Qtl)
                        </th>
                      )}
                      <th className="py-2.5 px-3">Obs. Date</th>
                      <th className="py-2.5 px-3">Market Fee</th>
                      <th className="py-2.5 pl-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {enrichedMandis.slice(0, 40).map((m) => {
                      const isSaved = savedMandiIds.includes(m.id)
                      return (
                        <tr key={m.id} className="hover:bg-surface-muted/60 transition-colors">
                          <td className="py-3 pr-3">
                            <div className="flex items-start gap-2">
                              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" />
                              <div>
                                <div className="font-semibold text-ink">{m.name}</div>
                                <div className="text-[11px] text-ink-muted">
                                  {m.district}, {m.state} · <span className="font-mono">{m.apmcCode}</span>
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-right font-semibold text-ink tabular-nums">
                            {formatINR(m.modalPrice)}/qtl
                          </td>
                          <td className="py-3 px-3 text-right text-ink-secondary tabular-nums">
                            {m.minPrice !== null && m.maxPrice !== null
                              ? `${formatINR(m.minPrice)}–${formatINR(m.maxPrice)}`
                              : 'N/A'}
                          </td>
                          {showExpenses && (
                            <td className="py-3 px-3 text-right tabular-nums">
                              <div className="font-semibold text-brand">
                                {formatINR(m.netRealization)}
                              </div>
                              <div className="text-[10.5px] text-ink-muted">
                                {formatINR(m.netPerQtl)}/qtl net
                              </div>
                            </td>
                          )}
                          <td className="py-3 px-3 text-ink-secondary tabular-nums whitespace-nowrap">
                            {m.obsDate}
                          </td>
                          <td className="py-3 px-3 text-ink-secondary tabular-nums">
                            {m.mandiFeePct}%
                          </td>
                          <td className="py-3 pl-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => toggleSavedMandi(m.id)}
                                aria-label={isSaved ? 'Remove from saved' : 'Save mandi'}
                                className="rounded-md border border-border bg-surface p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
                              >
                                <Star
                                  className={cn(
                                    'h-3.5 w-3.5',
                                    isSaved ? 'fill-amber-text text-amber-text' : 'text-ink-muted'
                                  )}
                                />
                              </button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setSelectedMandiCode(m.apmcCode)
                                  navigate('/trends')
                                }}
                                className="h-7 px-2 text-[11px]"
                              >
                                <TrendingUp className="h-3 w-3" />
                                Trends
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setSelectedMandiCode(m.apmcCode)
                                  navigate('/advisor')
                                }}
                                className="h-7 px-2 text-[11px]"
                              >
                                <Bot className="h-3 w-3 text-brand" />
                                Advise
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setSelectedSimulatorMandiId(m.id)
                                  navigate('/simulator', {
                                    state: {
                                      quantityQtl,
                                      transportCostPerQtl: transportPerQtl,
                                      handlingCostPerQtl: handlingPerQtl,
                                    },
                                  })
                                }}
                                className="h-7 px-2 text-[11px]"
                              >
                                <Calculator className="h-3 w-3" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card Stack */}
              <div className="space-y-3 md:hidden">
                {enrichedMandis.slice(0, 25).map((m) => (
                  <div
                    key={m.id}
                    className="rounded-lg border border-border bg-canvas/70 p-4 space-y-3 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-semibold text-ink text-sm">{m.name}</div>
                        <div className="text-[11px] text-ink-muted">
                          {m.district} · Obs {m.obsDate}
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="text-base font-semibold text-brand">
                          {formatINR(m.modalPrice)}/qtl
                        </div>
                        <div className="text-[10.5px] text-ink-muted">
                          {m.minPrice !== null && m.maxPrice !== null
                            ? `${formatINR(m.minPrice)}–${formatINR(m.maxPrice)}`
                            : 'Min/Max N/A'}
                        </div>
                      </div>
                    </div>
                    {showExpenses && (
                      <div className="flex items-center justify-between border-t border-border pt-2 tabular-nums">
                        <span className="text-ink-muted">Est. Take-Home ({quantityQtl} Qtl)</span>
                        <span className="font-semibold text-ink">{formatINR(m.netRealization)}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-2 pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1 h-8 text-xs"
                        onClick={() => {
                          setSelectedMandiCode(m.apmcCode)
                          navigate('/trends')
                        }}
                      >
                        Price Trends
                      </Button>
                      <Button
                        size="sm"
                        className="flex-1 h-8 text-xs"
                        onClick={() => {
                          setSelectedMandiCode(m.apmcCode)
                          navigate('/advisor')
                        }}
                      >
                        Ask Advisor
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Variety & Grade Lot Records Breakdown */}
      {backendConnected && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle>Recorded Variety Observations ({cropNames[commodityId]})</CardTitle>
            <CardDescription>
              Direct historical quotes from /api/v1/prices preserving exact Variety & Observation Date
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            {loadingLots ? (
              <LoadingPanel heightClass="h-40" rows={3} />
            ) : filteredLots.length === 0 ? (
              <p className="py-6 text-center text-xs text-ink-muted">
                No variety-level observations matched this filter.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[11px] font-medium text-ink-muted">
                      <th className="py-2 pr-3">Obs. Date</th>
                      <th className="py-2 px-3">Mandi</th>
                      <th className="py-2 px-3">District</th>
                      <th className="py-2 px-3">Variety</th>
                      <th className="py-2 px-3 text-right">Min</th>
                      <th className="py-2 px-3 text-right">Modal</th>
                      <th className="py-2 pl-3 text-right">Max</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70 tabular-nums">
                    {filteredLots.map((r) => (
                      <tr key={`${r.apmc_code}-${r.observation_date}-${r.variety}-${r.id}`}>
                        <td className="py-2 pr-3 whitespace-nowrap text-ink-secondary">
                          {r.observation_date}
                        </td>
                        <td className="py-2 px-3 font-medium text-ink">{r.mandi}</td>
                        <td className="py-2 px-3 text-ink-secondary">{r.district}</td>
                        <td className="py-2 px-3">
                          <Badge variant="outline" className="text-[10.5px]">
                            {r.variety}
                          </Badge>
                        </td>
                        <td className="py-2 px-3 text-right text-ink-secondary">
                          {r.min_price !== null ? formatINR(r.min_price) : 'N/A'}
                        </td>
                        <td className="py-2 px-3 text-right font-semibold text-ink">
                          {formatINR(r.modal_price)}
                        </td>
                        <td className="py-2 pl-3 text-right text-ink-secondary">
                          {r.max_price !== null ? formatINR(r.max_price) : 'N/A'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}

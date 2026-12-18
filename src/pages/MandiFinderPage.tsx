import { useMemo, useRef, useState } from 'react'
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
  ArrowUpDown,
  Calculator,
  Download,
  MapPin,
  RefreshCw,
  Search,
  Star,
  Upload,
} from 'lucide-react'
import { COMMODITY_LIST } from '@/data/commodities'
import type { CommodityId } from '@/data/types'
import { useMarket } from '@/context/useMarket'
import { calculateMandiNetRealization } from '@/lib/marketCalculations'
import { ChartCard } from '@/components/shared/ChartCard'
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
import { cn, downloadCsv, formatINR, formatNumberIN } from '@/lib/utils'

type SortKey = 'net_desc' | 'price_desc' | 'distance_asc' | 'fee_asc'

export function MandiFinderPage() {
  const navigate = useNavigate()
  const {
    commodity,
    commodityId,
    setCommodityId,
    stateFilter,
    dataScope,
    setDataScope,
    activeMandis,
    savedMandiIds,
    toggleSavedMandi,
    setSelectedSimulatorMandiId,
    viewState,
    refreshFeed,
    resetFilters,
    backendConnected,
    cedaStatus,
    dataQualityReport,
    uploadGenuineCsv,
    triggerOfficialSync,
  } = useMarket()

  // Module A user inputs
  const [preferredDistrict, setPreferredDistrict] = useState<string>('ALL')
  const [quantityQtl, setQuantityQtl] = useState<number>(100)
  const [userTransportPerQtl, setUserTransportPerQtl] = useState<number>(50)
  const [userHandlingPerQtl, setUserHandlingPerQtl] = useState<number>(25)

  const [searchText, setSearchText] = useState('')
  const [sortBy, setSortBy] = useState<SortKey>('net_desc')
  const [onlyProcurementOpen, setOnlyProcurementOpen] = useState(false)
  const [onlySaved, setOnlySaved] = useState(false)

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [ingestionFeedback, setIngestionFeedback] = useState<string | null>(null)
  const [ingesting, setIngesting] = useState(false)

  // Only include mandis that have valid price data
  const validDataMandis = useMemo(
    () =>
      activeMandis.filter(
        (m) => Number.isFinite(m.modalPrice) && m.modalPrice > 0 && Boolean(m.lastUpdated)
      ),
    [activeMandis]
  )

  const availableDistricts = useMemo(() => {
    const set = new Set(validDataMandis.map((m) => m.district))
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [validDataMandis])

  const effectiveDistrict = useMemo(
    () =>
      preferredDistrict === 'ALL' || availableDistricts.includes(preferredDistrict)
        ? preferredDistrict
        : 'ALL',
    [preferredDistrict, availableDistricts]
  )

  const enrichedList = useMemo(() => {
    const q = searchText.trim().toLowerCase()
    const filtered = validDataMandis.filter((m) => {
      if (effectiveDistrict !== 'ALL' && m.district !== effectiveDistrict) return false
      if (onlyProcurementOpen && !m.procurementDeskOpen) return false
      if (onlySaved && !savedMandiIds.includes(m.id)) return false
      if (!q) return true
      return (
        m.name.toLowerCase().includes(q) ||
        m.district.toLowerCase().includes(q) ||
        m.state.toLowerCase().includes(q) ||
        m.apmcCode.toLowerCase().includes(q)
      )
    })

    const computed = filtered.map((m) => {
      const calc = calculateMandiNetRealization({
        quantityQtl,
        sellingPricePerQtl: m.modalPrice,
        userTransportCostPerQtl: userTransportPerQtl,
        userHandlingCostPerQtl: userHandlingPerQtl,
        mandiFeePct: m.mandiFeePct,
      })
      return {
        ...m,
        ...calc,
        matchesPreferredDistrict:
          effectiveDistrict !== 'ALL' && m.district === effectiveDistrict,
      }
    })

    return computed.sort((a, b) => {
      switch (sortBy) {
        case 'price_desc':
          return b.modalPrice - a.modalPrice
        case 'distance_asc':
          return (a.distanceKm ?? Number.MAX_SAFE_INTEGER) - (b.distanceKm ?? Number.MAX_SAFE_INTEGER)
        case 'fee_asc':
          return a.mandiFeePct - b.mandiFeePct
        case 'net_desc':
        default:
          return b.netRealization - a.netRealization
      }
    })
  }, [
    validDataMandis,
    effectiveDistrict,
    onlyProcurementOpen,
    onlySaved,
    savedMandiIds,
    searchText,
    quantityQtl,
    userTransportPerQtl,
    userHandlingPerQtl,
    sortBy,
  ])

  const spreadSummary = useMemo(() => {
    if (enrichedList.length === 0) {
      return { bestNet: 0, spread: 0, avgFee: 0 }
    }
    const nets = enrichedList.map((m) => m.netRealization)
    const prices = enrichedList.map((m) => m.modalPrice)
    const avgFee =
      enrichedList.reduce((acc, m) => acc + m.mandiFeePct, 0) / enrichedList.length
    return {
      bestNet: Math.max(...nets),
      spread: Math.max(...prices) - Math.min(...prices),
      avgFee: Number(avgFee.toFixed(2)),
    }
  }, [enrichedList])

  const resetLocalFilters = () => {
    setSearchText('')
    setPreferredDistrict('ALL')
    setOnlyProcurementOpen(false)
    setOnlySaved(false)
    setSortBy('net_desc')
    resetFilters()
  }

  const handleExportMandis = () => {
    downloadCsv(
      `krishinirnay-${commodity.id}-mandi-net-realization.csv`,
      [
        'Mandi Name',
        'APMC Code',
        'District',
        'State',
        'Modal Price (INR/Qtl)',
        'Quantity (Qtl)',
        'Gross Value (INR)',
        'User Transport Est (INR)',
        'User Handling Est (INR)',
        'Market Charges (INR)',
        'Estimated Expenses (INR)',
        'Estimated Net Realization (INR)',
        'Observation Date',
        'Data Source',
      ],
      enrichedList.map((m) => [
        m.name,
        m.apmcCode,
        m.district,
        m.state,
        m.modalPrice,
        quantityQtl,
        m.grossValue,
        m.transportCost,
        m.handlingCosts,
        m.marketCharges,
        m.totalExpenses,
        m.netRealization,
        m.lastUpdated,
        m.source ?? 'historical_agmarknet_csv_fallback',
      ])
    )
  }

  const handleCsvUpload = async (file: File | undefined) => {
    if (!file) return
    setIngesting(true)
    setIngestionFeedback(null)
    try {
      const res = await uploadGenuineCsv(file)
      setIngestionFeedback(
        `${res.import_filename ?? res.source_name} (${res.data_classification}): ${res.records_inserted} inserted, ${res.records_skipped_duplicate} duplicates skipped, ${res.records_failed} failed (${res.invalid_price_count} invalid prices, ${res.missing_arrival_count} null arrivals).`
      )
    } catch (err) {
      setIngestionFeedback(err instanceof Error ? err.message : 'CSV import failed.')
    } finally {
      setIngesting(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleDownloadQualityJson = () => {
    if (!dataQualityReport) return
    const blob = new Blob([JSON.stringify(dataQualityReport, null, 2)], {
      type: 'application/json;charset=utf-8;',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.setAttribute('download', 'krishinirnay-data-quality-report.json')
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  const handleSyncOfficial = async () => {
    setIngesting(true)
    setIngestionFeedback(null)
    try {
      const res = await triggerOfficialSync(false)
      setIngestionFeedback(res.detail)
    } catch (err) {
      setIngestionFeedback(err instanceof Error ? err.message : 'Official sync check failed.')
    } finally {
      setIngesting(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Module A Interactive Inputs Card */}
      <Card>
        <CardHeader className="pb-3">
          <div>
            <CardTitle>Mandi Net Realization Planner</CardTitle>
            <CardDescription>
              Only markets with verified price data are shown · Net Realization = (Qty × Modal) − Transport − Market Charges − Handling
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-0">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {/* Commodity */}
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-ink-secondary">Commodity</label>
              <Select
                value={commodityId}
                onValueChange={(v) => setCommodityId(v as CommodityId)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {COMMODITY_LIST.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name} ({c.season})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Current / Preferred District */}
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-ink-secondary">
                Current / Preferred District
              </label>
              <Select value={effectiveDistrict} onValueChange={setPreferredDistrict}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">All Available Districts</SelectItem>
                  {availableDistricts.map((dist) => (
                    <SelectItem key={dist} value={dist}>
                      {dist}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Quantity */}
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-ink-secondary">
                Quantity (Quintals)
              </label>
              <Input
                type="number"
                min={1}
                max={100000}
                value={quantityQtl}
                onChange={(e) => setQuantityQtl(Math.max(1, Number(e.target.value) || 1))}
                className="tabular-nums"
              />
            </div>

            {/* User-Entered Transport Cost */}
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-1">
                <label className="text-[11px] font-medium text-ink-secondary">
                  Transport (₹/Qtl)
                </label>
                <span className="rounded bg-amber-soft px-1.5 py-0.5 text-[9.5px] font-medium text-amber-text border border-amber-border">
                  User Estimate
                </span>
              </div>
              <Input
                type="number"
                min={0}
                max={5000}
                value={userTransportPerQtl}
                onChange={(e) => setUserTransportPerQtl(Math.max(0, Number(e.target.value) || 0))}
                className="tabular-nums"
              />
            </div>

            {/* User-Entered Handling Cost */}
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-1">
                <label className="text-[11px] font-medium text-ink-secondary">
                  Handling (₹/Qtl)
                </label>
                <span className="rounded bg-amber-soft px-1.5 py-0.5 text-[9.5px] font-medium text-amber-text border border-amber-border">
                  User Estimate
                </span>
              </div>
              <Input
                type="number"
                min={0}
                max={2000}
                value={userHandlingPerQtl}
                onChange={(e) => setUserHandlingPerQtl(Math.max(0, Number(e.target.value) || 0))}
                className="tabular-nums"
              />
            </div>
          </div>

          {/* Search, Filters & Actions */}
          <div className="flex flex-col gap-3 border-t border-border pt-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <Input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Search APMC mandi, district, or code..."
                className="pl-9"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant={onlyProcurementOpen ? 'default' : 'outline'}
                size="sm"
                onClick={() => setOnlyProcurementOpen((v) => !v)}
              >
                MSP Desk Open
              </Button>
              <Button
                variant={onlySaved ? 'default' : 'outline'}
                size="sm"
                onClick={() => setOnlySaved((v) => !v)}
              >
                <Star className={cn('h-3.5 w-3.5', onlySaved && 'fill-white')} />
                Watchlist ({savedMandiIds.length})
              </Button>

              <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortKey)}>
                <SelectTrigger className="w-[195px]" aria-label="Sort mandis">
                  <div className="flex items-center gap-1.5">
                    <ArrowUpDown className="h-3.5 w-3.5 text-ink-muted" />
                    <SelectValue />
                  </div>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="net_desc">Highest Net Realization</SelectItem>
                  <SelectItem value="price_desc">Highest Modal Price</SelectItem>
                  <SelectItem value="distance_asc">Nearest Distance</SelectItem>
                  <SelectItem value="fee_asc">Lowest Market Fee</SelectItem>
                </SelectContent>
              </Select>

              <Button
                variant="outline"
                size="sm"
                onClick={handleExportMandis}
                disabled={enrichedList.length === 0 || viewState !== 'ready'}
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </Button>

              <input
                ref={fileInputRef}
                type="file"
                accept=".csv"
                className="hidden"
                onChange={(e) => handleCsvUpload(e.target.files?.[0])}
              />
              <Button
                variant="outline"
                size="sm"
                disabled={!backendConnected || ingesting}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" />
                Import CSV
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={!backendConnected || ingesting}
                onClick={handleSyncOfficial}
              >
                <RefreshCw className={cn('h-3.5 w-3.5', ingesting && 'animate-spin')} />
                Sync Feed
              </Button>
            </div>
          </div>

          {ingestionFeedback && (
            <div className="rounded-lg border border-brand-border bg-brand-soft/60 px-3 py-2 text-xs text-ink">
              {ingestionFeedback}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-ink-muted">
            <span>
              Valid markets shown: <strong className="text-ink tabular-nums">{enrichedList.length}</strong>{' '}
              ({stateFilter === 'ALL' ? 'All India' : stateFilter})
            </span>
            <span>
              Best Est. Net Realization:{' '}
              <strong className="text-brand tabular-nums">
                {formatINR(spreadSummary.bestNet)}
              </strong>{' '}
              for {formatNumberIN(quantityQtl)} Qtl
            </span>
            <span>
              Modal Price Spread:{' '}
              <strong className="text-ink tabular-nums">{formatINR(spreadSummary.spread)}/qtl</strong>
            </span>
            <span>
              Avg APMC Fee: <strong className="text-ink tabular-nums">{spreadSummary.avgFee}%</strong>
            </span>
          </div>
        </CardContent>
      </Card>

      {/* Net Realization Comparison Chart */}
      <ChartCard
        title={`Estimated Net Realization by Mandi (${commodity.name} · ${formatNumberIN(quantityQtl)} Qtl)`}
        description="Compares Net Realization (₹) after APMC market charges and user-entered transport & handling estimates"
        viewState={viewState}
        isEmpty={enrichedList.length === 0}
        emptyTitle="No mandis with valid price data match your filters"
        emptyDescription="Clear the district/search filters or reset to view all available APMC markets."
        onReset={resetLocalFilters}
        onRetry={refreshFeed}
        heightClass="h-72"
      >
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={enrichedList.slice(0, 10)}
            margin={{ top: 26, right: 16, left: 6, bottom: 0 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
            <XAxis
              dataKey="district"
              tick={{ fontSize: 11, fill: '#64748B' }}
              tickLine={false}
              axisLine={{ stroke: '#E2E8F0' }}
            />
            <YAxis
              domain={['auto', 'auto']}
              tick={{ fontSize: 11, fill: '#64748B' }}
              tickLine={false}
              axisLine={false}
              width={66}
              tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
            />
            <Tooltip
              contentStyle={{
                backgroundColor: '#FFFFFF',
                borderColor: '#E2E8F0',
                borderRadius: '8px',
                fontSize: '12px',
              }}
              formatter={(v) => [formatINR(Number(v)), 'Est. Net Realization']}
            />
            <Bar
              dataKey="netRealization"
              fill="#047857"
              radius={[6, 6, 0, 0]}
              maxBarSize={48}
              isAnimationActive={false}
            >
              <LabelList
                dataKey="netRealization"
                position="top"
                formatter={(v) => formatINR(Number(v))}
                style={{
                  fill: '#0F172A',
                  fontSize: 10.5,
                  fontWeight: 600,
                  fontVariantNumeric: 'tabular-nums',
                }}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>

      {/* Valid Mandi Directory Table */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle>Mandi Net Realization Comparison</CardTitle>
          <CardDescription>
            Displaying only mandis with verified modal price observations · Click Simulate to carry costs into Decision Simulator
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          {viewState === 'loading' ? (
            <LoadingPanel heightClass="h-64" rows={5} />
          ) : viewState === 'error' ? (
            <ErrorStatePanel onRetry={refreshFeed} className="h-64" />
          ) : viewState === 'empty' || enrichedList.length === 0 ? (
            <div className="space-y-3">
              <EmptyStatePanel
                title={
                  dataScope === 'genuine' && validDataMandis.length === 0
                    ? `No Genuine ${commodity.name} Mandi Records Found`
                    : 'No valid mandis match your criteria'
                }
                description={
                  dataScope === 'genuine' && validDataMandis.length === 0
                    ? 'Synthetic demonstration data is strictly isolated. Upload a genuine AGMARKNET/CEDA CSV file above or switch to Synthetic Demo Data for UI preview.'
                    : 'Adjust your district, search text, or state filter to view markets with valid price records.'
                }
                onAction={
                  dataScope === 'genuine' && validDataMandis.length === 0
                    ? () => setDataScope('synthetic_demo')
                    : resetLocalFilters
                }
                actionLabel={
                  dataScope === 'genuine' && validDataMandis.length === 0
                    ? 'Preview Synthetic Demo Data'
                    : 'Reset Filters'
                }
                className="h-64"
              />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-[11px] font-medium text-ink-muted">
                    <th className="py-2.5 pr-3">Mandi Name</th>
                    <th className="py-2.5 px-3 text-right">Modal Price</th>
                    <th className="py-2.5 px-3 text-right">
                      Est. Expenses{' '}
                      <span className="font-normal text-amber-text">(incl. user est.)</span>
                    </th>
                    <th className="py-2.5 px-3 text-right">Est. Net Realization</th>
                    <th className="py-2.5 px-3">Obs. Date</th>
                    <th className="py-2.5 px-3">Data Source</th>
                    <th className="py-2.5 pl-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {enrichedList.map((m) => {
                    const isSaved = savedMandiIds.includes(m.id)
                    return (
                      <tr
                        key={m.id}
                        className={cn(
                          'hover:bg-surface-muted/60 transition-colors',
                          m.matchesPreferredDistrict && 'bg-brand-soft/45'
                        )}
                      >
                        <td className="py-3 pr-3">
                          <div className="flex items-start gap-2">
                            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" />
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-ink">{m.name}</span>
                                {m.matchesPreferredDistrict && (
                                  <Badge variant="brand" className="text-[10px] py-0 px-1.5">
                                    Preferred District
                                  </Badge>
                                )}
                              </div>
                              <div className="text-[11px] text-ink-muted">
                                {m.district}, {m.state} ·{' '}
                                <span className="font-mono">{m.apmcCode}</span> ·{' '}
                                {m.distanceKm !== null ? `${m.distanceKm} km` : 'Dist. N/A'}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-semibold text-ink tabular-nums">
                          {formatINR(m.modalPrice)}/qtl
                          <div className="text-[10.5px] font-normal text-ink-muted">
                            {m.minPrice !== null && m.maxPrice !== null
                              ? `${formatINR(m.minPrice)}–${formatINR(m.maxPrice)}`
                              : 'Min/Max N/A'}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums">
                          <div className="font-medium text-danger-text">
                            -{formatINR(m.totalExpenses)}
                          </div>
                          <div className="text-[10.5px] text-ink-muted">
                            Fee {formatINR(m.marketCharges)} ({m.mandiFeePct}%) + User Tr/Hd{' '}
                            {formatINR(m.transportCost + m.handlingCosts)}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right tabular-nums">
                          <div className="text-sm font-semibold text-brand">
                            {formatINR(m.netRealization)}
                          </div>
                          <div className="text-[10.5px] text-ink-muted">
                            {formatINR(m.netPerQtl)}/qtl net
                          </div>
                        </td>
                        <td className="py-3 px-3 text-ink-secondary tabular-nums whitespace-nowrap">
                          {m.lastUpdated}
                        </td>
                        <td className="py-3 px-3">
                          <div className="text-[11px] font-medium text-ink-secondary truncate max-w-[170px]">
                            {m.source ?? 'historical_agmarknet_csv_fallback'}
                          </div>
                          <div className="text-[10px] text-ink-muted">
                            {m.isHistorical !== false ? 'Historical record' : 'Live feed'}
                          </div>
                        </td>
                        <td className="py-3 pl-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => toggleSavedMandi(m.id)}
                              aria-label={isSaved ? 'Remove from watchlist' : 'Add to watchlist'}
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
                                setSelectedSimulatorMandiId(m.id)
                                navigate('/simulator', {
                                  state: {
                                    quantityQtl,
                                    transportCostPerQtl: userTransportPerQtl,
                                    handlingCostPerQtl: userHandlingPerQtl,
                                  },
                                })
                              }}
                              className="h-7 px-2 text-[11px]"
                            >
                              <Calculator className="h-3 w-3" />
                              Simulate
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Data Quality & CEDA API Provenance Summary */}
      {backendConnected && (dataQualityReport || cedaStatus) && (
        <Card>
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between pb-3">
            <div>
              <CardTitle>Data Quality & CEDA Source Provenance</CardTitle>
              <CardDescription>
                Live database audit separating Genuine AGMARKNET/CEDA records from Synthetic Demo rows
              </CardDescription>
            </div>
            {dataQualityReport && (
              <Button variant="outline" size="sm" onClick={handleDownloadQualityJson}>
                <Download className="h-3.5 w-3.5" />
                Download Quality Report (JSON)
              </Button>
            )}
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 pt-0 text-xs">
            <div className="rounded-lg border border-border bg-canvas p-3">
              <div className="text-[10.5px] text-ink-muted">CEDA API Status</div>
              <div className="mt-0.5 font-semibold text-ink">
                {cedaStatus?.status ?? 'credentials_missing'}
              </div>
              <div className="mt-0.5 text-[10.5px] text-ink-muted line-clamp-2">
                {cedaStatus?.detail}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-canvas p-3">
              <div className="text-[10.5px] text-ink-muted">Genuine vs Synthetic Records</div>
              <div className="mt-0.5 font-semibold text-ink tabular-nums">
                <span className="text-brand">{dataQualityReport?.genuine_records_count ?? 0}</span>{' '}
                genuine /{' '}
                <span className="text-amber-text">
                  {dataQualityReport?.synthetic_demo_records_count ?? 0}
                </span>{' '}
                demo
              </div>
              <div className="mt-0.5 text-[10.5px] text-ink-muted">
                Total DB rows: {dataQualityReport?.total_price_records ?? 0}
              </div>
            </div>

            <div className="rounded-lg border border-border bg-canvas p-3">
              <div className="text-[10.5px] text-ink-muted">Missing Arrivals (NULL Preserved)</div>
              <div className="mt-0.5 font-semibold text-ink tabular-nums">
                {dataQualityReport?.missing_arrival_count ?? 0} rows (
                {dataQualityReport?.missing_arrival_pct ?? 0}%)
              </div>
              <div className="mt-0.5 text-[10.5px] text-ink-muted">
                Missing min/max: {dataQualityReport?.missing_min_price_pct ?? 0}% /{' '}
                {dataQualityReport?.missing_max_price_pct ?? 0}%
              </div>
            </div>

            <div className="rounded-lg border border-border bg-canvas p-3">
              <div className="text-[10.5px] text-ink-muted">Ingestion Hygiene</div>
              <div className="mt-0.5 font-semibold text-ink tabular-nums">
                {dataQualityReport?.total_duplicates_skipped ?? 0} duplicates skipped
              </div>
              <div className="mt-0.5 text-[10.5px] text-ink-muted tabular-nums">
                Invalid rejected: {dataQualityReport?.total_invalid_records ?? 0}
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

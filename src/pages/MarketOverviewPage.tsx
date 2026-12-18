import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Bot,
  Calculator,
  Download,
  IndianRupee,
  Package,
  Scale,
  Star,
  Upload,
} from 'lucide-react'
import { COMMODITY_LIST } from '@/data/commodities'
import { useMarket } from '@/context/useMarket'
import { StatCard } from '@/components/shared/StatCard'
import { ChartCard } from '@/components/shared/ChartCard'
import { SignalBadge } from '@/components/shared/SignalBadge'
import { EmptyStatePanel, ErrorStatePanel, LoadingPanel } from '@/components/shared/StateFeedback'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { cn, downloadCsv, formatINR, formatNumberIN } from '@/lib/utils'

export function MarketOverviewPage() {
  const navigate = useNavigate()
  const {
    commodity,
    commodityId,
    setCommodityId,
    dateRange,
    stateFilter,
    dataScope,
    setDataScope,
    persona,
    viewState,
    resetFilters,
    refreshFeed,
    filteredHistory,
    activeMandis,
    savedMandiIds,
    toggleSavedMandi,
    setSelectedSimulatorMandiId,
    backendConnected,
    commodityComparisons,
    overviewMetrics,
    overviewForecast,
    overviewSourceName,
  } = useMarket()

  const [bandMode, setBandMode] = useState<'range' | 'forecast'>('range')

  const historicalOnly = useMemo(
    () => filteredHistory.filter((pt) => !pt.isForecast && pt.modalPrice !== null),
    [filteredHistory]
  )

  const chartSeries = useMemo(
    () => (bandMode === 'range' ? historicalOnly : filteredHistory),
    [bandMode, historicalOnly, filteredHistory]
  )

  const latestPoint = historicalOnly[historicalOnly.length - 1]
  const showOfflineOrEmpty = dataScope === 'genuine' && historicalOnly.length === 0

  const currentModal = showOfflineOrEmpty
    ? null
    : (backendConnected ? overviewMetrics?.latest_modal_price : null) ??
      latestPoint?.modalPrice ??
      commodity.benchmarkModal
  const mspSpread =
    commodity.msp !== null && currentModal !== null ? currentModal - commodity.msp : null
  const mspSpreadPct =
    commodity.msp !== null && mspSpread !== null ? (mspSpread / commodity.msp) * 100 : null

  const periodStats = useMemo(() => {
    if (historicalOnly.length === 0) return { low: 0, high: 0, avgArrivals: null as number | null }
    let low = Infinity
    let high = -Infinity
    let arrivalSum = 0
    let arrivalCount = 0
    for (const pt of historicalOnly) {
      if (pt.minPrice !== null && pt.minPrice < low) low = pt.minPrice
      if (pt.maxPrice !== null && pt.maxPrice > high) high = pt.maxPrice
      if (pt.arrivalsTonnes !== null) {
        arrivalSum += pt.arrivalsTonnes
        arrivalCount += 1
      }
    }
    return {
      low: low === Infinity ? 0 : low,
      high: high === -Infinity ? 0 : high,
      avgArrivals: arrivalCount > 0 ? Math.round(arrivalSum / arrivalCount) : null,
    }
  }, [historicalOnly])

  const personaHeadline = useMemo(() => {
    if (persona === 'Farmer') {
      if (dataScope === 'genuine') {
        if (mspSpread !== null) {
          return mspSpread >= 0
            ? 'Genuine modal price is above statutory MSP; compare net mandi realization and holding costs in Decision Simulator.'
            : 'Genuine modal price is below statutory MSP; check procurement desk availability or compare staggered selling scenarios.'
        }
        return 'Review verified mandi prices and spatial spreads across Maharashtra APMC hubs before dispatch.'
      }
      return commodity.signal === 'Accumulate / Hold'
        ? 'Storage economics favor holding Grade-A lots for 30–45 days rather than selling into harvest pressure.'
        : commodity.signal === 'Sell at Spot'
          ? 'Current spot premiums exceed seasonal norms; staggered liquidation minimizes shrinkage risk.'
          : 'Split lot sales across high-depth mandis while monitoring NAFED/FCI procurement schedules.'
    }
    if (persona === 'Trader') {
      return `Inter-mandi spatial spreads reach ₹${
        activeMandis.length >= 2
          ? activeMandis[0].modalPrice - activeMandis[activeMandis.length - 1].modalPrice
          : 0
      }/qtl across active hubs (arrival tonnage not present in AGMARKNET source).`
    }
    return `${
      activeMandis.filter((m) => m.procurementDeskOpen).length
    } procurement desk flags matched in directory; moisture cutoff ${commodity.moistureStandardPct}% FAQ.`
  }, [persona, commodity, activeMandis, dataScope, mspSpread])

  const handleExportPriceCsv = () => {
    downloadCsv(
      `krishinirnay-${commodity.id}-${dateRange}-prices.csv`,
      ['Date', 'Type', 'Modal Price (INR/Qtl)', 'Min Price (INR/Qtl)', 'Max Price (INR/Qtl)', 'Forecast Modal (INR/Qtl)', 'MSP (INR/Qtl)', 'Arrivals (Tonnes)'],
      chartSeries.map((pt) => [
        pt.date,
        pt.isForecast ? 'Forecast' : 'Observed',
        pt.modalPrice ?? '',
        pt.minPrice ?? '',
        pt.maxPrice ?? '',
        pt.forecastModal ?? '',
        pt.msp ?? 'N/A',
        pt.arrivalsTonnes ?? '',
      ])
    )
  }

  return (
    <div className="space-y-6">
      {/* Slim Top Data Notice Banner */}
      {dataScope === 'synthetic_demo' ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-border bg-amber-soft/60 px-4 py-2 text-xs text-ink">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-text" />
            <span className="truncate">
              <strong>Synthetic Demo Mode:</strong> Illustrative data only — excluded from XGBoost forecasting and AI Advisor.
            </span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setDataScope('genuine')}
            className="h-7 px-2.5 text-[11px] bg-surface shrink-0"
          >
            Switch to Genuine
          </Button>
        </div>
      ) : (
        showOfflineOrEmpty && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-4 py-2 text-xs text-ink">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-text" />
              <span className="truncate">
                <strong>No Genuine Observations:</strong> Import an AGMARKNET CSV in Mandi Finder or preview Demo mode.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button size="sm" onClick={() => navigate('/mandis')} className="h-7 px-2.5 text-[11px]">
                <Upload className="h-3 w-3" />
                Import CSV
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setDataScope('synthetic_demo')}
                className="h-7 px-2.5 text-[11px]"
              >
                Preview Demo
              </Button>
            </div>
          </div>
        )
      )}

      {/* Executive Context Ribbon */}
      <Card className="border-border bg-surface">
        <CardContent className="flex flex-col gap-4 p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-base font-semibold text-ink">
                {commodity.name} — {commodity.variety}
              </h2>
              <span className="text-xs font-medium text-ink-muted">
                {commodity.season} ·{' '}
                {dataScope === 'synthetic_demo'
                  ? 'Demo Series'
                  : commodity.id === 'soybean'
                    ? 'XGBoost Next-Obs Ready'
                    : 'Historical Analytics'}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-ink-secondary">
              <span className="font-medium text-ink">{persona} Desk Note:</span> {personaHeadline}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button variant="outline" size="sm" onClick={() => navigate('/advisor')}>
              <Bot className="h-3.5 w-3.5 text-brand" />
              Ask AI Advisor
            </Button>
            <Button size="sm" onClick={() => navigate('/simulator')}>
              <Calculator className="h-3.5 w-3.5" />
              Simulate Hold vs Sell
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={`Modal Spot Price (${stateFilter === 'ALL' ? 'All India' : stateFilter})`}
          value={currentModal !== null ? `${formatINR(currentModal)}/qtl` : 'Unavailable'}
          deltaPct={
            showOfflineOrEmpty
              ? undefined
              : backendConnected
                ? (overviewMetrics?.change_1d_pct ?? undefined)
                : commodity.dayChangePct
          }
          deltaLabel={
            showOfflineOrEmpty
              ? 'No genuine data'
              : overviewMetrics?.latest_date
                ? `as of ${overviewMetrics.latest_date}`
                : 'vs yesterday'
          }
          subtext={
            currentModal !== null
              ? `Range: ${formatINR(
                  (backendConnected ? overviewMetrics?.latest_min_price : null) ??
                    latestPoint?.minPrice ??
                    currentModal - 90
                )} – ${formatINR(
                  (backendConnected ? overviewMetrics?.latest_max_price : null) ??
                    latestPoint?.maxPrice ??
                    currentModal + 90
                )}`
              : 'Import genuine CSV or switch to Demo mode'
          }
          icon={<IndianRupee className="h-4 w-4" />}
          viewState={viewState}
        />

        <StatCard
          label={commodity.msp !== null ? commodity.mspLabel : 'Benchmark Intervention'}
          value={commodity.msp !== null ? `${formatINR(commodity.msp)}/qtl` : 'No Statutory MSP'}
          deltaPct={mspSpreadPct !== null ? Number(mspSpreadPct.toFixed(1)) : undefined}
          deltaLabel={mspSpread !== null ? (mspSpread >= 0 ? 'above MSP' : 'below MSP') : undefined}
          subtext={
            mspSpread !== null
              ? `Spread: ${mspSpread >= 0 ? '+' : ''}${formatINR(mspSpread)}/qtl`
              : showOfflineOrEmpty
                ? 'Awaiting genuine spot prices'
                : 'High seasonal perishability regime'
          }
          icon={<Scale className="h-4 w-4" />}
          viewState={viewState}
        />

        <StatCard
          label={
            latestPoint?.arrivalsTonnes !== null && latestPoint?.arrivalsTonnes !== undefined
              ? 'Daily Mandi Arrivals'
              : 'Period Quote Spread (Max − Min)'
          }
          value={
            latestPoint?.arrivalsTonnes !== null && latestPoint?.arrivalsTonnes !== undefined
              ? `${formatNumberIN(latestPoint.arrivalsTonnes)} t`
              : periodStats.high > 0 && periodStats.low > 0
                ? formatINR(periodStats.high - periodStats.low)
                : 'Not Reported'
          }
          deltaPct={
            showOfflineOrEmpty || backendConnected ? undefined : commodity.arrivalsChangePct
          }
          deltaLabel={
            latestPoint?.arrivalsTonnes != null
              ? backendConnected
                ? 'Reported arrivals'
                : 'WoW volume (Demo)'
              : 'Arrivals N/A in source'
          }
          invertDeltaColor
          subtext={
            periodStats.avgArrivals !== null
              ? `${dateRange} avg: ${formatNumberIN(periodStats.avgArrivals)} t/day`
              : 'AGMARKNET source has no arrival volume (NULL preserved)'
          }
          icon={<Package className="h-4 w-4" />}
          viewState={viewState}
        />

        <StatCard
          label={`${dateRange} Volatility & Range`}
          value={
            showOfflineOrEmpty
              ? '—'
              : backendConnected
                ? overviewMetrics?.daily_return_std_pct != null
                  ? `${overviewMetrics.daily_return_std_pct.toFixed(2)}% std`
                  : '—'
                : `${commodity.volatilityIndex}/100`
          }
          subtext={
            showOfflineOrEmpty
              ? 'No genuine observations'
              : `${formatINR(
                  (backendConnected ? overviewMetrics?.period_min_price : null) ?? periodStats.low
                )} – ${formatINR(
                  (backendConnected ? overviewMetrics?.period_max_price : null) ?? periodStats.high
                )} (${dateRange} low/high)`
          }
          deltaPct={
            showOfflineOrEmpty
              ? undefined
              : backendConnected
                ? (overviewMetrics?.change_7d_pct ?? undefined)
                : commodity.weekChangePct
          }
          deltaLabel={showOfflineOrEmpty ? undefined : '7D change'}
          icon={<Activity className="h-4 w-4" />}
          viewState={viewState}
        />
      </div>

      {/* Primary Charts */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <ChartCard
          className="xl:col-span-8"
          title={`Modal Price Trajectory vs. ${commodity.msp ? 'MSP Benchmark' : 'Historical Band'}`}
          description={`${dateRange} daily APMC modal quotes (₹/Quintal) · ${stateFilter === 'ALL' ? 'National weighted index' : stateFilter}`}
          viewState={viewState}
          isEmpty={filteredHistory.length === 0}
          onReset={resetFilters}
          onRetry={refreshFeed}
          heightClass="h-80"
          action={
            <div className="flex items-center gap-1.5">
              <div className="inline-flex rounded-lg border border-border bg-surface-muted p-0.5">
                <button
                  type="button"
                  onClick={() => setBandMode('range')}
                  className={cn(
                    'rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                    bandMode === 'range' ? 'bg-surface text-ink shadow-2xs' : 'text-ink-muted hover:text-ink'
                  )}
                >
                  Min–Max Band
                </button>
                <button
                  type="button"
                  onClick={() => setBandMode('forecast')}
                  className={cn(
                    'rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                    bandMode === 'forecast' ? 'bg-surface text-ink shadow-2xs' : 'text-ink-muted hover:text-ink'
                  )}
                >
                  Next-Obs (1–7d)
                </button>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportPriceCsv}
                disabled={viewState !== 'ready'}
                title="Download price series CSV"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">CSV</span>
              </Button>
            </div>
          }
          footer={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-brand" />
                  Modal Price (₹/Qtl)
                </span>
                {commodity.msp !== null && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-0.5 w-3 border-t-2 border-dashed border-amber-text" />
                    MSP ({formatINR(commodity.msp)})
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-xs bg-brand/20 border border-brand/40" />
                  {bandMode === 'range'
                    ? 'Intraday Min–Max Spread'
                    : overviewForecast?.evaluation.uncertainty_estimated
                      ? '7D Recursive Projection & Empirical 80% OOS Band'
                      : '7D Persistence Baseline'}
                </span>
              </div>
              <span>
                Source: {backendConnected ? (overviewSourceName ?? 'SQL Market Feed') : 'Offline Demo Series'}
              </span>
            </div>
          }
        >
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartSeries} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="modalFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#047857" stopOpacity={0.16} />
                  <stop offset="100%" stopColor="#047857" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: '#64748B' }}
                tickLine={false}
                axisLine={{ stroke: '#E2E8F0' }}
                minTickGap={26}
              />
              <YAxis
                domain={['auto', 'auto']}
                tick={{ fontSize: 11, fill: '#64748B' }}
                tickLine={false}
                axisLine={false}
                width={58}
                tickFormatter={(v) => `₹${formatNumberIN(Number(v))}`}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  borderColor: '#E2E8F0',
                  borderRadius: '8px',
                  fontSize: '12px',
                  boxShadow: '0 4px 12px rgba(15,23,42,0.06)',
                }}
                formatter={(value, name) => {
                  const labels: Record<string, string> = {
                    modalPrice: 'Modal Price',
                    maxPrice: 'Max Quote',
                    minPrice: 'Min Quote',
                    forecastHigh: 'Forecast Upper',
                    forecastLow: 'Forecast Lower',
                    forecastModal: 'Model Trajectory',
                  }
                  return [`${formatINR(Number(value))}/qtl`, labels[String(name)] ?? String(name)]
                }}
              />
              {bandMode === 'range' ? (
                <>
                  <Area
                    type="monotone"
                    dataKey="maxPrice"
                    stroke="none"
                    fill="#047857"
                    fillOpacity={0.07}
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="minPrice"
                    stroke="none"
                    fill="#FFFFFF"
                    fillOpacity={0.92}
                    isAnimationActive={false}
                  />
                </>
              ) : (
                <>
                  <Area
                    type="monotone"
                    dataKey="forecastHigh"
                    stroke="none"
                    fill="#92400E"
                    fillOpacity={0.1}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="forecastModal"
                    stroke="#92400E"
                    strokeWidth={1.75}
                    strokeDasharray="4 3"
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="forecastLow"
                    stroke="none"
                    fill="#FFFFFF"
                    fillOpacity={0.85}
                    isAnimationActive={false}
                  />
                </>
              )}

              <Area
                type="monotone"
                dataKey="modalPrice"
                stroke="#047857"
                strokeWidth={2.2}
                fill="url(#modalFill)"
                activeDot={{ r: 4, fill: '#047857', stroke: '#FFFFFF', strokeWidth: 2 }}
                isAnimationActive={false}
              />

              {commodity.msp !== null && (
                <ReferenceLine
                  y={commodity.msp}
                  stroke="#8C560D"
                  strokeDasharray="5 4"
                  strokeWidth={1.5}
                  label={{
                    value: `MSP ₹${formatNumberIN(commodity.msp)}`,
                    position: 'insideTopRight',
                    fill: '#8C560D',
                    fontSize: 10,
                    fontWeight: 600,
                  }}
                />
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          className="xl:col-span-4"
          title={
            periodStats.avgArrivals !== null
              ? 'Daily Arrival Volume'
              : 'Daily Quote Spread (Max − Min)'
          }
          description={
            periodStats.avgArrivals !== null
              ? `Mandi inflow velocity (Tonnes/day · ${dateRange})`
              : `Intraday quote range in ₹/qtl (${dateRange} · Arrivals N/A in AGMARKNET)`
          }
          viewState={viewState}
          isEmpty={filteredHistory.length === 0}
          onReset={resetFilters}
          onRetry={refreshFeed}
          heightClass="h-80"
          footer={
            <div className="flex items-center justify-between">
              <span>
                {periodStats.avgArrivals !== null
                  ? `Period Avg: ${formatNumberIN(periodStats.avgArrivals)} t/day`
                  : 'Arrivals: Not in AGMARKNET source'}
              </span>
              <span>Shelf life: {commodity.storageShelfLifeDays}d</span>
            </div>
          }
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={historicalOnly.slice(-24).map((d) => ({
                ...d,
                secondaryBarMetric:
                  periodStats.avgArrivals !== null
                    ? d.arrivalsTonnes
                    : d.minPrice !== null && d.maxPrice !== null
                      ? Math.max(0, d.maxPrice - d.minPrice)
                      : null,
              }))}
              margin={{ top: 10, right: 6, left: -12, bottom: 0 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 10, fill: '#64748B' }}
                tickLine={false}
                axisLine={{ stroke: '#E2E8F0' }}
                minTickGap={22}
              />
              <YAxis
                tick={{ fontSize: 10, fill: '#64748B' }}
                tickLine={false}
                axisLine={false}
                tickFormatter={(v) =>
                  periodStats.avgArrivals !== null
                    ? `${Math.round(Number(v) / 1000)}k`
                    : `₹${Math.round(Number(v))}`
                }
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  borderColor: '#E2E8F0',
                  borderRadius: '8px',
                  fontSize: '12px',
                }}
                formatter={(v) =>
                  periodStats.avgArrivals !== null
                    ? v === null || v === undefined
                      ? ['Not Reported (NULL)', 'Arrivals']
                      : [`${formatNumberIN(Number(v))} Tonnes`, 'Arrivals']
                    : v === null || v === undefined
                      ? ['Min/Max Missing', 'Quote Spread']
                      : [`${formatINR(Number(v))}/qtl`, 'Intraday Spread']
                }
              />
              <Bar
                dataKey="secondaryBarMetric"
                fill="#047857"
                radius={[6, 6, 0, 0]}
                maxBarSize={24}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Bottom Analytical Row: Multi-Commodity Watchlist & Top Mandis */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Multi-Commodity Benchmark Table */}
        <Card className="xl:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
            <div>
              <CardTitle>Multi-Commodity Benchmark Matrix</CardTitle>
              <CardDescription>
                Click any commodity row to switch the active workspace lens
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => navigate('/intelligence')}>
              Parity & Drivers
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="pt-0">
            {viewState === 'loading' ? (
              <LoadingPanel heightClass="h-60" />
            ) : viewState === 'error' ? (
              <ErrorStatePanel onRetry={refreshFeed} className="h-60" />
            ) : viewState === 'empty' ? (
              <EmptyStatePanel onAction={resetFilters} className="h-60" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border text-[11px] font-medium text-ink-muted">
                      <th className="py-2.5 pr-3">Commodity</th>
                      <th className="py-2.5 px-3 text-right">Modal (₹/Qtl)</th>
                      <th className="py-2.5 px-3 text-right">MSP</th>
                      <th className="py-2.5 px-3 text-right">
                        {backendConnected ? 'vs. MSP' : '7D Change'}
                      </th>
                      <th className="py-2.5 pl-3 text-right">
                        {dataScope === 'genuine' ? 'Model Coverage' : 'Demo Signal'}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {COMMODITY_LIST.map((item) => {
                      const isSelected = item.id === commodityId
                      const liveComp = backendConnected
                        ? commodityComparisons.find((c) => c.commodity_slug === item.id)
                        : undefined
                      const modalDisplay = backendConnected
                        ? liveComp?.latest_modal_price ?? null
                        : dataScope === 'synthetic_demo'
                          ? item.benchmarkModal
                          : null
                      const pctMetric = backendConnected
                        ? liveComp?.msp_spread_pct ?? null
                        : dataScope === 'synthetic_demo'
                          ? item.weekChangePct
                          : null
                      return (
                        <tr
                          key={item.id}
                          onClick={() => setCommodityId(item.id)}
                          className={cn(
                            'transition-colors cursor-pointer',
                            isSelected ? 'bg-brand-soft/60' : 'hover:bg-surface-muted/70'
                          )}
                        >
                          <td className="py-2.5 pr-3">
                            <div className="flex items-center gap-2">
                              <span
                                className={cn(
                                  'h-2 w-2 rounded-full shrink-0',
                                  isSelected ? 'bg-brand' : 'bg-border-strong'
                                )}
                              />
                              <div>
                                <div className="font-medium text-ink">{item.name}</div>
                                <div className="text-[11px] text-ink-muted">{item.season}</div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right font-semibold text-ink tabular-nums">
                            {modalDisplay !== null ? formatINR(modalDisplay) : 'No Data'}
                          </td>
                          <td className="py-2.5 px-3 text-right text-ink-secondary tabular-nums">
                            {item.msp !== null ? formatINR(item.msp) : '—'}
                          </td>
                          <td
                            className={cn(
                              'py-2.5 px-3 text-right font-medium tabular-nums',
                              pctMetric === null
                                ? 'text-ink-muted'
                                : pctMetric >= 0
                                  ? 'text-brand'
                                  : 'text-danger-text'
                            )}
                          >
                            {pctMetric === null
                              ? 'No MSP'
                              : `${pctMetric >= 0 ? '+' : ''}${pctMetric.toFixed(1)}%`}
                          </td>
                          <td className="py-2.5 pl-3 text-right">
                            {dataScope === 'synthetic_demo' ? (
                              <SignalBadge signal={item.signal} />
                            ) : (
                              <Badge variant={item.id === 'soybean' ? 'brand' : 'outline'}>
                                {item.id === 'soybean' ? 'XGBoost (1–7d)' : 'Hist. Only'}
                              </Badge>
                            )}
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

        {/* Top Active Mandis Card */}
        <Card className="xl:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
            <div>
              <CardTitle>Top Paying Mandis ({commodity.name})</CardTitle>
              <CardDescription>
                {stateFilter === 'ALL'
                  ? 'Ranked by active modal quote across India'
                  : `Filtered to ${stateFilter}`}
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => navigate('/mandis')}>
              All Mandis
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="pt-0">
            {viewState === 'loading' ? (
              <LoadingPanel heightClass="h-60" />
            ) : viewState === 'error' ? (
              <ErrorStatePanel onRetry={refreshFeed} className="h-60" />
            ) : viewState === 'empty' || activeMandis.length === 0 ? (
              <EmptyStatePanel
                title={`No ${commodity.name} mandis in ${stateFilter}`}
                description="Switch the state selector back to All India to inspect active APMC hubs."
                onAction={resetFilters}
                className="h-60"
              />
            ) : (
              <div className="space-y-2.5">
                {activeMandis.slice(0, 4).map((mandi) => {
                  const isSaved = savedMandiIds.includes(mandi.id)
                  return (
                    <div
                      key={mandi.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border bg-canvas/70 px-3 py-2.5 transition-colors hover:border-border-strong"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-ink">
                            {mandi.name}
                          </span>
                          {mandi.procurementDeskOpen && (
                            <Badge variant="brand" className="text-[10px] py-0 px-1.5">
                              MSP Desk
                            </Badge>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
                          <span>
                            {mandi.district}, {mandi.state}
                          </span>
                          <span>·</span>
                          <span className="tabular-nums">{mandi.distanceKm} km</span>
                          <span>·</span>
                          <span className="tabular-nums">
                            {mandi.arrivalsTonnes !== null ? `${mandi.arrivalsTonnes} t` : 'Arrivals N/A'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <div className="text-xs font-semibold text-ink tabular-nums">
                            {formatINR(mandi.modalPrice)}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedSimulatorMandiId(mandi.id)
                              navigate('/simulator')
                            }}
                            className="text-[10.5px] font-medium text-brand hover:underline cursor-pointer"
                          >
                            Simulate →
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleSavedMandi(mandi.id)}
                          aria-label={isSaved ? 'Remove from watchlist' : 'Save mandi'}
                          className="rounded-md p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
                        >
                          <Star
                            className={cn(
                              'h-3.5 w-3.5',
                              isSaved ? 'fill-amber-text text-amber-text' : 'text-ink-muted'
                            )}
                          />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

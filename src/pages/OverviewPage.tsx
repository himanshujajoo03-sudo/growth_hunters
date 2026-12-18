import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Area,
  CartesianGrid,
  ComposedChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { ArrowRight, Bot } from 'lucide-react'
import { COMMODITY_LIST } from '@/data/commodities'
import type { CommodityId, DateRangeKey } from '@/data/types'
import { useMarket } from '@/context/useMarket'
import { CROP_NAMES_I18N, TRANSLATIONS } from '@/i18n/translations'
import { InfoTooltip } from '@/components/shared/InfoTooltip'
import { EmptyStatePanel, ErrorStatePanel, LoadingPanel } from '@/components/shared/StateFeedback'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn, formatINR, formatNumberIN } from '@/lib/utils'

const DATE_RANGES: DateRangeKey[] = ['7D', '30D', '90D', '1Y']

function formatReadableDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  const d = new Date(`${iso}T00:00:00`)
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
}

export function OverviewPage() {
  const navigate = useNavigate()
  const {
    commodity,
    commodityId,
    setCommodityId,
    dateRange,
    setDateRange,
    districtFilter,
    setDistrictFilter,
    selectedMandiCode,
    setSelectedMandiCode,
    availableDistricts,
    dataScope,
    setDataScope,
    viewState,
    resetFilters,
    refreshFeed,
    filteredHistory,
    activeMandis,
    backendConnected,
    backendLoading,
    overviewMetrics,
    overviewForecast,
    overviewSourceName,
    language,
  } = useMarket()

  const t = TRANSLATIONS[language]
  const cropNames = CROP_NAMES_I18N[language]

  const historicalOnly = useMemo(
    () => filteredHistory.filter((pt) => !pt.isForecast && pt.modalPrice !== null),
    [filteredHistory]
  )

  const districtMandis = useMemo(() => {
    const list =
      districtFilter === 'ALL'
        ? activeMandis
        : activeMandis.filter((m) => m.district === districtFilter)
    return list.filter((m) => m.modalPrice > 0)
  }, [activeMandis, districtFilter])

  // Prefer mandis observed within 45 days of the latest series date so stale years do not skew comparisons
  const recentActiveMandis = useMemo(() => {
    if (districtMandis.length === 0) return []
    const dates = districtMandis
      .map((m) => m.lastUpdated)
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort()
    const maxDateStr = dates[dates.length - 1]
    if (!maxDateStr) {
      return [...districtMandis].sort((a, b) => b.modalPrice - a.modalPrice)
    }
    const cutoff = new Date(`${maxDateStr}T00:00:00`)
    cutoff.setDate(cutoff.getDate() - 45)
    const cutoffStr = cutoff.toISOString().slice(0, 10)
    const recent = districtMandis.filter((m) => m.lastUpdated >= cutoffStr)
    const pool = recent.length > 0 ? recent : districtMandis
    return [...pool].sort((a, b) => b.modalPrice - a.modalPrice)
  }, [districtMandis])

  const selectedMandiObj = useMemo(
    () =>
      selectedMandiCode !== 'ALL'
        ? activeMandis.find((m) => m.apmcCode === selectedMandiCode) ?? null
        : null,
    [activeMandis, selectedMandiCode]
  )

  const latestPoint = historicalOnly[historicalOnly.length - 1]
  const latestObsDate =
    overviewMetrics?.latest_date ?? latestPoint?.date ?? selectedMandiObj?.lastUpdated ?? null

  const currentModal =
    dataScope === 'genuine' && historicalOnly.length === 0
      ? null
      : (backendConnected ? overviewMetrics?.latest_modal_price : null) ??
        latestPoint?.modalPrice ??
        commodity.benchmarkModal

  const mspSpread =
    commodity.msp !== null && currentModal !== null ? currentModal - commodity.msp : null
  const mspSpreadPct =
    commodity.msp !== null && mspSpread !== null ? (mspSpread / commodity.msp) * 100 : null

  const trendPct =
    dateRange === '7D'
      ? overviewMetrics?.change_7d_pct ?? null
      : overviewMetrics?.change_30d_pct ?? overviewMetrics?.change_7d_pct ?? null
  const trendAbs =
    dateRange === '7D'
      ? overviewMetrics?.change_7d_abs ?? null
      : overviewMetrics?.change_30d_abs ?? overviewMetrics?.change_7d_abs ?? null

  const bestMandi = recentActiveMandis[0] ?? null
  const dropdownMandis =
    districtFilter === 'ALL' ? activeMandis : activeMandis.filter((m) => m.district === districtFilter)

  const forecastReady =
    commodityId === 'soybean' &&
    overviewForecast?.model_status === 'xgboost_ready' &&
    overviewForecast.predicted_modal_price != null

  // Compute chart Y domain so MSP reference line is always cleanly visible inside the chart when present
  const chartYDomain = useMemo<[number, number] | ['auto', 'auto']>(() => {
    const vals = historicalOnly
      .map((p) => p.modalPrice)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
    if (vals.length === 0) return ['auto', 'auto']
    let minVal = Math.min(...vals)
    let maxVal = Math.max(...vals)
    if (commodity.msp !== null) {
      minVal = Math.min(minVal, commodity.msp)
      maxVal = Math.max(maxVal, commodity.msp)
    }
    const span = Math.max(100, maxVal - minVal)
    const pad = Math.round(span * 0.14)
    return [Math.max(0, Math.floor((minVal - pad) / 50) * 50), Math.ceil((maxVal + pad) / 50) * 50]
  }, [historicalOnly, commodity.msp])

  const effectiveViewState = viewState !== 'ready' ? viewState : backendLoading ? 'loading' : 'ready'

  const locationSummary = selectedMandiObj
    ? `${selectedMandiObj.name}, ${selectedMandiObj.district}`
    : districtFilter !== 'ALL'
      ? `${districtFilter} District, Maharashtra`
      : 'Maharashtra'

  const practicalTakeaway = useMemo(() => {
    const points: string[] = []
    if (mspSpread !== null && commodity.msp !== null && currentModal !== null) {
      points.push(
        mspSpread >= 0
          ? `Benchmark rate (${formatINR(currentModal)}/qtl) is trading ${formatINR(mspSpread)} above statutory MSP (${formatINR(commodity.msp)}).`
          : `Benchmark rate is ${formatINR(Math.abs(mspSpread))}/qtl below ₹${formatNumberIN(commodity.msp)} MSP — check whether government procurement or higher-rate mandis net more.`
      )
    }
    if (bestMandi && currentModal !== null) {
      const gap = bestMandi.modalPrice - currentModal
      if (gap >= 100) {
        points.push(
          `${bestMandi.name} (${bestMandi.district}) recently quoted ${formatINR(gap)}/qtl higher (${formatINR(bestMandi.modalPrice)}); compare transport cost before shifting mandis.`
        )
      }
    }
    if (forecastReady && overviewForecast?.predicted_delta != null) {
      const absDelta = Math.abs(Math.round(overviewForecast.predicted_delta))
      points.push(
        overviewForecast.predicted_delta >= 25
          ? `Soybean ML indicates a +${formatINR(absDelta)}/qtl uptick for ${overviewForecast.mandi_name}'s next open day (1–7d).`
          : overviewForecast.predicted_delta <= -25
            ? `Soybean ML indicates mild softening (${formatINR(overviewForecast.predicted_delta)}/qtl) at ${overviewForecast.mandi_name}; weigh immediate sale vs holding cost.`
            : `Soybean ML suggests steady next-day pricing (${overviewForecast.predicted_delta >= 0 ? '+' : ''}${formatINR(overviewForecast.predicted_delta)}/qtl) at ${overviewForecast.mandi_name}.`
      )
    } else if (commodityId !== 'soybean') {
      points.push(t.overview.noForecastOtherCrop)
    }
    return points.join(' ') || 'Ask the AI Advisor for a personalized sell-or-store brief based on your quantity and costs.'
  }, [
    mspSpread,
    commodity.msp,
    currentModal,
    bestMandi,
    forecastReady,
    overviewForecast,
    commodityId,
    t.overview.noForecastOtherCrop,
  ])

  return (
    <div className="space-y-5">
      {/* Slim Optional Demo Bar */}
      {dataScope === 'synthetic_demo' && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-border bg-amber-soft px-4 py-2 text-xs text-ink">
          <span>
            <strong>Demo preview active:</strong> Showing sample numbers, not genuine AGMARKNET records.
          </span>
          <button
            type="button"
            onClick={() => setDataScope('genuine')}
            className="font-semibold text-amber-text hover:underline cursor-pointer"
          >
            Switch to genuine data
          </button>
        </div>
      )}

      {/* Row 1: Compact Context Header + Unified Crop / District / Mandi Bar */}
      <div className="flex flex-col gap-3.5 border-b border-border pb-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-0.5 min-w-0">
          <h2 className="text-xl font-semibold tracking-tight text-ink tabular-nums">
            {cropNames[commodityId]} · {locationSummary}
          </h2>
          <p className="text-xs text-ink-muted tabular-nums">
            {latestObsDate
              ? `Historical AGMARKNET rates · Latest quote ${latestObsDate} · Arrival tonnage N/A`
              : t.freshnessBadge}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5 shrink-0">
          <Select value={commodityId} onValueChange={(v) => setCommodityId(v as CommodityId)}>
            <SelectTrigger className="w-full sm:w-[140px] h-9 bg-surface whitespace-nowrap" aria-label={t.overview.selectCrop}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {COMMODITY_LIST.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {cropNames[item.id]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={districtFilter}
            onValueChange={(v) => {
              setDistrictFilter(v)
              setSelectedMandiCode('ALL')
            }}
          >
            <SelectTrigger className="w-full sm:w-[155px] h-9 bg-surface whitespace-nowrap" aria-label={t.overview.selectDistrict}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">{t.overview.allDistricts}</SelectItem>
              {availableDistricts.map((dist) => (
                <SelectItem key={dist} value={dist}>
                  {dist}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={selectedMandiCode} onValueChange={setSelectedMandiCode}>
            <SelectTrigger className="w-full sm:w-[175px] h-9 bg-surface whitespace-nowrap" aria-label={t.overview.selectMandi}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">{t.overview.allMandis}</SelectItem>
              {dropdownMandis.map((m) => (
                <SelectItem key={m.apmcCode} value={m.apmcCode}>
                  {m.name} ({m.district})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button size="sm" onClick={() => navigate('/advisor')} className="w-full sm:w-auto h-9 px-3.5 whitespace-nowrap">
            <Bot className="h-3.5 w-3.5" />
            {t.overview.askAdvisorCta}
          </Button>
        </div>
      </div>

      {/* Row 2: Unified 4-Column Market Pulse Strip (Single Hairline Card) */}
      <section
        aria-label="Key market metrics"
        className="rounded-lg border border-border bg-surface grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4"
      >
        {/* 1. Latest Recorded Price */}
        <div className="p-4 sm:p-5 flex flex-col justify-between gap-2.5 sm:gap-3 border-b border-border sm:border-r xl:border-b-0">
          <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
            <span className="font-medium inline-flex items-center gap-1">
              {t.overview.latestPriceLabel}
              <InfoTooltip text={t.overview.modalPriceTooltip} label="Explain modal price" />
            </span>
            {commodity.msp !== null && (
              <span className="tabular-nums">MSP {formatINR(commodity.msp)}</span>
            )}
          </div>

          {effectiveViewState === 'loading' ? (
            <div className="space-y-2 py-1">
              <Skeleton className="h-7 w-32" />
              <Skeleton className="h-3.5 w-24" />
            </div>
          ) : (
            <>
              <div>
                <div className="text-2xl font-semibold tracking-tight text-ink tabular-nums">
                  {currentModal !== null ? `${formatINR(currentModal)}/qtl` : '—'}
                </div>
                <div className="mt-1 text-xs text-ink-muted tabular-nums">
                  {latestObsDate ? `${t.overview.observedOn} ${latestObsDate}` : 'No observations'}
                </div>
              </div>
              <div className="text-xs tabular-nums">
                {mspSpread !== null && mspSpreadPct !== null ? (
                  <span
                    className={cn(
                      'font-medium',
                      mspSpreadPct >= 0 ? 'text-brand' : 'text-amber-text'
                    )}
                  >
                    {mspSpread >= 0
                      ? `${formatINR(mspSpread)} above MSP (+${mspSpreadPct.toFixed(1)}%)`
                      : `${formatINR(Math.abs(mspSpread))} below MSP (${mspSpreadPct.toFixed(1)}%)`}
                  </span>
                ) : (
                  <span className="text-ink-muted">No statutory MSP benchmark</span>
                )}
              </div>
            </>
          )}
        </div>

        {/* 2. Historical Trend */}
        <div className="p-4 sm:p-5 flex flex-col justify-between gap-2.5 sm:gap-3 border-b border-border xl:border-b-0 xl:border-r">
          <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
            <span className="font-medium">
              {dateRange} {t.overview.trendSummaryLabel}
            </span>
            <span className="tabular-nums">
              {overviewMetrics?.daily_return_std_pct != null
                ? `~${overviewMetrics.daily_return_std_pct.toFixed(1)}% daily swing`
                : 'Daily range'}
            </span>
          </div>

          {effectiveViewState === 'loading' ? (
            <div className="space-y-2 py-1">
              <Skeleton className="h-7 w-28" />
              <Skeleton className="h-3.5 w-36" />
            </div>
          ) : (
            <>
              <div>
                <div className="flex items-baseline gap-2 tabular-nums">
                  <span className="text-2xl font-semibold tracking-tight text-ink">
                    {trendPct !== null ? `${trendPct >= 0 ? '+' : ''}${trendPct.toFixed(1)}%` : '—'}
                  </span>
                  {trendAbs !== null && (
                    <span className="text-xs font-medium text-ink-secondary">
                      ({trendAbs >= 0 ? '+' : ''}
                      {formatINR(trendAbs)})
                    </span>
                  )}
                </div>
                <div className="mt-1 text-xs text-ink-muted tabular-nums">
                  {overviewMetrics?.period_min_price != null && overviewMetrics?.period_max_price != null
                    ? `Low ${formatINR(overviewMetrics.period_min_price)} · High ${formatINR(overviewMetrics.period_max_price)}`
                    : 'Historical price range'}
                </div>
              </div>
              <div className="text-xs text-ink-secondary">
                <Link to="/trends" className="font-medium text-brand hover:underline">
                  Inspect {dateRange} history →
                </Link>
              </div>
            </>
          )}
        </div>

        {/* 3. Best Active Mandi Comparison */}
        <div className="p-4 sm:p-5 flex flex-col justify-between gap-2.5 sm:gap-3 border-b border-border sm:border-b-0 sm:border-r">
          <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
            <span className="font-medium">{t.overview.bestMandiLabel}</span>
            <span className="tabular-nums">{recentActiveMandis.length} recent</span>
          </div>

          {effectiveViewState === 'loading' ? (
            <div className="space-y-2 py-1">
              <Skeleton className="h-7 w-28" />
              <Skeleton className="h-3.5 w-36" />
            </div>
          ) : (
            <>
              <div>
                <div className="text-2xl font-semibold tracking-tight text-ink tabular-nums">
                  {bestMandi ? `${formatINR(bestMandi.modalPrice)}/qtl` : '—'}
                </div>
                <div className="mt-1 truncate text-xs text-ink-secondary">
                  {bestMandi ? `${bestMandi.name} · ${bestMandi.district}` : 'No matching mandis'}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                <span className="text-ink-muted">
                  {bestMandi ? `Quote ${bestMandi.lastUpdated}` : 'No date'}
                </span>
                <Link to="/mandis" className="font-medium text-brand hover:underline">
                  {t.overview.exploreMandisCta} →
                </Link>
              </div>
            </>
          )}
        </div>

        {/* 4. Expected Next Price (Soybean Only) */}
        <div className="p-4 sm:p-5 flex flex-col justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
            <span className="font-medium inline-flex items-center gap-1 whitespace-nowrap">
              {t.overview.forecastLabel}
              <InfoTooltip
                text={t.overview.forecastHorizonTooltip}
                label="Explain forecast horizon"
              />
            </span>
            {commodityId === 'soybean' && (
              <span className="inline-flex items-center rounded bg-info-soft px-1.5 py-0.5 text-[10.5px] font-medium text-info whitespace-nowrap shrink-0">
                ML Estimate
              </span>
            )}
          </div>

          {effectiveViewState === 'loading' ? (
            <div className="space-y-2 py-1">
              <Skeleton className="h-7 w-28" />
              <Skeleton className="h-3.5 w-36" />
            </div>
          ) : forecastReady && overviewForecast ? (
            <>
              <div>
                <div className="flex items-baseline gap-2 tabular-nums">
                  <span className="text-2xl font-semibold tracking-tight text-ink">
                    {formatINR(overviewForecast.predicted_modal_price!)}/qtl
                  </span>
                  {overviewForecast.predicted_delta != null && (
                    <span
                      className={cn(
                        'text-xs font-medium',
                        overviewForecast.predicted_delta >= 0 ? 'text-brand' : 'text-amber-text'
                      )}
                    >
                      {overviewForecast.predicted_delta >= 0 ? '+' : ''}
                      {formatINR(overviewForecast.predicted_delta)}
                    </span>
                  )}
                </div>
                <div className="mt-1 truncate text-xs text-ink-muted tabular-nums">
                  For {overviewForecast.mandi_name} ·{' '}
                  {overviewForecast.grade === 'FAQ' ? 'FAQ grade' : overviewForecast.grade} · Next open day
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                <span className="text-ink-muted">
                  From {overviewForecast.origin_date}
                </span>
                <Link to="/forecast" className="font-medium text-brand hover:underline whitespace-nowrap">
                  {t.overview.openForecastCta} →
                </Link>
              </div>
            </>
          ) : (
            <>
              <div>
                <div className="text-lg font-semibold text-ink">Not Available</div>
                <div className="mt-1 text-xs text-ink-muted leading-relaxed">
                  {commodityId === 'soybean'
                    ? 'This mandi is outside the 134 trained Soybean markets.'
                    : 'Forecast model is trained for Soybean only.'}
                </div>
              </div>
              <div className="text-xs">
                <Link to="/forecast" className="font-medium text-brand hover:underline">
                  Why? →
                </Link>
              </div>
            </>
          )}
        </div>
      </section>

      {/* Row 3: 2-Column Core Workspace — Historical Chart + Mandi Comparison & Decision Takeaway */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Historical Price Trajectory */}
        <div className="lg:col-span-7 rounded-lg border border-border bg-surface p-5 flex flex-col justify-between">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
            <div>
              <h3 className="text-sm font-semibold text-ink">
                Historical Price Trend · {cropNames[commodityId]}
              </h3>
              <p className="text-xs text-ink-muted">
                {selectedMandiObj
                  ? `${selectedMandiObj.name} daily modal rates (₹/qtl)`
                  : 'Maharashtra daily average modal rates (₹/qtl)'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <div
                className="inline-flex items-center rounded-md border border-border bg-canvas p-0.5"
                role="group"
                aria-label="Chart timeframe"
              >
                {DATE_RANGES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setDateRange(r)}
                    className={cn(
                      'rounded px-2 py-1 text-[11px] font-medium tabular-nums transition-colors cursor-pointer',
                      dateRange === r
                        ? 'bg-surface text-ink shadow-2xs'
                        : 'text-ink-muted hover:text-ink'
                    )}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <Link
                to="/trends"
                className="text-xs font-medium text-brand hover:underline whitespace-nowrap"
              >
                {t.overview.viewTrendsCta} →
              </Link>
            </div>
          </div>

          {effectiveViewState === 'loading' ? (
            <LoadingPanel heightClass="h-72" />
          ) : effectiveViewState === 'error' ? (
            <ErrorStatePanel onRetry={refreshFeed} className="h-72" />
          ) : historicalOnly.length === 0 ? (
            <EmptyStatePanel
              title="No historical observations available"
              description="Ensure the FastAPI server is running or clear the active mandi filter."
              onAction={resetFilters}
              className="h-72"
            />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={historicalOnly} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="overviewForestFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#047857" stopOpacity={0.12} />
                      <stop offset="100%" stopColor="#047857" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    tickLine={false}
                    axisLine={{ stroke: '#E2E8F0' }}
                    minTickGap={24}
                  />
                  <YAxis
                    domain={chartYDomain}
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
                      borderRadius: '6px',
                      fontSize: '12px',
                    }}
                    formatter={(val, name) => [
                      `${formatINR(Number(val))}/qtl`,
                      name === 'modalPrice' ? 'Modal Price' : String(name),
                    ]}
                  />
                  {commodity.msp !== null && (
                    <ReferenceLine
                      y={commodity.msp}
                      stroke="#D97706"
                      strokeDasharray="4 4"
                      strokeWidth={1.5}
                      label={{
                        value: `MSP ₹${formatNumberIN(commodity.msp)}`,
                        position: 'insideTopRight',
                        fill: '#B45309',
                        fontSize: 10,
                        fontWeight: 600,
                      }}
                    />
                  )}
                  <Area
                    type="monotone"
                    dataKey="modalPrice"
                    stroke="#047857"
                    strokeWidth={2}
                    fill="url(#overviewForestFill)"
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-[11px] text-ink-muted">
            <span>
              Source: {overviewSourceName ?? 'Processed AGMARKNET Maharashtra (2015–2025)'}
            </span>
            <span className="tabular-nums">
              {commodity.msp !== null ? `Dashed line: Govt MSP ₹${formatNumberIN(commodity.msp)}/qtl · ` : ''}
              Historical records only
            </span>
          </div>
        </div>

        {/* Right: Recent Mandi Comparison + Practical Decision Brief */}
        <div className="lg:col-span-5 flex flex-col gap-5">
          <div className="rounded-lg border border-border bg-surface p-5 flex-1">
            <div className="flex items-center justify-between gap-2 pb-3">
              <div>
                <h3 className="text-sm font-semibold text-ink">Recent Mandi Comparison</h3>
                <p className="text-xs text-ink-muted">
                  {recentActiveMandis.length} recent markets · Varieties may differ
                </p>
              </div>
              <Link to="/mandis" className="text-xs font-medium text-brand hover:underline whitespace-nowrap">
                All {districtMandis.length} →
              </Link>
            </div>

            {effectiveViewState === 'loading' ? (
              <LoadingPanel heightClass="h-48" rows={4} />
            ) : recentActiveMandis.length === 0 ? (
              <p className="py-8 text-center text-xs text-ink-muted">
                No mandi records in this selection.
              </p>
            ) : (
              <>
                {/* Desktop / Tablet Table */}
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-[11px] font-medium text-ink-muted">
                        <th className="py-2 pr-2">Mandi</th>
                        <th className="py-2 px-2 text-right">Modal</th>
                        <th className="py-2 px-2 text-right">Min–Max</th>
                        <th className="py-2 pl-2 text-right">Quote Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70 tabular-nums">
                      {recentActiveMandis.slice(0, 5).map((m) => {
                        const isActive = selectedMandiCode === m.apmcCode
                        return (
                          <tr
                            key={m.apmcCode}
                            onClick={() =>
                              setSelectedMandiCode(isActive ? 'ALL' : m.apmcCode)
                            }
                            className={cn(
                              'cursor-pointer transition-colors',
                              isActive ? 'bg-brand-soft/65 font-medium' : 'hover:bg-canvas'
                            )}
                          >
                            <td className="py-2.5 pr-2">
                              <div className="font-medium text-ink truncate max-w-[140px]">
                                {m.name}
                              </div>
                              <div className="text-[11px] text-ink-muted">{m.district}</div>
                            </td>
                            <td className="py-2.5 px-2 text-right font-semibold text-ink">
                              {formatINR(m.modalPrice)}
                            </td>
                            <td className="py-2.5 px-2 text-right text-ink-secondary">
                              {m.minPrice != null && m.maxPrice != null
                                ? `${formatINR(m.minPrice)}–${formatINR(m.maxPrice)}`
                                : 'N/A'}
                            </td>
                            <td className="py-2.5 pl-2 text-right text-ink-muted whitespace-nowrap">
                              {formatReadableDate(m.lastUpdated)}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Intentional Mobile List (Zero Horizontal Table Scroll) */}
                <div className="divide-y divide-border/70 sm:hidden">
                  {recentActiveMandis.slice(0, 5).map((m) => {
                    const isActive = selectedMandiCode === m.apmcCode
                    return (
                      <button
                        key={m.apmcCode}
                        type="button"
                        onClick={() => setSelectedMandiCode(isActive ? 'ALL' : m.apmcCode)}
                        className={cn(
                          'flex w-full items-center justify-between gap-3 py-2.5 text-left text-xs transition-colors cursor-pointer',
                          isActive && 'bg-brand-soft/65 px-2 rounded'
                        )}
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-ink truncate">{m.name}</div>
                          <div className="text-[11px] text-ink-muted tabular-nums">
                            {m.district} · {formatReadableDate(m.lastUpdated)}
                          </div>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <div className="font-semibold text-ink">{formatINR(m.modalPrice)}/qtl</div>
                          <div className="text-[10.5px] text-ink-muted">
                            {m.minPrice != null && m.maxPrice != null
                              ? `${formatINR(m.minPrice)}–${formatINR(m.maxPrice)}`
                              : 'Min/Max N/A'}
                          </div>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </>
            )}
          </div>

          {/* Practical Decision Takeaway + Advisor Entry */}
          <div className="rounded-lg border border-border bg-surface p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-ink">{t.overview.insightTitle}</h3>
              <Link to="/simulator" className="text-xs font-medium text-ink-secondary hover:text-ink">
                {t.overview.openSimulatorCta} →
              </Link>
            </div>
            <p className="text-xs leading-relaxed text-ink-secondary">{practicalTakeaway}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/advisor')}
              className="w-full justify-between"
            >
              <span>Check sell vs. store for your lot with AI Advisor</span>
              <ArrowRight className="h-3.5 w-3.5 text-brand" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}

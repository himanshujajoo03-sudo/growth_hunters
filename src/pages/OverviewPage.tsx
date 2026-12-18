import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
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
import {
  AlertCircle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Bot,
  Calculator,
  Calendar,
  MapPin,
  Minus,
  Sparkles,
  TrendingUp,
} from 'lucide-react'
import { COMMODITY_LIST } from '@/data/commodities'
import type { CommodityId } from '@/data/types'
import { useMarket } from '@/context/useMarket'
import { CROP_NAMES_I18N, TRANSLATIONS } from '@/i18n/translations'
import { InfoTooltip } from '@/components/shared/InfoTooltip'
import { EmptyStatePanel, ErrorStatePanel, LoadingPanel } from '@/components/shared/StateFeedback'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn, formatINR, formatNumberIN } from '@/lib/utils'

export function OverviewPage() {
  const navigate = useNavigate()
  const {
    commodity,
    commodityId,
    setCommodityId,
    districtFilter,
    setDistrictFilter,
    selectedMandiCode,
    setSelectedMandiCode,
    availableDistricts,
    dataScope,
    setDataScope,
    persona,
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
    return [...list].sort((a, b) => b.modalPrice - a.modalPrice)
  }, [activeMandis, districtFilter])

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
    backendConnected
      ? overviewMetrics?.change_30d_pct ?? overviewMetrics?.change_7d_pct ?? null
      : commodity.monthChangePct
  const trendAbs =
    backendConnected
      ? overviewMetrics?.change_30d_abs ?? overviewMetrics?.change_7d_abs ?? null
      : null

  const bestMandi = districtMandis[0] ?? null
  const lowestMandi = districtMandis[districtMandis.length - 1] ?? null
  const spatialSpread =
    bestMandi && lowestMandi && districtMandis.length > 1
      ? bestMandi.modalPrice - lowestMandi.modalPrice
      : null

  const greetingText =
    persona === 'Farmer'
      ? t.overview.greetingFarmer
      : persona === 'Trader'
        ? t.overview.greetingTrader
        : t.overview.greetingProcurement

  const forecastReady =
    commodityId === 'soybean' &&
    overviewForecast?.model_status === 'xgboost_ready' &&
    overviewForecast.predicted_modal_price != null

  const plainInsight = useMemo(() => {
    const parts: string[] = []
    if (currentModal !== null && latestObsDate) {
      parts.push(
        `${cropNames[commodityId]} last traded at ${formatINR(currentModal)}/qtl on ${latestObsDate}${
          selectedMandiObj ? ` in ${selectedMandiObj.name}` : ' across covered Maharashtra mandis'
        }.`
      )
    }
    if (mspSpread !== null && commodity.msp !== null) {
      parts.push(
        mspSpread >= 0
          ? `This is ${formatINR(mspSpread)}/qtl above statutory MSP (${formatINR(commodity.msp)}).`
          : `This is ${formatINR(Math.abs(mspSpread))}/qtl below statutory MSP (${formatINR(commodity.msp)}).`
      )
    }
    if (bestMandi && spatialSpread && spatialSpread > 0) {
      parts.push(
        `${bestMandi.name} (${bestMandi.district}) recorded the highest modal rate at ${formatINR(bestMandi.modalPrice)}/qtl — ${formatINR(spatialSpread)}/qtl above the lowest district quote.`
      )
    }
    if (forecastReady && overviewForecast?.predicted_delta != null) {
      const dir = overviewForecast.predicted_delta >= 0 ? 'upward' : 'mildly softer'
      parts.push(
        `For ${overviewForecast.mandi_name}, the Soybean XGBoost model projects a ${dir} move (${
          overviewForecast.predicted_delta >= 0 ? '+' : ''
        }${formatINR(overviewForecast.predicted_delta)}/qtl) for the next available observation within 1–7 calendar days.`
      )
    } else if (commodityId !== 'soybean') {
      parts.push(t.overview.noForecastOtherCrop)
    }
    if (parts.length === 0) {
      return 'Connect the FastAPI backend to inspect verified Maharashtra market prices, cross-mandi comparisons, and AI Advisor recommendations.'
    }
    return parts.join(' ')
  }, [
    currentModal,
    latestObsDate,
    cropNames,
    commodityId,
    selectedMandiObj,
    mspSpread,
    commodity.msp,
    bestMandi,
    spatialSpread,
    forecastReady,
    overviewForecast,
    t.overview.noForecastOtherCrop,
  ])

  const effectiveViewState = viewState !== 'ready' ? viewState : backendLoading ? 'loading' : 'ready'

  const dropdownMandis =
    districtFilter === 'ALL' ? activeMandis : activeMandis.filter((m) => m.district === districtFilter)

  return (
    <div className="space-y-6">
      {/* Slim Historical Data Freshness Notice */}
      {dataScope === 'synthetic_demo' ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-border bg-amber-soft/70 px-4 py-2 text-xs text-ink">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-text" />
            <span>
              <strong>Demo Preview Mode:</strong> Illustrative sample numbers active. Switch back to
              Genuine Data for verified AGMARKNET records.
            </span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setDataScope('genuine')}
            className="h-7 px-2.5 text-[11px] bg-surface"
          >
            Use Genuine Data
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface px-4 py-2.5 text-xs text-ink-secondary">
          <div className="flex items-center gap-2 min-w-0">
            <Calendar className="h-3.5 w-3.5 shrink-0 text-brand" />
            <span>{t.historicalBanner}</span>
          </div>
          {!backendConnected && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDataScope('synthetic_demo')}
              className="h-7 px-2.5 text-[11px] shrink-0"
            >
              Preview Demo
            </Button>
          )}
        </div>
      )}

      {/* Personalized Context & Crop/District/Mandi Selector Card */}
      <Card>
        <CardContent className="p-5 sm:p-6 space-y-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="space-y-1">
              <h2 className="text-lg sm:text-xl font-semibold tracking-tight text-ink">
                {greetingText}
              </h2>
              <p className="text-xs sm:text-sm text-ink-secondary">{t.overview.subtitle}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button variant="outline" size="sm" onClick={() => navigate('/mandis')}>
                <MapPin className="h-3.5 w-3.5 text-brand" />
                {t.overview.exploreMandisCta}
              </Button>
              <Button size="sm" onClick={() => navigate('/advisor')}>
                <Bot className="h-3.5 w-3.5" />
                {t.overview.askAdvisorCta}
              </Button>
            </div>
          </div>

          {/* Crop Chips + District + Mandi Selector */}
          <div className="flex flex-col gap-4 border-t border-border pt-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-1.5">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                {t.overview.selectCrop}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {COMMODITY_LIST.map((item) => {
                  const selected = item.id === commodityId
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setCommodityId(item.id as CommodityId)}
                      className={cn(
                        'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                        selected
                          ? 'border-brand bg-brand text-white'
                          : 'border-border bg-canvas text-ink-secondary hover:border-border-strong hover:text-ink'
                      )}
                    >
                      <span>{cropNames[item.id]}</span>
                      {item.id === 'soybean' && (
                        <span
                          className={cn(
                            'rounded px-1 py-0.2 text-[9.5px] font-semibold',
                            selected ? 'bg-white/20 text-white' : 'bg-brand-soft text-brand'
                          )}
                        >
                          ML
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:w-[420px] shrink-0">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  {t.overview.selectDistrict}
                </label>
                <Select
                  value={districtFilter}
                  onValueChange={(v) => {
                    setDistrictFilter(v)
                    setSelectedMandiCode('ALL')
                  }}
                >
                  <SelectTrigger className="w-full bg-surface">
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
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  {t.overview.selectMandi}
                </label>
                <Select value={selectedMandiCode} onValueChange={setSelectedMandiCode}>
                  <SelectTrigger className="w-full bg-surface">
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
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Core 4 Answers Grid */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {/* 1. Latest Recorded Price */}
        <Card className="h-full">
          <CardContent className="flex h-full flex-col justify-between p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
                {t.overview.latestPriceLabel}
                <InfoTooltip text={t.overview.modalPriceTooltip} label="Explain Modal Price" />
              </span>
              {commodity.msp !== null && (
                <span className="inline-flex items-center gap-1 text-[11px] text-ink-muted">
                  MSP {formatINR(commodity.msp)}
                  <InfoTooltip text={t.overview.mspTooltip} label="Explain MSP" />
                </span>
              )}
            </div>

            <div className="mt-3">
              <div className="text-2xl font-semibold tracking-tight text-ink tabular-nums">
                {currentModal !== null ? `${formatINR(currentModal)}/qtl` : 'Unavailable'}
              </div>
              <div className="mt-1 text-xs text-ink-secondary tabular-nums">
                {latestObsDate ? `${t.overview.observedOn} ${latestObsDate}` : 'No observation date'}
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-3 text-xs tabular-nums">
              <span className="text-ink-muted truncate">
                {selectedMandiObj ? selectedMandiObj.name : 'Maharashtra Avg'}
              </span>
              {mspSpreadPct !== null ? (
                <Badge variant={mspSpreadPct >= 0 ? 'brand' : 'amber'}>
                  {mspSpreadPct >= 0 ? '+' : ''}
                  {mspSpreadPct.toFixed(1)}% vs MSP
                </Badge>
              ) : (
                <span className="text-ink-muted">Historical quote</span>
              )}
            </div>
          </CardContent>
        </Card>

        {/* 2. Market Trend Summary */}
        <Card className="h-full">
          <CardContent className="flex h-full flex-col justify-between p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink-muted">
                {t.overview.trendSummaryLabel}
              </span>
              <TrendingUp className="h-4 w-4 text-ink-muted" />
            </div>

            <div className="mt-3">
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight text-ink tabular-nums">
                  {trendPct !== null ? `${trendPct >= 0 ? '+' : ''}${trendPct.toFixed(1)}%` : '—'}
                </span>
                {trendAbs !== null && (
                  <span className="text-xs font-medium text-ink-secondary tabular-nums">
                    ({trendAbs >= 0 ? '+' : ''}
                    {formatINR(trendAbs)}/qtl)
                  </span>
                )}
              </div>
              <div className="mt-1 text-xs text-ink-secondary tabular-nums">
                {overviewMetrics?.period_min_price != null && overviewMetrics?.period_max_price != null
                  ? `Range: ${formatINR(overviewMetrics.period_min_price)} – ${formatINR(overviewMetrics.period_max_price)}`
                  : 'Based on recorded closing rates'}
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-3 text-xs">
              <span className="text-ink-muted">
                {overviewMetrics?.daily_return_std_pct != null
                  ? `Daily volatility: ${overviewMetrics.daily_return_std_pct.toFixed(2)}%`
                  : 'Historical trend window'}
              </span>
              {trendPct !== null && (
                <span
                  className={cn(
                    'inline-flex items-center gap-0.5 font-medium tabular-nums',
                    trendPct > 0.5 ? 'text-brand' : trendPct < -0.5 ? 'text-danger-text' : 'text-ink-secondary'
                  )}
                >
                  {trendPct > 0.5 ? (
                    <>
                      <ArrowUpRight className="h-3.5 w-3.5" /> Firming
                    </>
                  ) : trendPct < -0.5 ? (
                    <>
                      <ArrowDownRight className="h-3.5 w-3.5" /> Softening
                    </>
                  ) : (
                    <>
                      <Minus className="h-3.5 w-3.5" /> Steady
                    </>
                  )}
                </span>
              )}
            </div>
          </CardContent>
        </Card>

        {/* 3. Best-Priced Mandi */}
        <Card className="h-full">
          <CardContent className="flex h-full flex-col justify-between p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-ink-muted">
                {t.overview.bestMandiLabel}
              </span>
              <MapPin className="h-4 w-4 text-brand" />
            </div>

            <div className="mt-3">
              <div className="text-2xl font-semibold tracking-tight text-ink tabular-nums">
                {bestMandi ? `${formatINR(bestMandi.modalPrice)}/qtl` : 'No Mandis'}
              </div>
              <div className="mt-1 truncate text-xs font-medium text-ink">
                {bestMandi ? `${bestMandi.name} · ${bestMandi.district}` : 'Adjust filter'}
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-3 text-xs tabular-nums">
              <span className="text-ink-muted">
                {bestMandi ? `Obs: ${bestMandi.lastUpdated}` : 'No records'}
              </span>
              <button
                type="button"
                onClick={() => navigate('/mandis')}
                className="inline-flex items-center gap-1 font-semibold text-brand hover:underline cursor-pointer"
              >
                {districtMandis.length} markets <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          </CardContent>
        </Card>

        {/* 4. Available Forecast Indication */}
        <Card className={cn('h-full', forecastReady && 'border-brand-border bg-brand-soft/30')}>
          <CardContent className="flex h-full flex-col justify-between p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
                {t.overview.forecastLabel}
                <InfoTooltip text={t.overview.forecastHorizonTooltip} label="Explain Forecast Horizon" />
              </span>
              <Sparkles className={cn('h-4 w-4', forecastReady ? 'text-brand' : 'text-ink-muted')} />
            </div>

            {forecastReady && overviewForecast ? (
              <>
                <div className="mt-3">
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-semibold tracking-tight text-ink tabular-nums">
                      {formatINR(overviewForecast.predicted_modal_price!)}/qtl
                    </span>
                    {overviewForecast.predicted_delta != null && (
                      <Badge variant={overviewForecast.predicted_delta >= 0 ? 'brand' : 'amber'}>
                        {overviewForecast.predicted_delta >= 0 ? '+' : ''}
                        {formatINR(overviewForecast.predicted_delta)}
                      </Badge>
                    )}
                  </div>
                  <div className="mt-1 text-xs text-ink-secondary tabular-nums">
                    {overviewForecast.mandi_name} · Next obs (1–7d) from {overviewForecast.origin_date}
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between gap-2 border-t border-brand-border/60 pt-3 text-xs">
                  <span className="text-ink-muted">XGBoost · Not guaranteed</span>
                  <button
                    type="button"
                    onClick={() => navigate('/forecast')}
                    className="inline-flex items-center gap-1 font-semibold text-brand hover:underline cursor-pointer"
                  >
                    Details <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="mt-3">
                  <div className="text-base font-semibold text-ink">
                    {commodityId === 'soybean' ? 'Select Eligible Mandi' : 'Historical Data Only'}
                  </div>
                  <p className="mt-1 text-xs text-ink-secondary leading-relaxed">
                    {commodityId === 'soybean'
                      ? overviewForecast?.status_reason ?? 'Choose a Tier-1/2 Soybean mandi to run XGBoost.'
                      : 'Trained ML forecast is currently available for Soybean only.'}
                  </p>
                </div>
                <div className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-3 text-xs">
                  <span className="text-ink-muted">No fake predictions</span>
                  <button
                    type="button"
                    onClick={() => navigate('/forecast')}
                    className="inline-flex items-center gap-1 font-semibold text-brand hover:underline cursor-pointer"
                  >
                    Why? <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Main Content Split: Historical Chart + AI Market Summary & Top Mandis */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Clean Historical Trajectory Chart */}
        <Card className="lg:col-span-7 flex flex-col">
          <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0 pb-3">
            <div>
              <CardTitle>
                {cropNames[commodityId]} — 30-Day Historical Price Movement
              </CardTitle>
              <CardDescription>
                {selectedMandiObj
                  ? `${selectedMandiObj.name} (${selectedMandiObj.district})`
                  : 'Maharashtra daily average modal rates (₹/Quintal)'}
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => navigate('/trends')}>
              {t.overview.viewTrendsCta}
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>

          <CardContent className="flex-1 pt-2">
            {effectiveViewState === 'loading' ? (
              <LoadingPanel heightClass="h-72" />
            ) : effectiveViewState === 'error' ? (
              <ErrorStatePanel onRetry={refreshFeed} className="h-72" />
            ) : historicalOnly.length === 0 ? (
              <EmptyStatePanel
                title="No historical observations loaded"
                description="Start the FastAPI backend or switch commodity/mandi filters."
                onAction={resetFilters}
                className="h-72"
              />
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={historicalOnly} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="overviewGrad" x1="0" y1="0" x2="0" y2="1">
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
                      minTickGap={24}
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
                      formatter={(val, name) => [
                        `${formatINR(Number(val))}/qtl`,
                        name === 'modalPrice' ? 'Modal Price' : String(name),
                      ]}
                    />
                    {commodity.msp !== null && (
                      <ReferenceLine
                        y={commodity.msp}
                        stroke="#92400E"
                        strokeDasharray="5 4"
                        strokeWidth={1.5}
                      />
                    )}
                    <Area
                      type="monotone"
                      dataKey="modalPrice"
                      stroke="#047857"
                      strokeWidth={2.2}
                      fill="url(#overviewGrad)"
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-[11px] text-ink-muted">
              <span>Source: {overviewSourceName ?? 'Processed AGMARKNET Maharashtra Parquet'}</span>
              <span>Historical data only · Arrivals omitted (N/A)</span>
            </div>
          </CardContent>
        </Card>

        {/* Right: AI Market Insight + Top Mandis + Next Steps */}
        <div className="lg:col-span-5 flex flex-col gap-5">
          {/* Plain-Language Market Insight */}
          <Card>
            <CardHeader className="pb-2.5">
              <div className="flex items-center gap-2">
                <Bot className="h-4 w-4 text-brand" />
                <CardTitle>{t.overview.insightTitle}</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 pt-0">
              <p className="text-xs sm:text-[13px] leading-relaxed text-ink-secondary">
                {plainInsight}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => navigate('/advisor')}>
                  <Bot className="h-3.5 w-3.5" />
                  {t.overview.askAdvisorCta}
                </Button>
                <Button variant="outline" size="sm" onClick={() => navigate('/simulator')}>
                  <Calculator className="h-3.5 w-3.5 text-brand" />
                  {t.overview.openSimulatorCta}
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Top Mandis Snapshot */}
          <Card className="flex-1">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2.5">
              <div>
                <CardTitle>Top Recorded Mandis</CardTitle>
                <CardDescription>
                  {districtFilter === 'ALL'
                    ? `Across Maharashtra (${districtMandis.length} active)`
                    : `${districtFilter} District`}
                </CardDescription>
              </div>
              <Button variant="ghost" size="sm" onClick={() => navigate('/mandis')}>
                View all
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </CardHeader>
            <CardContent className="pt-0 space-y-2">
              {districtMandis.length === 0 ? (
                <p className="py-6 text-center text-xs text-ink-muted">
                  No mandi records in the current filter.
                </p>
              ) : (
                districtMandis.slice(0, 4).map((mandi) => (
                  <button
                    key={mandi.apmcCode}
                    type="button"
                    onClick={() => {
                      setSelectedMandiCode(mandi.apmcCode)
                      navigate('/mandis')
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-lg border border-border bg-canvas/70 px-3.5 py-2.5 text-left transition-colors hover:border-brand-border hover:bg-brand-soft/40 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-ink">{mandi.name}</div>
                      <div className="text-[11px] text-ink-muted tabular-nums">
                        {mandi.district} · Obs {mandi.lastUpdated}
                      </div>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <div className="text-sm font-semibold text-brand">
                        {formatINR(mandi.modalPrice)}/qtl
                      </div>
                      <div className="text-[10.5px] text-ink-muted">
                        {mandi.minPrice != null && mandi.maxPrice != null
                          ? `${formatINR(mandi.minPrice)}–${formatINR(mandi.maxPrice)}`
                          : 'Min/Max N/A'}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}

import { useEffect, useMemo, useState } from 'react'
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
  CheckCircle2,
  Download,
  Globe2,
  Info,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react'
import { useMarket } from '@/context/useMarket'
import {
  apiClient,
  type ApiForecastReport,
  type ApiPriceIntelligence,
} from '@/lib/api'
import { ChartCard } from '@/components/shared/ChartCard'
import { StatCard } from '@/components/shared/StatCard'
import { ImpactBadge } from '@/components/shared/SignalBadge'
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn, downloadCsv, formatINR, formatNumberIN } from '@/lib/utils'

export function MarketIntelligencePage() {
  const {
    commodity,
    commodityId,
    intelligence,
    activeMandis,
    stateFilter,
    dataScope,
    viewState,
    backendConnected,
    resetFilters,
    refreshFeed,
  } = useMarket()

  const [selectedMandiCode, setSelectedMandiCode] = useState<string>('ALL')
  const [windowDays, setWindowDays] = useState<7 | 30>(30)
  const [priceIntelState, setPriceIntelState] = useState<ApiPriceIntelligence | null>(null)
  const [forecastReportState, setForecastReportState] = useState<ApiForecastReport | null>(null)
  const [loadingIntel, setLoadingIntel] = useState<boolean>(false)
  const [intelError, setIntelError] = useState<string | null>(null)

  const effectiveMandiCode = useMemo(
    () =>
      selectedMandiCode === 'ALL' || activeMandis.some((m) => m.apmcCode === selectedMandiCode)
        ? selectedMandiCode
        : 'ALL',
    [selectedMandiCode, activeMandis]
  )

  useEffect(() => {
    if (!backendConnected) return
    let cancelled = false

    async function fetchIntelligence() {
      setLoadingIntel(true)
      setIntelError(null)
      try {
        const [intelData, fcData] = await Promise.all([
          apiClient.getPriceIntelligence({
            commodity: commodityId,
            window_days: windowDays,
            mandi: effectiveMandiCode,
            state: stateFilter,
            data_classification: dataScope,
          }),
          // Forecasting ALWAYS runs strictly on genuine market records
          apiClient.getPriceForecast({
            commodity: commodityId,
            mandi: effectiveMandiCode,
            state: stateFilter,
          }),
        ])
        if (cancelled) return
        setPriceIntelState(intelData)
        setForecastReportState(fcData)
      } catch (err) {
        if (cancelled) return
        setIntelError(err instanceof Error ? err.message : 'Failed to load intelligence telemetry.')
      } finally {
        if (!cancelled) setLoadingIntel(false)
      }
    }

    fetchIntelligence()
    return () => {
      cancelled = true
    }
  }, [backendConnected, commodityId, windowDays, effectiveMandiCode, stateFilter, dataScope])

  const priceIntel = backendConnected ? priceIntelState : null
  const forecastReport = backendConnected ? forecastReportState : null

  const effectiveViewState =
    viewState !== 'ready'
      ? viewState
      : loadingIntel
        ? 'loading'
        : intelError
          ? 'error'
          : 'ready'

  const trendChartData = useMemo(() => {
    if (!priceIntel) return []
    return priceIntel.observations.map((pt) => ({
      date: pt.observation_date,
      label: new Date(`${pt.observation_date}T00:00:00`).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
      }),
      modalPrice: pt.modal_price,
      minPrice: pt.min_price ?? pt.modal_price,
      maxPrice: pt.max_price ?? pt.modal_price,
      arrivalTonnes: pt.arrival_tonnes,
    }))
  }, [priceIntel])

  const combinedForecastChartData = useMemo(() => {
    if (!forecastReport) return []
    const backtestRows = forecastReport.backtest.map((pt) => ({
      date: pt.observation_date,
      label: new Date(`${pt.observation_date}T00:00:00`).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
      }),
      actual: pt.actual_modal_price,
      xgbOos: pt.model_predicted_price,
      baseline: pt.baseline_predicted_price,
      forecast: null as number | null,
      lower: null as number | null,
      upper: null as number | null,
    }))

    const forwardRows = forecastReport.forecast_horizon.map((pt) => ({
      date: pt.forecast_date,
      label: new Date(`${pt.forecast_date}T00:00:00`).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
      }),
      actual: null as number | null,
      xgbOos: null as number | null,
      baseline: pt.baseline_price,
      forecast: pt.predicted_modal_price,
      lower: pt.lower_bound,
      upper: pt.upper_bound,
    }))

    return [...backtestRows, ...forwardRows]
  }, [forecastReport])

  const handleExportMandiWindowCsv = () => {
    if (!priceIntel) return
    downloadCsv(
      `krishinirnay-${commodity.id}-${windowDays}d-mandi-comparison.csv`,
      [
        'APMC Code',
        'Mandi Name',
        'District',
        'State',
        'Latest Date',
        'Latest Modal (INR/Qtl)',
        'Min (INR/Qtl)',
        'Max (INR/Qtl)',
        `${windowDays}D Avg Modal`,
        `${windowDays}D Change (%)`,
        'Daily Return Std (%)',
        'Latest Arrivals (Tonnes)',
      ],
      priceIntel.mandi_comparisons.map((m) => [
        m.apmc_code,
        m.mandi_name,
        m.district,
        m.state,
        m.latest_date,
        m.latest_modal_price,
        m.min_price ?? '',
        m.max_price ?? '',
        m.window_avg_modal_price,
        m.window_change_pct ?? '',
        m.daily_return_std_pct ?? '',
        m.latest_arrival_tonnes ?? '',
      ])
    )
  }

  const m = priceIntel?.metrics

  return (
    <div className="space-y-6">
      {/* Intelligence Header + Mandi & Window Controls */}
      <Card>
        <CardContent className="flex flex-col gap-4 p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1 min-w-0">
            <h2 className="text-base font-semibold text-ink">
              {commodity.name} Price Intelligence & Forecasting
            </h2>
            <p className="text-xs text-ink-secondary max-w-3xl leading-relaxed">
              {dataScope === 'synthetic_demo'
                ? `SYNTHETIC DEMO: ${intelligence.procurementNote}`
                : commodity.id === 'soybean'
                  ? 'Genuine AGMARKNET Maharashtra daily price history (2015–2025). Pooled XGBoost predicts the next available market observation within 1–7 calendar days across 134 eligible Tier-1/Tier-2 mandis.'
                  : 'Genuine AGMARKNET Maharashtra historical analytics. Trained XGBoost forecasting is currently available only for Soybean; other commodities display historical trends and cross-mandi comparisons.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {/* Target Mandi Selector */}
            <Select value={effectiveMandiCode} onValueChange={setSelectedMandiCode}>
              <SelectTrigger className="w-[210px]" aria-label="Select target mandi">
                <SelectValue placeholder="All Mandis" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Available Mandis</SelectItem>
                {activeMandis.map((mandi) => (
                  <SelectItem key={mandi.apmcCode} value={mandi.apmcCode}>
                    {mandi.name} ({mandi.apmcCode})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* 7-Day vs 30-Day Window Switch */}
            <div
              className="inline-flex h-9 items-center rounded-lg border border-border bg-surface-muted p-0.5"
              role="group"
              aria-label="Historical trend window"
            >
              {([7, 30] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setWindowDays(days)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                    windowDays === days
                      ? 'bg-surface text-ink shadow-2xs'
                      : 'text-ink-muted hover:text-ink'
                  )}
                >
                  {days}D View
                </button>
              ))}
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={handleExportMandiWindowCsv}
              disabled={!priceIntel || effectiveViewState !== 'ready'}
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </Button>
          </div>
        </CardContent>
      </Card>

      {!backendConnected && (
        <Card className="border-amber-border bg-amber-soft/50">
          <CardContent className="flex items-center gap-3 p-4 text-xs text-ink">
            <AlertCircle className="h-4 w-4 text-amber-text shrink-0" />
            <span>
              <strong>FastAPI backend is offline.</strong> Start{' '}
              <code className="font-mono bg-surface px-1.5 py-0.5 rounded border border-border">
                uvicorn app.main:app --app-dir backend --port 8000
              </code>{' '}
              to compute live 7D/30D price volatility, mandi comparisons, and chronological XGBoost vs. persistence baseline evaluation.
            </span>
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue="trends">
        <TabsList className="flex-wrap h-auto gap-1">
          <TabsTrigger value="trends">Price Trends & Volatility ({windowDays}D)</TabsTrigger>
          <TabsTrigger value="forecast">Forecasting & Validation</TabsTrigger>
          <TabsTrigger value="drivers">
            {dataScope === 'genuine' ? 'District Benchmarks' : 'Drivers & State Parity (Demo)'}
          </TabsTrigger>
          <TabsTrigger value="seasonality">12-Month Seasonality</TabsTrigger>
        </TabsList>

        {/* TAB 1: Historical Trends (7D/30D), Min/Max/Modal, Volatility & Mandi Comparison */}
        <TabsContent value="trends" className="space-y-6">
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label={`Latest Modal (${priceIntel?.mandi_code ?? 'Aggregate'})`}
              value={
                m?.latest_modal_price !== null && m?.latest_modal_price !== undefined
                  ? `${formatINR(m.latest_modal_price)}/qtl`
                  : '—'
              }
              deltaPct={m?.change_1d_pct ?? undefined}
              deltaLabel="1D change"
              subtext={
                m?.latest_min_price != null && m?.latest_max_price != null
                  ? `Min ${formatINR(m.latest_min_price)} · Max ${formatINR(m.latest_max_price)}`
                  : 'Min/Max unavailable'
              }
              viewState={effectiveViewState}
            />

            <StatCard
              label={`${windowDays}-Day Price Change`}
              value={
                (windowDays === 7 ? m?.change_7d_abs : m?.change_30d_abs) != null
                  ? `${(windowDays === 7 ? m!.change_7d_abs! : m!.change_30d_abs!) >= 0 ? '+' : ''}${formatINR(
                      windowDays === 7 ? m!.change_7d_abs! : m!.change_30d_abs!
                    )}`
                  : 'Insufficient history'
              }
              deltaPct={(windowDays === 7 ? m?.change_7d_pct : m?.change_30d_pct) ?? undefined}
              deltaLabel={`${windowDays}D shift`}
              subtext={
                m?.period_avg_modal_price != null
                  ? `${windowDays}D avg modal: ${formatINR(m.period_avg_modal_price)}/qtl`
                  : undefined
              }
              viewState={effectiveViewState}
            />

            <StatCard
              label={`Historical Volatility (${windowDays}D)`}
              value={
                m?.daily_return_std_pct != null ? `${m.daily_return_std_pct.toFixed(2)}%` : '—'
              }
              subtext={
                m?.annualized_volatility_pct != null
                  ? `Annualized: ${m.annualized_volatility_pct}% · CoV: ${m.coefficient_of_variation_pct ?? '—'}%`
                  : 'Need ≥3 observations'
              }
              icon={<Activity className="h-4 w-4" />}
              viewState={effectiveViewState}
            />

            <StatCard
              label={`${windowDays}D Range & Intraday Spread`}
              value={
                m?.period_min_price != null && m?.period_max_price != null
                  ? `${formatINR(m.period_min_price)} – ${formatINR(m.period_max_price)}`
                  : '—'
              }
              subtext={
                m?.avg_intraday_spread_pct != null
                  ? `Avg intraday spread: ${m.avg_intraday_spread_pct}% · ${priceIntel?.total_available_days ?? 0}d total`
                  : undefined
              }
              viewState={effectiveViewState}
            />
          </div>

          <ChartCard
            title={`${windowDays}-Day Min / Max / Modal Price Trend — ${priceIntel?.mandi_name ?? commodity.name}`}
            description={`Showing ${trendChartData.length} observed trading days (${priceIntel?.total_available_days ?? 0} total days in DB)`}
            viewState={effectiveViewState}
            isEmpty={trendChartData.length === 0}
            emptyTitle="No historical price observations available"
            emptyDescription="Connect the FastAPI backend or adjust your commodity/mandi selection."
            onReset={resetFilters}
            onRetry={refreshFeed}
            heightClass="h-80"
            footer={
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-brand" />
                    Modal Price
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-xs bg-brand/20 border border-brand/40" />
                    Min – Max Spread
                  </span>
                </div>
                <span>Source: {priceIntel?.observations[0]?.source ?? 'Historical CSV'}</span>
              </div>
            }
          >
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={trendChartData} margin={{ top: 12, right: 16, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="intelModalGrad" x1="0" y1="0" x2="0" y2="1">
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
                  minTickGap={20}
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
                  }}
                  formatter={(v, name) => {
                    const labels: Record<string, string> = {
                      modalPrice: 'Modal Price',
                      minPrice: 'Minimum Price',
                      maxPrice: 'Maximum Price',
                    }
                    return [`${formatINR(Number(v))}/qtl`, labels[String(name)] ?? String(name)]
                  }}
                />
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
                <Area
                  type="monotone"
                  dataKey="modalPrice"
                  stroke="#047857"
                  strokeWidth={2.2}
                  fill="url(#intelModalGrad)"
                  dot={windowDays === 7 ? { r: 3.5, fill: '#047857' } : false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </ChartCard>

          {/* Cross-Mandi Comparison Matrix */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle>
                Cross-Mandi Price & Volatility Comparison ({windowDays}D Window)
              </CardTitle>
              <CardDescription>
                Click any mandi row to inspect its specific trend and XGBoost/Baseline forecast evaluation
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-0">
              {effectiveViewState === 'loading' ? (
                <LoadingPanel heightClass="h-56" />
              ) : effectiveViewState === 'error' ? (
                <ErrorStatePanel onRetry={refreshFeed} className="h-56" />
              ) : !priceIntel || priceIntel.mandi_comparisons.length === 0 ? (
                <EmptyStatePanel onAction={resetFilters} className="h-56" />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-[11px] font-medium text-ink-muted">
                        <th className="py-2.5 pr-3">Mandi</th>
                        <th className="py-2.5 px-3 text-right">Latest Modal</th>
                        <th className="py-2.5 px-3 text-right">Min – Max</th>
                        <th className="py-2.5 px-3 text-right">{windowDays}D Avg</th>
                        <th className="py-2.5 px-3 text-right">{windowDays}D Change</th>
                        <th className="py-2.5 px-3 text-right">Daily Vol (Std)</th>
                        <th className="py-2.5 px-3 text-right">Arrivals</th>
                        <th className="py-2.5 pl-3 text-right">History Depth</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {priceIntel.mandi_comparisons.map((row) => {
                        const isSelected = effectiveMandiCode === row.apmc_code
                        return (
                          <tr
                            key={row.apmc_code}
                            onClick={() => setSelectedMandiCode(row.apmc_code)}
                            className={cn(
                              'cursor-pointer transition-colors',
                              isSelected ? 'bg-brand-soft/60' : 'hover:bg-surface-muted/60'
                            )}
                          >
                            <td className="py-2.5 pr-3">
                              <div className="font-semibold text-ink">{row.mandi_name}</div>
                              <div className="text-[11px] text-ink-muted">
                                {row.district}, {row.state} · <span className="font-mono">{row.apmc_code}</span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-semibold text-ink tabular-nums">
                              {formatINR(row.latest_modal_price)}
                            </td>
                            <td className="py-2.5 px-3 text-right text-ink-secondary tabular-nums">
                              {row.min_price != null && row.max_price != null
                                ? `${formatINR(row.min_price)} – ${formatINR(row.max_price)}`
                                : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-ink-secondary">
                              {formatINR(row.window_avg_modal_price)}
                            </td>
                            <td
                              className={cn(
                                'py-2.5 px-3 text-right font-medium tabular-nums',
                                (row.window_change_pct ?? 0) >= 0 ? 'text-brand' : 'text-danger-text'
                              )}
                            >
                              {row.window_change_pct != null
                                ? `${row.window_change_pct >= 0 ? '+' : ''}${row.window_change_pct}%`
                                : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-ink-secondary">
                              {row.daily_return_std_pct != null
                                ? `${row.daily_return_std_pct.toFixed(2)}%`
                                : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-right tabular-nums text-ink-secondary">
                              {row.latest_arrival_tonnes != null
                                ? `${formatNumberIN(row.latest_arrival_tonnes)} t`
                                : 'Not Reported'}
                            </td>
                            <td className="py-2.5 pl-3 text-right tabular-nums">
                              <Badge variant={row.total_observations >= 75 ? 'brand' : 'amber'}>
                                {row.total_observations}d
                              </Badge>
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
        </TabsContent>

        {/* TAB 2: Leakage-Free XGBoost vs Persistence Baseline Evaluation */}
        <TabsContent value="forecast" className="space-y-5">
          {effectiveViewState === 'loading' ? (
            <LoadingPanel heightClass="h-80" />
          ) : effectiveViewState === 'error' ? (
            <ErrorStatePanel onRetry={refreshFeed} className="h-80" />
          ) : !forecastReport ? (
            <EmptyStatePanel
              title="Forecast engine unavailable offline"
              description="Start the FastAPI backend to evaluate chronological rolling-origin XGBoost vs. persistence baseline."
              onAction={refreshFeed}
            />
          ) : (
            <>
              {/* Honest Model Status Banner */}
              <Card
                className={cn(
                  'border',
                  forecastReport.model_status === 'xgboost_ready'
                    ? 'border-brand-border bg-brand-soft/40'
                    : forecastReport.model_status === 'insufficient_data_baseline'
                      ? 'border-amber-border bg-amber-soft/50'
                      : 'border-danger-border bg-danger-soft/40'
                )}
              >
                <CardContent className="p-5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {forecastReport.model_status === 'xgboost_ready' ? (
                        <CheckCircle2 className="h-4 w-4 text-brand" />
                      ) : (
                        <AlertCircle className="h-4 w-4 text-amber-text" />
                      )}
                      <span className="text-sm font-semibold text-ink">
                        {forecastReport.model_name}
                      </span>
                      <Badge
                        variant={
                          forecastReport.model_status === 'xgboost_ready' ? 'brand' : 'amber'
                        }
                      >
                        {forecastReport.observations_count} / {forecastReport.sufficiency_threshold}d history
                      </Badge>
                    </div>
                    <span className="text-xs text-ink-muted">
                      Scope: <strong className="text-ink">{forecastReport.mandi_name}</strong>
                      {forecastReport.variety && forecastReport.grade && (
                        <> · {forecastReport.variety} ({forecastReport.grade})</>
                      )}
                      {forecastReport.origin_date && (
                        <> · Origin: <strong className="text-ink">{forecastReport.origin_date}</strong></>
                      )}
                      {forecastReport.synthetic_records_excluded > 0 && (
                        <> · {forecastReport.synthetic_records_excluded} synthetic excluded</>
                      )}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-ink-secondary">
                    {forecastReport.status_reason}
                  </p>
                  {forecastReport.forecast_horizon_label && (
                    <p className="text-[11px] font-medium text-brand">
                      Horizon Definition: {forecastReport.forecast_horizon_label}
                    </p>
                  )}
                </CardContent>
              </Card>

              {/* Real Evaluation Metrics (No Arbitrary Accuracy %) */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatCard
                  label="OOS Test MAE"
                  value={
                    forecastReport.evaluation.model_mae != null
                      ? `${formatINR(forecastReport.evaluation.model_mae)}/qtl`
                      : 'Unavailable'
                  }
                  subtext={`Last-Observed MAE: ${
                    forecastReport.evaluation.baseline_mae != null
                      ? `${formatINR(forecastReport.evaluation.baseline_mae)}/qtl`
                      : '—'
                  }`}
                />
                <StatCard
                  label="OOS Test RMSE"
                  value={
                    forecastReport.evaluation.model_rmse != null
                      ? `${formatINR(forecastReport.evaluation.model_rmse)}/qtl`
                      : 'Unavailable'
                  }
                  subtext={`Last-Observed RMSE: ${
                    forecastReport.evaluation.baseline_rmse != null
                      ? `${formatINR(forecastReport.evaluation.baseline_rmse)}/qtl`
                      : '—'
                  }`}
                />
                <StatCard
                  label="MAE Delta vs. Persistence"
                  value={
                    forecastReport.evaluation.mae_improvement_pct != null
                      ? `${forecastReport.evaluation.mae_improvement_pct >= 0 ? '+' : ''}${forecastReport.evaluation.mae_improvement_pct}%`
                      : '—'
                  }
                  subtext={
                    forecastReport.evaluation.beats_baseline === true
                      ? 'Beats persistence on trained Tier-1/2 markets'
                      : forecastReport.evaluation.beats_baseline === false
                        ? 'Did not beat persistence RMSE'
                        : 'No comparison'
                  }
                />
                <StatCard
                  label="Chronological Evaluation"
                  value={`${forecastReport.evaluation.test_observations} Test Obs`}
                  subtext={`${forecastReport.evaluation.folds_evaluated} validation split(s) · Zero future leakage`}
                />
              </div>

              {/* Backtest + Next-Obs Forecast Chart */}
              <ChartCard
                title={`Out-of-Sample Backtest & Next-Obs Projection (1–7d) (${forecastReport.mandi_name})`}
                description={forecastReport.evaluation.validation_method}
                isEmpty={combinedForecastChartData.length === 0}
                heightClass="h-84"
                footer={
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-4">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full bg-ink" />
                        Actual Modal
                      </span>
                      {forecastReport.model_status === 'xgboost_ready' && (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full bg-brand" />
                          XGBoost OOS / Next-Obs (1–7d)
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1.5">
                        <span className="h-0.5 w-3 border-t-2 border-dashed border-amber-text" />
                        Last-Observed Baseline
                      </span>
                      {forecastReport.evaluation.uncertainty_estimated && (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-xs bg-brand/20 border border-brand/40" />
                          Empirical 80% OOS Residual Band
                        </span>
                      )}
                    </div>
                  </div>
                }
              >
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={combinedForecastChartData}
                    margin={{ top: 12, right: 16, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="forecastBandGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#047857" stopOpacity={0.16} />
                        <stop offset="100%" stopColor="#047857" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 10.5, fill: '#64748B' }}
                      tickLine={false}
                      axisLine={{ stroke: '#E2E8F0' }}
                      minTickGap={18}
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
                      }}
                      formatter={(v, name) => {
                        if (v == null) return ['—', String(name)]
                        const map: Record<string, string> = {
                          actual: 'Actual Modal',
                          xgbOos: 'XGBoost OOS Backtest',
                          baseline: 'Persistence Baseline',
                          forecast: 'Next-Obs Forecast (1–7d)',
                          upper: 'Empirical 90th Quantile',
                          lower: 'Empirical 10th Quantile',
                        }
                        return [`${formatINR(Number(v))}/qtl`, map[String(name)] ?? String(name)]
                      }}
                    />
                    {forecastReport.evaluation.uncertainty_estimated && (
                      <>
                        <Area
                          type="monotone"
                          dataKey="upper"
                          stroke="none"
                          fill="url(#forecastBandGrad)"
                          isAnimationActive={false}
                        />
                        <Area
                          type="monotone"
                          dataKey="lower"
                          stroke="none"
                          fill="#FFFFFF"
                          fillOpacity={0.92}
                          isAnimationActive={false}
                        />
                      </>
                    )}
                    <Area
                      type="monotone"
                      dataKey="actual"
                      stroke="#0F172A"
                      strokeWidth={2}
                      fill="url(#forecastBandGrad)"
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="xgbOos"
                      stroke="#047857"
                      strokeWidth={1.8}
                      strokeDasharray="3 3"
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="baseline"
                      stroke="#92400E"
                      strokeWidth={1.5}
                      strokeDasharray="5 4"
                      dot={false}
                      isAnimationActive={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="forecast"
                      stroke="#065F46"
                      strokeWidth={2.5}
                      dot={{ r: 3.5, fill: '#065F46' }}
                      isAnimationActive={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </ChartCard>

              {/* Methodology & Uncertainty Explanation */}
              <Card>
                <CardContent className="flex items-start gap-3 p-4 text-xs text-ink-secondary">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand" />
                  <div className="space-y-1">
                    <div className="font-semibold text-ink">
                      Leakage-Free Feature & Uncertainty Methodology
                    </div>
                    <p className="leading-relaxed">
                      Features are strictly causal (`ret_1`, `ret_2`, `ret_3`, `ret_7`, lagged
                      moving-average deviations `dist_ma_7` / `dist_ma_14`, and 7D/14D rolling std
                      computed after shifting by 1 day) predicting 1-day price change relative to{' '}
                      `lag_1`. Evaluation MAE/RMSE measure 1-day-ahead error across expanding-window
                      rolling-origin folds; the 7-day forward curve projects recursively step-by-step.{' '}
                      {forecastReport.evaluation.uncertainty_note}
                    </p>
                  </div>
                </CardContent>
              </Card>
            </>
          )}
        </TabsContent>

        {/* TAB 3: District Benchmarks (Genuine) or Drivers & Regional Parity (Demo Only) */}
        <TabsContent value="drivers" className="space-y-5">
          {dataScope === 'genuine' ? (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <ChartCard
                className="xl:col-span-7"
                title="Maharashtra District Price Benchmarks"
                description={`Average genuine modal price by Maharashtra district (${commodity.name}, ₹/Quintal)`}
                viewState={effectiveViewState}
                isEmpty={(priceIntel?.district_benchmarks ?? []).length === 0}
                onReset={resetFilters}
                onRetry={refreshFeed}
                heightClass="h-80"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={priceIntel?.district_benchmarks ?? []}
                    margin={{ top: 14, right: 16, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="district"
                      tick={{ fontSize: 10.5, fill: '#64748B' }}
                      tickLine={false}
                      axisLine={{ stroke: '#E2E8F0' }}
                    />
                    <YAxis
                      domain={['dataMin - 150', 'dataMax + 150']}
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
                      }}
                      formatter={(v) => [`${formatINR(Number(v))}/qtl`, 'District Avg Modal']}
                    />
                    {commodity.msp !== null && (
                      <ReferenceLine
                        y={commodity.msp}
                        stroke="#92400E"
                        strokeDasharray="5 4"
                        strokeWidth={1.5}
                      />
                    )}
                    <Bar
                      dataKey="avg_modal_price"
                      fill="#047857"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={48}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </ChartCard>

              <Card className="xl:col-span-5">
                <CardHeader className="pb-3">
                  <CardTitle>District Coverage & Driver Transparency</CardTitle>
                  <CardDescription>
                    Genuine AGMARKNET observations by district (no synthetic driver weights)
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-2.5 pt-0">
                  <div className="rounded-lg border border-border bg-brand-soft/40 p-3 text-[11.5px] leading-relaxed text-ink-secondary">
                    AGMARKNET price tables report modal, min, and max prices only — no arrival volume
                    or verified demand/supply factor weights. Subjective factor scores are omitted in
                    Genuine Mode.
                  </div>
                  {(priceIntel?.district_benchmarks ?? []).slice(0, 6).map((db) => (
                    <div
                      key={db.district}
                      className="flex items-center justify-between rounded-lg border border-border bg-canvas/70 px-3 py-2 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-ink flex items-center gap-1.5">
                          {db.district}
                          {db.is_vidarbha_5 && (
                            <Badge variant="brand" className="text-[10px]">
                              Vidarbha-5
                            </Badge>
                          )}
                        </div>
                        <div className="text-[11px] text-ink-muted">
                          {db.markets_count} markets · {formatNumberIN(db.observations_count)} obs · Latest{' '}
                          {db.latest_date}
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="font-semibold text-ink">{formatINR(db.avg_modal_price)}</div>
                        <div className="text-[10.5px] text-ink-muted">
                          {db.msp_gap_pct != null
                            ? `${db.msp_gap_pct >= 0 ? '+' : ''}${db.msp_gap_pct}% vs MSP`
                            : 'No MSP ref'}
                        </div>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <ChartCard
                className="xl:col-span-7"
                title="Regional State Price Parity (SYNTHETIC DEMO)"
                description={`Synthetic demo modal comparison across 6 states (${commodity.name}, ₹/Quintal)`}
                viewState={viewState}
                onReset={resetFilters}
                onRetry={refreshFeed}
                heightClass="h-80"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={intelligence.regionalParity}
                    margin={{ top: 14, right: 16, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E1E5DD" vertical={false} />
                    <XAxis
                      dataKey="state"
                      tick={{ fontSize: 11, fill: '#6F7A72' }}
                      tickLine={false}
                      axisLine={{ stroke: '#E1E5DD' }}
                      tickFormatter={(s) =>
                        String(s)
                          .replace('Madhya Pradesh', 'MP')
                          .replace('Maharashtra', 'MH')
                          .replace('Uttar Pradesh', 'UP')
                      }
                    />
                    <YAxis
                      domain={['dataMin - 150', 'dataMax + 150']}
                      tick={{ fontSize: 11, fill: '#6F7A72' }}
                      tickLine={false}
                      axisLine={false}
                      width={58}
                      tickFormatter={(v) => `₹${formatNumberIN(Number(v))}`}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        borderColor: '#E1E5DD',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                      formatter={(v) => [`${formatINR(Number(v))}/qtl`, 'Demo State Modal Price']}
                    />
                    {commodity.msp !== null && (
                      <ReferenceLine
                        y={commodity.msp}
                        stroke="#8C560D"
                        strokeDasharray="5 4"
                        strokeWidth={1.5}
                      />
                    )}
                    <Bar
                      dataKey="modalPrice"
                      fill="#1B5E3A"
                      radius={[5, 5, 0, 0]}
                      maxBarSize={44}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </ChartCard>

              <Card className="xl:col-span-5">
                <CardHeader className="pb-3">
                  <CardTitle>Synthetic Demo Drivers</CardTitle>
                  <CardDescription>
                    Illustrative weights only (SYNTHETIC DEMO MODE)
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 pt-0">
                  {intelligence.drivers.map((drv) => (
                    <div
                      key={drv.id}
                      className="rounded-lg border border-border bg-canvas/70 p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-ink-muted">
                              {drv.category}
                            </span>
                            <ImpactBadge impact={drv.impact} />
                          </div>
                          <h4 className="mt-1 text-xs font-semibold text-ink">{drv.title}</h4>
                        </div>
                        <span className="text-xs font-semibold text-ink tabular-nums">
                          {drv.weightPct}%
                        </span>
                      </div>
                      <p className="text-[11.5px] leading-relaxed text-ink-secondary">{drv.detail}</p>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          )}
        </TabsContent>

        {/* TAB 4: Seasonality */}
        <TabsContent value="seasonality">
          {dataScope === 'genuine' ? (
            <ChartCard
              title={`12-Month Genuine Price Seasonality (${commodity.name})`}
              description="Multi-year monthly average modal price index (100 = multi-year genuine average). Arrival volume is omitted (N/A in AGMARKNET source)."
              viewState={effectiveViewState}
              isEmpty={(priceIntel?.monthly_price_seasonality ?? []).length === 0}
              onReset={resetFilters}
              onRetry={refreshFeed}
              heightClass="h-96"
            >
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={(priceIntel?.monthly_price_seasonality ?? []).map((s) => ({
                    month: s.month,
                    priceIndex: s.price_index,
                    avgModal: s.avg_modal_price,
                    observationsCount: s.observations_count,
                  }))}
                  margin={{ top: 14, right: 16, left: 0, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="seasonalModalGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#047857" stopOpacity={0.16} />
                      <stop offset="100%" stopColor="#047857" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    tickLine={false}
                    axisLine={{ stroke: '#E2E8F0' }}
                  />
                  <YAxis
                    domain={['auto', 'auto']}
                    tick={{ fontSize: 11, fill: '#64748B' }}
                    tickLine={false}
                    axisLine={false}
                    width={46}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E2E8F0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    formatter={(v, name) =>
                      String(name) === 'priceIndex'
                        ? [`${Number(v).toFixed(1)} (100=Avg)`, 'Genuine Price Index']
                        : [String(v), String(name)]
                    }
                  />
                  <ReferenceLine y={100} stroke="#64748B" strokeDasharray="4 4" />
                  <Area
                    type="monotone"
                    dataKey="priceIndex"
                    name="Price Index"
                    stroke="#047857"
                    strokeWidth={2.4}
                    fill="url(#seasonalModalGrad)"
                    dot={{ r: 3.5, fill: '#047857' }}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </ChartCard>
          ) : (
            <ChartCard
              title={`12-Month Seasonal Price vs. Arrival Index (${commodity.name} · SYNTHETIC DEMO)`}
              description="Synthetic demonstration curves indexed to 100 = annual average."
              viewState={viewState}
              onReset={resetFilters}
              onRetry={refreshFeed}
              heightClass="h-96"
            >
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={intelligence.seasonality}
                  margin={{ top: 14, right: 16, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E1E5DD" vertical={false} />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 11, fill: '#6F7A72' }}
                    tickLine={false}
                    axisLine={{ stroke: '#E1E5DD' }}
                  />
                  <YAxis tick={{ fontSize: 11, fill: '#6F7A72' }} tickLine={false} axisLine={false} width={42} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E1E5DD',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <ReferenceLine y={100} stroke="#6F7A72" strokeDasharray="4 4" />
                  <Bar
                    dataKey="arrivalIndex"
                    name="Arrival Index (Demo)"
                    fill="#C8D5CB"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={30}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="priceIndex"
                    name="Price Index (Demo)"
                    stroke="#1B5E3A"
                    strokeWidth={2.5}
                    dot={{ r: 3.5, fill: '#1B5E3A' }}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </ChartCard>
          )}
        </TabsContent>
      </Tabs>

      {/* Bottom Risk & Parity Summary Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card>
          <CardContent className="flex items-start gap-3 p-4">
            <div className="rounded-lg bg-brand-soft p-2 text-brand">
              <TrendingUp className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-ink">Moisture & Grade Rule</div>
              <p className="mt-1 text-[11.5px] text-ink-secondary leading-relaxed">
                Standard FAQ cutoff is {commodity.moistureStandardPct}%. Excess moisture attracts
                ₹90–160/qtl weighbridge deduction.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-start gap-3 p-4">
            <div className="rounded-lg bg-surface-muted p-2 text-ink-secondary">
              <Globe2 className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-ink">
                {dataScope === 'genuine' ? 'Dataset Provenance' : 'Export Parity Anchor (Demo)'}
              </div>
              <p className="mt-1 text-[11.5px] text-ink-secondary leading-relaxed">
                {dataScope === 'genuine'
                  ? `Genuine Maharashtra AGMARKNET Parquet dataset (${commodity.name} · ${
                      priceIntel?.total_available_days
                        ? `${formatNumberIN(priceIntel.total_available_days)} obs in active filter`
                        : 'historical quotes in ₹/quintal'
                    }).`
                  : `Synthetic FOB reference ~${formatINR(intelligence.exportParityInr)}/qtl (Demo Only).`}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-start gap-3 p-4">
            <div className="rounded-lg bg-amber-soft p-2 text-amber-text">
              <ShieldAlert className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-ink">Storage Carrying Cost</div>
              <p className="mt-1 text-[11.5px] text-ink-secondary leading-relaxed">
                Estimated warehouse & finance cost is ~{formatINR(commodity.storageCostPerQtlMonth)}
                /qtl/month with {commodity.storageShelfLifeDays}-day optimal shelf stability.
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

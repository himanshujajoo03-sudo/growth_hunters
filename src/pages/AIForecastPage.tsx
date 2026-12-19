import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { AlertCircle, ArrowRight, Bot, Calculator, Info, Sparkles, TrendingUp } from 'lucide-react'
import { COMMODITY_LIST } from '@/data/commodities'
import type { CommodityId } from '@/data/types'
import { useMarket } from '@/context/useMarket'
import { apiClient, type ApiForecastReport } from '@/lib/api'
import { CROP_NAMES_I18N, TRANSLATIONS } from '@/i18n/translations'
import { ChartCard } from '@/components/shared/ChartCard'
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

const SOYBEAN_QUICK_MANDIS = [
  { code: 'MH-WAS-WASHIM', label: 'Washim (Yellow · FAQ)' },
  { code: 'MH-BUL-MALKAPUR', label: 'Malkapur (Yellow · FAQ)' },
  { code: 'MH-WAS-MANGRULPEE', label: 'Mangrulpeer (Yellow · FAQ)' },
  { code: 'MH-AKO-AKOLA', label: 'Akola APMC' },
  { code: 'MH-AMR-AMRAVATI', label: 'Amravati APMC' },
]

export function AIForecastPage() {
  const navigate = useNavigate()
  const {
    commodityId,
    setCommodityId,
    selectedMandiCode,
    setSelectedMandiCode,
    activeMandis,
    backendConnected,
    viewState,
    refreshFeed,
    language,
  } = useMarket()

  const t = TRANSLATIONS[language]
  const cropNames = CROP_NAMES_I18N[language]

  const [gradeFilter, setGradeFilter] = useState<'AUTO' | 'FAQ' | 'Non-FAQ'>('AUTO')
  const [fetchState, setFetchState] = useState<{
    key: string
    data: ApiForecastReport | null
    error: boolean
  }>({ key: '', data: null, error: false })

  // Ensure Soybean shows an informative trained series immediately unless user picked a specific mandi
  const effectiveMandi =
    commodityId === 'soybean'
      ? selectedMandiCode !== 'ALL'
        ? selectedMandiCode
        : 'MH-WAS-WASHIM'
      : selectedMandiCode !== 'ALL'
        ? selectedMandiCode
        : undefined

  const requestKey = `${commodityId}|${effectiveMandi ?? 'ALL'}|${gradeFilter}`

  useEffect(() => {
    if (!backendConnected) return
    let cancelled = false
    apiClient
      .getPriceForecast({
        commodity: commodityId,
        mandi: effectiveMandi,
        grade: commodityId === 'soybean' && gradeFilter !== 'AUTO' ? gradeFilter : undefined,
      })
      .then((res) => {
        if (!cancelled) setFetchState({ key: requestKey, data: res, error: false })
      })
      .catch(() => {
        if (!cancelled) setFetchState({ key: requestKey, data: null, error: true })
      })

    return () => {
      cancelled = true
    }
  }, [backendConnected, commodityId, effectiveMandi, gradeFilter, requestKey])

  const loading = backendConnected && fetchState.key !== requestKey
  const fetchError = backendConnected && fetchState.key === requestKey && fetchState.error
  const report = backendConnected && fetchState.key === requestKey ? fetchState.data : null

  const chartData = useMemo(() => {
    if (!report) return []
    const backtestRows = Array.isArray(report.backtest) ? report.backtest : []
    const horizonRows = Array.isArray(report.forecast_horizon) ? report.forecast_horizon : []
    const pts = backtestRows.slice(-30).map((b) => ({
      label: b.observation_date.slice(5),
      actual: b.actual_modal_price,
      xgbOos: b.model_predicted_price,
      baseline: b.baseline_predicted_price,
      forecast: null as number | null,
    }))
    if (horizonRows.length > 0 && pts.length > 0) {
      const last = pts[pts.length - 1]
      pts[pts.length - 1] = { ...last, forecast: last.actual }
      const nextPt = horizonRows[0]
      pts.push({
        label: `Next (${nextPt.forecast_date.slice(5)})`,
        actual: null as unknown as number,
        xgbOos: null,
        baseline: nextPt.baseline_price,
        forecast: nextPt.predicted_modal_price,
      })
    }
    return pts
  }, [report])

  const effectiveViewState =
    viewState !== 'ready'
      ? viewState
      : loading
        ? 'loading'
        : fetchError
          ? 'error'
          : 'ready'

  const deltaPct =
    report?.predicted_delta != null &&
    report?.last_observed_modal_price != null &&
    report.last_observed_modal_price > 0
      ? (report.predicted_delta / report.last_observed_modal_price) * 100
      : null

  return (
    <div className="space-y-6">
      {/* Crop, Mandi & Grade Controls */}
      <Card>
        <CardContent className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-semibold text-ink">{t.forecast.title}</h2>
                <Badge variant="info" className="text-[10.5px]">
                  Soybean Only
                </Badge>
              </div>
              <p className="text-xs text-ink-secondary">{t.forecast.subtitle}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Select value={commodityId} onValueChange={(v) => setCommodityId(v as CommodityId)}>
                <SelectTrigger className="w-[170px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {COMMODITY_LIST.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {cropNames[c.id]} {c.id === 'soybean' ? '· ML Ready' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {commodityId === 'soybean' && (
                <>
                  <Select
                    value={effectiveMandi ?? 'MH-WAS-WASHIM'}
                    onValueChange={setSelectedMandiCode}
                  >
                    <SelectTrigger className="w-[225px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SOYBEAN_QUICK_MANDIS.map((m) => (
                        <SelectItem key={m.code} value={m.code}>
                          {m.label}
                        </SelectItem>
                      ))}
                      {activeMandis
                        .filter((m) => !SOYBEAN_QUICK_MANDIS.some((q) => q.code === m.apmcCode))
                        .slice(0, 60)
                        .map((m) => (
                          <SelectItem key={m.apmcCode} value={m.apmcCode}>
                            {m.name} ({m.district})
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>

                  <Select
                    value={gradeFilter}
                    onValueChange={(v) => setGradeFilter(v as 'AUTO' | 'FAQ' | 'Non-FAQ')}
                  >
                    <SelectTrigger className="w-[130px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="AUTO">Grade: Auto</SelectItem>
                      <SelectItem value="FAQ">Grade: FAQ</SelectItem>
                      <SelectItem value="Non-FAQ">Grade: Non-FAQ</SelectItem>
                    </SelectContent>
                  </Select>
                </>
              )}
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-info-border bg-info-soft/45 px-3.5 py-2.5 text-xs text-ink">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-info" />
            <span>{t.forecast.horizonNotice}</span>
          </div>
        </CardContent>
      </Card>

      {/* Main Content */}
      {effectiveViewState === 'loading' ? (
        <LoadingPanel heightClass="h-80" rows={5} />
      ) : effectiveViewState === 'error' ? (
        <ErrorStatePanel onRetry={refreshFeed} className="h-72" />
      ) : !report ? (
        <EmptyStatePanel
          title="Backend connection required for model inference"
          description="Start the FastAPI backend on port 8000 to inspect trained Soybean XGBoost predictions."
          onAction={refreshFeed}
          className="h-64"
        />
      ) : commodityId !== 'soybean' || report.model_status !== 'xgboost_ready' ? (
        <Card>
          <CardContent className="p-8 max-w-2xl mx-auto text-center space-y-4">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-amber-border bg-amber-soft text-amber-text">
              <AlertCircle className="h-5 w-5" />
            </div>
            <div className="space-y-2">
              <h3 className="text-base font-semibold text-ink">
                {commodityId !== 'soybean'
                  ? `${cropNames[commodityId]} — ${t.forecast.otherCropTitle}`
                  : `Forecast Unavailable for ${report.mandi_name}`}
              </h3>
              <p className="text-xs sm:text-sm text-ink-secondary leading-relaxed">
                {report.status_reason || t.forecast.otherCropBody}
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2.5 pt-2">
              <Button onClick={() => navigate('/trends')}>
                <TrendingUp className="h-3.5 w-3.5" />
                Explore {cropNames[commodityId]} Price Trends
              </Button>
              {commodityId !== 'soybean' && (
                <Button variant="outline" onClick={() => setCommodityId('soybean')}>
                  <Sparkles className="h-3.5 w-3.5 text-brand" />
                  Switch to Soybean Forecast
                </Button>
              )}
              {commodityId === 'soybean' && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setGradeFilter('AUTO')
                    setSelectedMandiCode('MH-WAS-WASHIM')
                  }}
                >
                  Load Washim Eligible Series
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* 4 Forecast Hero Cards */}
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
            <Card className="h-full">
              <CardContent className="flex h-full flex-col justify-between p-5">
                <div className="text-xs font-medium text-ink-muted">Last Observed Modal Price</div>
                <div className="mt-2.5 text-2xl font-semibold text-ink tabular-nums">
                  {report.last_observed_modal_price != null
                    ? `${formatINR(report.last_observed_modal_price)}/qtl`
                    : '—'}
                </div>
                <div className="mt-3 text-xs text-ink-secondary tabular-nums">
                  Origin Date: <strong className="text-ink">{report.origin_date}</strong>
                </div>
              </CardContent>
            </Card>

            <Card className="h-full border-info-border bg-info-soft/35">
              <CardContent className="flex h-full flex-col justify-between p-5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-info">
                    Predicted Next-Observation Price
                  </span>
                  <InfoTooltip
                    text={t.overview.forecastHorizonTooltip}
                    label="Explain next-observation prediction"
                  />
                </div>
                <div className="mt-2.5 flex items-baseline gap-2">
                  <span className="text-2xl font-semibold text-ink tabular-nums">
                    {report.predicted_modal_price != null
                      ? `${formatINR(report.predicted_modal_price)}/qtl`
                      : '—'}
                  </span>
                </div>
                <div className="mt-3 text-xs text-ink-secondary tabular-nums">
                  Series: {report.variety} ({report.grade})
                </div>
              </CardContent>
            </Card>

            <Card className="h-full">
              <CardContent className="flex h-full flex-col justify-between p-5">
                <div className="text-xs font-medium text-ink-muted">Predicted Price Change</div>
                <div
                  className={cn(
                    'mt-2.5 text-2xl font-semibold tabular-nums',
                    (report.predicted_delta ?? 0) >= 0 ? 'text-brand' : 'text-amber-text'
                  )}
                >
                  {report.predicted_delta != null
                    ? `${report.predicted_delta >= 0 ? '+' : ''}${formatINR(report.predicted_delta)}/qtl`
                    : '—'}
                </div>
                <div className="mt-3 text-xs text-ink-secondary tabular-nums">
                  {deltaPct != null
                    ? `${deltaPct >= 0 ? '+' : ''}${deltaPct.toFixed(2)}% expected shift`
                    : 'Relative to origin close'}
                </div>
              </CardContent>
            </Card>

            <Card className="h-full">
              <CardContent className="flex h-full flex-col justify-between p-5">
                <div className="text-xs font-medium text-ink-muted">
                  Out-of-Sample Model Accuracy
                </div>
                <div className="mt-2.5 text-2xl font-semibold text-ink tabular-nums">
                  {report.evaluation.model_mae != null
                    ? `MAE ${formatINR(report.evaluation.model_mae)}`
                    : '—'}
                </div>
                <div className="mt-3 text-xs text-ink-secondary tabular-nums">
                  Baseline MAE:{' '}
                  {report.evaluation.baseline_mae != null
                    ? formatINR(report.evaluation.baseline_mae)
                    : '—'}{' '}
                  ({formatNumberIN(report.evaluation.test_observations)} test obs)
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Backtest & Next-Obs Trajectory Chart */}
          <ChartCard
            title={`Soybean Out-of-Sample Performance & Next-Obs Forecast (${report.mandi_name})`}
            description={`${report.evaluation.validation_method} · Variety: ${report.variety} (${report.grade})`}
            isEmpty={chartData.length === 0}
            heightClass="h-84"
            footer={
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-ink" /> Actual Modal
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-brand" /> XGBoost OOS / Next-Obs (1–7d)
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-0.5 w-3 border-t-2 border-dashed border-amber-text" />
                    Last-Observed Baseline
                  </span>
                </div>
                <span>Horizon: 1–7 calendar days (not fixed 7d)</span>
              </div>
            }
          >
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 12, right: 16, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="forecastPageFill" x1="0" y1="0" x2="0" y2="1">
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
                    const labels: Record<string, string> = {
                      actual: 'Actual Modal Price',
                      xgbOos: 'XGBoost Backtest',
                      baseline: 'Last-Observed Baseline',
                      forecast: 'Next-Obs Forecast (1–7d)',
                    }
                    return [`${formatINR(Number(v))}/qtl`, labels[String(name)] ?? String(name)]
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="actual"
                  stroke="#0F172A"
                  strokeWidth={2}
                  fill="url(#forecastPageFill)"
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
                  stroke="#D97706"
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
                  dot={{ r: 4, fill: '#065F46' }}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </ChartCard>

          {/* Understandable Model Limitations & Action Links */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle>How to Interpret This Forecast & Model Limits</CardTitle>
              <CardDescription>{report.status_reason}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-1 text-xs text-ink-secondary">
              <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 list-disc pl-4">
                <li>
                  Trained on <strong>134 eligible Tier-1/Tier-2 Maharashtra mandis (144 series)</strong>{' '}
                  across 2015–2022 Train, 2023 Validation, and 2024–2025 Unseen Test (<strong>Test MAE ₹73.89</strong>{' '}
                  vs <strong>₹79.01/qtl</strong> persistence pooled).
                </li>
                <li>
                  Evaluated chronologically on future time periods of known mandis — does{' '}
                  <strong>not</strong> claim generalization to unseen markets or crops.
                </li>
                <li>
                  Many mandis switched reported grade from <strong>FAQ to Non-FAQ</strong> in early 2025;
                  check the Origin Date ({report.origin_date}) before acting.
                </li>
                <li>
                  Predictions are statistical estimates based purely on historical price sequences and
                  never guarantee future spot returns.
                </li>
              </ul>

              <div className="flex flex-wrap gap-2 pt-1">
                <Button size="sm" onClick={() => navigate('/advisor')}>
                  <Bot className="h-3.5 w-3.5" />
                  Discuss This Forecast with AI Advisor
                </Button>
                <Button variant="outline" size="sm" onClick={() => navigate('/simulator')}>
                  <Calculator className="h-3.5 w-3.5 text-brand" />
                  Test in Hold vs Sell Calculator
                  <ArrowRight className="h-3 w-3" />
                </Button>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}

import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { AlertCircle, CheckCircle2, Download, RotateCcw } from 'lucide-react'
import { COMMODITY_LIST } from '@/data/commodities'
import type { CommodityId } from '@/data/types'
import { useMarket } from '@/context/useMarket'
import { apiClient, type ApiForecastReport } from '@/lib/api'
import {
  calculateThreeScenarios,
  type CashUrgencyLevel,
} from '@/lib/marketCalculations'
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
import { Slider } from '@/components/ui/slider'
import { cn, downloadCsv, formatINR, formatNumberIN } from '@/lib/utils'

interface RouterSimPrefill {
  quantityQtl?: number
  transportCostPerQtl?: number
  handlingCostPerQtl?: number
}

export function DecisionSimulatorPage() {
  const { commodity } = useMarket()
  const location = useLocation()
  const prefill = (location.state as RouterSimPrefill | null) ?? null
  return <DecisionSimulatorWorkspace key={commodity.id} prefill={prefill} />
}

function DecisionSimulatorWorkspace({ prefill }: { prefill: RouterSimPrefill | null }) {
  const {
    commodity,
    commodityId,
    setCommodityId,
    activeMandis,
    selectedSimulatorMandiId,
    setSelectedSimulatorMandiId,
    dataScope,
    backendConnected,
    backendLoading,
    viewState,
    refreshFeed,
    resetFilters,
  } = useMarket()

  const effectiveViewState = viewState !== 'ready' ? viewState : backendLoading ? 'loading' : 'ready'

  const fallbackMandi = activeMandis[0]
  const activeMandi =
    activeMandis.find((m) => m.id === selectedSimulatorMandiId) ?? fallbackMandi

  // Interactive inputs
  const [quantityQtl, setQuantityQtl] = useState<number>(prefill?.quantityQtl ?? 100)
  const [currentPriceOverride, setCurrentPriceOverride] = useState<string>('')
  const [futurePriceText, setFuturePriceText] = useState<string>('')
  const [futurePriceEdited, setFuturePriceEdited] = useState<boolean>(false)
  const [storageCostPerMonth, setStorageCostPerMonth] = useState<number>(
    commodity.storageCostPerQtlMonth
  )
  const [transportCostPerQtl, setTransportCostPerQtl] = useState<number>(
    prefill?.transportCostPerQtl ?? 50
  )
  const [handlingCostPerQtl, setHandlingCostPerQtl] = useState<number>(
    prefill?.handlingCostPerQtl ?? activeMandi?.hammaliPerQtl ?? 25
  )
  const [storageDurationDays, setStorageDurationDays] = useState<number>(30)
  const [cashUrgency, setCashUrgency] = useState<CashUrgencyLevel>('medium')
  const [partialSellPct, setPartialSellPct] = useState<number>(50)

  // Fetch backend model forecast (if available) to pre-populate Estimated Future Price
  const [forecastReport, setForecastReport] = useState<ApiForecastReport | null>(null)

  useEffect(() => {
    if (!backendConnected) return
    let cancelled = false
    apiClient
      .getPriceForecast({
        commodity: commodityId,
        mandi: activeMandi?.apmcCode,
      })
      .then((rep) => {
        if (!cancelled) setForecastReport(rep)
      })
      .catch(() => {
        if (!cancelled) setForecastReport(null)
      })
    return () => {
      cancelled = true
    }
  }, [backendConnected, commodityId, activeMandi?.apmcCode])

  const effectiveForecast = backendConnected ? forecastReport : null
  const modelSuggestedFuturePrice = useMemo(() => {
    const pts = effectiveForecast?.forecast_horizon ?? []
    if (pts.length === 0) return null
    return Math.round(pts[pts.length - 1].predicted_modal_price)
  }, [effectiveForecast])

  const defaultCurrentPrice =
    activeMandi?.modalPrice ??
    (dataScope === 'synthetic_demo' ? commodity.benchmarkModal : 0)
  const effectiveCurrentPrice =
    currentPriceOverride.trim() !== '' && Number(currentPriceOverride) > 0
      ? Number(currentPriceOverride)
      : defaultCurrentPrice

  const effectiveFuturePriceText = futurePriceEdited
    ? futurePriceText
    : modelSuggestedFuturePrice !== null
      ? String(modelSuggestedFuturePrice)
      : ''

  const effectiveFuturePrice =
    effectiveFuturePriceText.trim() !== '' && Number(effectiveFuturePriceText) > 0
      ? Number(effectiveFuturePriceText)
      : null

  const futurePriceSourceLabel = useMemo(() => {
    if (effectiveFuturePrice === null) return 'Not Provided'
    if (futurePriceEdited) return 'User Assumption'
    if (effectiveForecast?.model_status === 'xgboost_ready') {
      const originTxt = effectiveForecast.origin_date ? ` from ${effectiveForecast.origin_date}` : ''
      return `XGBoost Next-Obs (1–7d${originTxt}, MAE ₹${effectiveForecast.evaluation.model_mae})`
    }
    if (effectiveForecast?.model_status === 'insufficient_data_baseline') {
      return 'Last-Observed Baseline (Insufficient History)'
    }
    return 'User Assumption'
  }, [effectiveFuturePrice, futurePriceEdited, effectiveForecast])

  const mandiFeePct = activeMandi?.mandiFeePct ?? 1.5

  const comparison = useMemo(
    () =>
      calculateThreeScenarios({
        quantityQtl,
        currentSellingPricePerQtl: effectiveCurrentPrice,
        estimatedFuturePricePerQtl: effectiveFuturePrice,
        storageCostPerQtlMonth: storageCostPerMonth,
        transportCostPerQtl,
        handlingCostPerQtl,
        mandiFeePct,
        storageDurationDays,
        partialSellPct,
        cashUrgency,
      }),
    [
      quantityQtl,
      effectiveCurrentPrice,
      effectiveFuturePrice,
      storageCostPerMonth,
      transportCostPerQtl,
      handlingCostPerQtl,
      mandiFeePct,
      storageDurationDays,
      partialSellPct,
      cashUrgency,
    ]
  )

  const barChartData = useMemo(
    () => [
      {
        name: '1. Sell Now',
        netReturn: comparison.immediate.netReturn ?? 0,
        immediateCash: comparison.immediate.immediateCashInflow,
      },
      {
        name: '2. Store All',
        netReturn: comparison.storeAll.netReturn ?? 0,
        immediateCash: comparison.storeAll.immediateCashInflow,
      },
      {
        name: `3. Partial (${partialSellPct}%)`,
        netReturn: comparison.partial.netReturn ?? 0,
        immediateCash: comparison.partial.immediateCashInflow,
      },
    ],
    [comparison, partialSellPct]
  )

  const durationCurve = useMemo(() => {
    return [0, 15, 30, 45, 60, 90, 120].map((d) => {
      const res = calculateThreeScenarios({
        quantityQtl,
        currentSellingPricePerQtl: effectiveCurrentPrice,
        estimatedFuturePricePerQtl: effectiveFuturePrice,
        storageCostPerQtlMonth: storageCostPerMonth,
        transportCostPerQtl,
        handlingCostPerQtl,
        mandiFeePct,
        storageDurationDays: d,
        partialSellPct,
        cashUrgency,
      })
      return {
        dayLabel: d === 0 ? 'Now' : `${d}d`,
        immediateNet: res.immediate.netReturn ?? 0,
        storeAllNet: res.storeAll.netReturn,
        partialNet: res.partial.netReturn,
      }
    })
  }, [
    quantityQtl,
    effectiveCurrentPrice,
    effectiveFuturePrice,
    storageCostPerMonth,
    transportCostPerQtl,
    handlingCostPerQtl,
    mandiFeePct,
    partialSellPct,
    cashUrgency,
  ])

  const resetAll = () => {
    setQuantityQtl(100)
    setCurrentPriceOverride('')
    setFuturePriceEdited(false)
    setFuturePriceText('')
    setStorageCostPerMonth(commodity.storageCostPerQtlMonth)
    setTransportCostPerQtl(50)
    setHandlingCostPerQtl(activeMandi?.hammaliPerQtl ?? 25)
    setStorageDurationDays(30)
    setCashUrgency('medium')
    setPartialSellPct(50)
  }

  const handleExportCsv = () => {
    downloadCsv(
      `krishinirnay-3-scenario-${commodity.id}-${storageDurationDays}d.csv`,
      [
        'Line Item',
        '1. Sell Immediately',
        '2. Store & Sell Later',
        `3. Partial Sell (${partialSellPct}% Now / ${100 - partialSellPct}% Stored)`,
      ],
      [
        ['Target Mandi', activeMandi?.name ?? 'Benchmark', activeMandi?.name ?? 'Benchmark', activeMandi?.name ?? 'Benchmark'],
        ['Gross Revenue (INR)', comparison.immediate.grossRevenue ?? 'N/A', comparison.storeAll.grossRevenue ?? 'N/A', comparison.partial.grossRevenue ?? 'N/A'],
        ['Market Charges (INR)', comparison.immediate.marketCharges ?? 'N/A', comparison.storeAll.marketCharges ?? 'N/A', comparison.partial.marketCharges ?? 'N/A'],
        ['Transport Cost (INR)', comparison.immediate.transportCost ?? 'N/A', comparison.storeAll.transportCost ?? 'N/A', comparison.partial.transportCost ?? 'N/A'],
        ['Handling Cost (INR)', comparison.immediate.handlingCost ?? 'N/A', comparison.storeAll.handlingCost ?? 'N/A', comparison.partial.handlingCost ?? 'N/A'],
        ['Storage Cost (INR)', comparison.immediate.storageCost ?? 'N/A', comparison.storeAll.storageCost ?? 'N/A', comparison.partial.storageCost ?? 'N/A'],
        ['Immediate Cash Released (INR)', comparison.immediate.immediateCashInflow, comparison.storeAll.immediateCashInflow, comparison.partial.immediateCashInflow],
        ['Estimated Net Return (INR)', comparison.immediate.netReturn ?? 'N/A', comparison.storeAll.netReturn ?? 'N/A', comparison.partial.netReturn ?? 'N/A'],
      ]
    )
  }

  return (
    <div className="space-y-6">
      {/* Slim Assumption / Non-Guarantee Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-border bg-amber-soft/50 px-4 py-2.5 text-xs text-ink">
        <div className="flex items-start sm:items-center gap-2 min-w-0">
          <AlertCircle className="mt-0.5 sm:mt-0 h-3.5 w-3.5 shrink-0 text-amber-text" />
          <span className="leading-relaxed">
            <strong>Assumptions Notice:</strong> Future-price scenarios are estimates or model forecasts — not guaranteed prices.
          </span>
        </div>
        <span className="text-[11px] font-medium text-amber-text leading-relaxed tabular-nums">
          Future Price: {futurePriceSourceLabel}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Interactive Simulator Inputs */}
        <Card className="xl:col-span-5">
          <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-3">
            <div>
              <CardTitle>3-Scenario Decision Inputs</CardTitle>
              <CardDescription>
                All inputs update immediate, store, and partial-sell net returns live
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={resetAll}>
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </Button>
          </CardHeader>

          <CardContent className="space-y-4 pt-1 text-xs">
            {/* Commodity & Target Mandi */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-ink-secondary">
                  Mandi (Fee: {mandiFeePct}%)
                </label>
                <Select
                  value={activeMandi?.id ?? ''}
                  onValueChange={setSelectedSimulatorMandiId}
                  disabled={activeMandis.length === 0}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select mandi" />
                  </SelectTrigger>
                  <SelectContent>
                    {activeMandis.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.name} (₹{m.modalPrice}/qtl)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Quantity */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-ink">Quantity (Quintals)</span>
                <Input
                  type="number"
                  min={1}
                  max={10000}
                  value={quantityQtl}
                  onChange={(e) => setQuantityQtl(Math.max(1, Number(e.target.value) || 1))}
                  className="h-7 w-24 text-right text-xs tabular-nums"
                />
              </div>
              <Slider
                value={[Math.min(1000, quantityQtl)]}
                min={10}
                max={1000}
                step={10}
                onValueChange={([v]) => setQuantityQtl(v)}
              />
            </div>

            {/* Current & Future Selling Price */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-ink-secondary">
                  Current Selling Price (₹/Qtl)
                </label>
                <Input
                  type="number"
                  min={1}
                  placeholder={String(defaultCurrentPrice)}
                  value={currentPriceOverride}
                  onChange={(e) => setCurrentPriceOverride(e.target.value)}
                  className="h-8 text-xs tabular-nums"
                />
                <span className="block text-[10px] text-ink-muted">
                  Default from mandi: {formatINR(defaultCurrentPrice)}/qtl
                </span>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <label className="text-[11px] font-medium text-ink-secondary">
                    Est. Future Price (₹/Qtl)
                  </label>
                  {futurePriceEdited && modelSuggestedFuturePrice !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        setFuturePriceEdited(false)
                        setFuturePriceText('')
                      }}
                      className="text-[10px] text-brand hover:underline cursor-pointer"
                    >
                      Use Forecast
                    </button>
                  )}
                </div>
                <Input
                  type="number"
                  min={0}
                  placeholder="Optional / unavailable"
                  value={effectiveFuturePriceText}
                  onChange={(e) => {
                    setFuturePriceEdited(true)
                    setFuturePriceText(e.target.value)
                  }}
                  className="h-8 text-xs tabular-nums"
                />
                <span className="block text-[10px] text-ink-muted">
                  Clear field to inspect unavailable-forecast state
                </span>
              </div>
            </div>

            {/* Costs: Storage, Transport, Handling */}
            <div className="grid grid-cols-3 gap-2.5 border-t border-border pt-3">
              <div className="space-y-1">
                <label className="text-[10.5px] font-medium text-ink-secondary">
                  Storage (₹/Qtl/Mo)
                </label>
                <Input
                  type="number"
                  min={0}
                  value={storageCostPerMonth}
                  onChange={(e) => setStorageCostPerMonth(Math.max(0, Number(e.target.value) || 0))}
                  className="h-8 text-xs tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10.5px] font-medium text-ink-secondary">
                  Transport (₹/Qtl)
                </label>
                <Input
                  type="number"
                  min={0}
                  value={transportCostPerQtl}
                  onChange={(e) => setTransportCostPerQtl(Math.max(0, Number(e.target.value) || 0))}
                  className="h-8 text-xs tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10.5px] font-medium text-ink-secondary">
                  Handling (₹/Qtl)
                </label>
                <Input
                  type="number"
                  min={0}
                  value={handlingCostPerQtl}
                  onChange={(e) => setHandlingCostPerQtl(Math.max(0, Number(e.target.value) || 0))}
                  className="h-8 text-xs tabular-nums"
                />
              </div>
            </div>

            {/* Storage Duration */}
            <div className="space-y-2 border-t border-border pt-3">
              <div className="flex items-center justify-between">
                <span className="font-medium text-ink">Storage Duration</span>
                <span className="font-semibold text-brand tabular-nums">
                  {storageDurationDays} Days
                </span>
              </div>
              <Slider
                value={[storageDurationDays]}
                min={0}
                max={120}
                step={5}
                onValueChange={([v]) => setStorageDurationDays(v)}
              />
            </div>

            {/* Cash Urgency & Partial Split */}
            <div className="space-y-3 border-t border-border pt-3">
              <div className="space-y-1.5">
                <span className="block font-medium text-ink">Cash Urgency</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['low', 'medium', 'high'] as CashUrgencyLevel[]).map((level) => (
                    <button
                      key={level}
                      type="button"
                      onClick={() => setCashUrgency(level)}
                      className={cn(
                        'rounded-lg border py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer',
                        cashUrgency === level
                          ? 'border-brand-border bg-brand-soft text-brand'
                          : 'border-border bg-surface text-ink-secondary hover:bg-surface-muted'
                      )}
                    >
                      {level}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-ink">Partial Sale Split (Now / Stored)</span>
                  <span className="font-semibold tabular-nums text-ink">
                    {partialSellPct}% / {100 - partialSellPct}%
                  </span>
                </div>
                <Slider
                  value={[partialSellPct]}
                  min={10}
                  max={90}
                  step={5}
                  onValueChange={([v]) => setPartialSellPct(v)}
                />
              </div>
            </div>

            <Button
              variant="outline"
              size="sm"
              className="w-full"
              onClick={handleExportCsv}
              disabled={effectiveViewState !== 'ready'}
            >
              <Download className="h-3.5 w-3.5" />
              Export 3-Scenario Comparison (CSV)
            </Button>
          </CardContent>
        </Card>

        {/* Right: 3-Scenario Outputs, Charts & Ledger */}
        <div className="space-y-5 xl:col-span-7">
          {/* 3 Scenario Cards */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {[comparison.immediate, comparison.storeAll, comparison.partial].map((sc) => {
              const isPreferred = comparison.recommendedByUrgencyAndReturn === sc.id
              return (
                <Card
                  key={sc.id}
                  className={cn(
                    'transition-colors',
                    isPreferred && 'border-info-border bg-info-soft/35'
                  )}
                >
                  <CardContent className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-ink">{sc.label}</span>
                      {isPreferred && (
                        <Badge variant="info" className="text-[10px] py-0 px-1.5">
                          Suggested
                        </Badge>
                      )}
                    </div>

                    {effectiveViewState === 'loading' ? (
                      <div className="py-2 text-xs text-ink-muted">Loading mandi benchmark...</div>
                    ) : sc.available && sc.netReturn !== null ? (
                      <>
                        <div className="text-xl font-semibold text-ink tabular-nums">
                          {formatINR(sc.netReturn)}
                        </div>
                        <div className="text-[11px] text-ink-muted tabular-nums">
                          {formatINR(sc.netPerQtl ?? 0)}/qtl net · Cash now:{' '}
                          <strong className="text-ink">
                            {formatINR(sc.immediateCashInflow)}
                          </strong>
                        </div>
                        {sc.id !== 'immediate' && sc.deltaVsImmediate !== null && (
                          <div
                            className={cn(
                              'text-[11px] font-medium tabular-nums',
                              sc.deltaVsImmediate >= 0 ? 'text-brand' : 'text-danger-text'
                            )}
                          >
                            {sc.deltaVsImmediate >= 0 ? '+' : ''}
                            {formatINR(sc.deltaVsImmediate)} vs. immediate sell
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="py-2 text-xs text-ink-muted">
                        {sc.id === 'immediate'
                          ? 'Enter a spot selling price and quantity to compute immediate return.'
                          : 'Future price unavailable — enter an estimated future price to model this scenario.'}
                      </div>
                    )}
                  </CardContent>
                </Card>
              )
            })}
          </div>

          {/* Urgency & Guidance Callout */}
          {effectiveViewState === 'ready' && (
            <Card className="border-info-border/80 bg-surface">
              <CardContent className="flex items-start gap-2.5 p-4 text-xs">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-info" />
                <div>
                  <span className="font-semibold text-ink">
                    Decision Guidance (Cash Urgency: {cashUrgency.toUpperCase()}):
                  </span>{' '}
                  <span className="text-ink-secondary">{comparison.guidanceNote}</span>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Charts: Side-by-side Bar + Duration Sensitivity */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <ChartCard
              title="Scenario Net Return vs. Immediate Cash"
              description="Total estimated net return vs. cash unlocked on Day 0"
              viewState={effectiveViewState}
              onReset={resetFilters}
              onRetry={refreshFeed}
              heightClass="h-60"
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barChartData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 10.5, fill: '#64748B' }} tickLine={false} axisLine={{ stroke: '#E2E8F0' }} />
                  <YAxis
                    tick={{ fontSize: 10.5, fill: '#64748B' }}
                    tickLine={false}
                    axisLine={false}
                    width={62}
                    tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E2E8F0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    formatter={(v, name) => [
                      formatINR(Number(v)),
                      name === 'netReturn' ? 'Est. Total Net Return' : 'Day-0 Cash Inflow',
                    ]}
                  />
                  <Bar
                    dataKey="netReturn"
                    fill="#047857"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={42}
                    isAnimationActive={false}
                  />
                  <Bar
                    dataKey="immediateCash"
                    fill="#64748B"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={42}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard
              title="Duration Sensitivity (0–120 Days)"
              description="Net return decay from storage carrying costs across holding periods"
              viewState={effectiveViewState}
              isEmpty={effectiveFuturePrice === null}
              emptyTitle="Enter an estimated future price"
              emptyDescription="Duration sensitivity requires an assumed or forecasted future price."
              heightClass="h-60"
            >
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={durationCurve} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="dayLabel" tick={{ fontSize: 10.5, fill: '#64748B' }} tickLine={false} axisLine={{ stroke: '#E2E8F0' }} />
                  <YAxis
                    domain={['auto', 'auto']}
                    tick={{ fontSize: 10.5, fill: '#64748B' }}
                    tickLine={false}
                    axisLine={false}
                    width={62}
                    tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E2E8F0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                    formatter={(v, name) => [
                      formatINR(Number(v)),
                      name === 'storeAllNet' ? 'Store All' : 'Partial Sell',
                    ]}
                  />
                  <ReferenceLine
                    y={comparison.immediate.netReturn ?? 0}
                    stroke="#64748B"
                    strokeDasharray="4 4"
                  />
                  <Line
                    type="monotone"
                    dataKey="storeAllNet"
                    stroke="#047857"
                    strokeWidth={2.2}
                    dot={{ r: 3 }}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="partialNet"
                    stroke="#2563EB"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                    dot={{ r: 2.5 }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          {/* 3-Scenario Comparison Table */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle>3-Scenario Financial Ledger</CardTitle>
              <CardDescription>
                {formatNumberIN(quantityQtl)} Qtl · Current {formatINR(effectiveCurrentPrice)}/qtl
                {effectiveFuturePrice !== null
                  ? ` vs. Assumed/Forecast Future ${formatINR(effectiveFuturePrice)}/qtl`
                  : ''}
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-0">
              {effectiveViewState === 'loading' ? (
                <LoadingPanel heightClass="h-44" />
              ) : effectiveViewState === 'error' ? (
                <ErrorStatePanel onRetry={refreshFeed} className="h-44" />
              ) : effectiveViewState === 'empty' ? (
                <EmptyStatePanel onAction={resetFilters} className="h-44" />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-[11px] font-medium text-ink-muted">
                        <th className="py-2 pr-3">Line Item</th>
                        <th className="py-2 px-3 text-right">1. Sell Now</th>
                        <th className="py-2 px-3 text-right">2. Store Later</th>
                        <th className="py-2 pl-3 text-right">
                          3. Partial ({partialSellPct}%/{100 - partialSellPct}%)
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70 tabular-nums">
                      <tr>
                        <td className="py-2 pr-3 text-ink-secondary">Gross Revenue</td>
                        <td className="py-2 px-3 text-right font-medium">
                          {comparison.immediate.grossRevenue !== null
                            ? formatINR(comparison.immediate.grossRevenue)
                            : '—'}
                        </td>
                        <td className="py-2 px-3 text-right font-medium">
                          {comparison.storeAll.grossRevenue !== null
                            ? formatINR(comparison.storeAll.grossRevenue)
                            : 'Unavailable'}
                        </td>
                        <td className="py-2 pl-3 text-right font-medium">
                          {comparison.partial.grossRevenue !== null
                            ? formatINR(comparison.partial.grossRevenue)
                            : 'Unavailable'}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 pr-3 text-ink-secondary">
                          Market Charges ({mandiFeePct}%)
                        </td>
                        <td className="py-2 px-3 text-right text-danger-text">
                          -{formatINR(comparison.immediate.marketCharges ?? 0)}
                        </td>
                        <td className="py-2 px-3 text-right text-danger-text">
                          {comparison.storeAll.marketCharges !== null
                            ? `-${formatINR(comparison.storeAll.marketCharges)}`
                            : '—'}
                        </td>
                        <td className="py-2 pl-3 text-right text-danger-text">
                          {comparison.partial.marketCharges !== null
                            ? `-${formatINR(comparison.partial.marketCharges)}`
                            : '—'}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 pr-3 text-ink-secondary">
                          Transport + Handling
                        </td>
                        <td className="py-2 px-3 text-right text-danger-text">
                          -
                          {formatINR(
                            (comparison.immediate.transportCost ?? 0) +
                              (comparison.immediate.handlingCost ?? 0)
                          )}
                        </td>
                        <td className="py-2 px-3 text-right text-danger-text">
                          {comparison.storeAll.transportCost !== null
                            ? `-${formatINR(
                                comparison.storeAll.transportCost +
                                  (comparison.storeAll.handlingCost ?? 0)
                              )}`
                            : '—'}
                        </td>
                        <td className="py-2 pl-3 text-right text-danger-text">
                          {comparison.partial.transportCost !== null
                            ? `-${formatINR(
                                comparison.partial.transportCost +
                                  (comparison.partial.handlingCost ?? 0)
                              )}`
                            : '—'}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 pr-3 text-ink-secondary">
                          Storage Cost ({storageDurationDays}d)
                        </td>
                        <td className="py-2 px-3 text-right text-ink-muted">₹0</td>
                        <td className="py-2 px-3 text-right text-danger-text">
                          {comparison.storeAll.storageCost !== null
                            ? `-${formatINR(comparison.storeAll.storageCost)}`
                            : '—'}
                        </td>
                        <td className="py-2 pl-3 text-right text-danger-text">
                          {comparison.partial.storageCost !== null
                            ? `-${formatINR(comparison.partial.storageCost)}`
                            : '—'}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 pr-3 text-ink-secondary">Day-0 Cash Released</td>
                        <td className="py-2 px-3 text-right font-medium">
                          {formatINR(comparison.immediate.immediateCashInflow)}
                        </td>
                        <td className="py-2 px-3 text-right text-ink-muted">₹0</td>
                        <td className="py-2 pl-3 text-right font-medium">
                          {formatINR(comparison.partial.immediateCashInflow)}
                        </td>
                      </tr>
                      <tr className="bg-canvas font-semibold text-ink">
                        <td className="py-2.5 pr-3">Estimated Net Return</td>
                        <td className="py-2.5 px-3 text-right">
                          {comparison.immediate.netReturn !== null
                            ? formatINR(comparison.immediate.netReturn)
                            : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right text-brand">
                          {comparison.storeAll.netReturn !== null
                            ? formatINR(comparison.storeAll.netReturn)
                            : 'Unavailable'}
                        </td>
                        <td className="py-2.5 pl-3 text-right text-brand">
                          {comparison.partial.netReturn !== null
                            ? formatINR(comparison.partial.netReturn)
                            : 'Unavailable'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}

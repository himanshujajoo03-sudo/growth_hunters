import { useEffect, useMemo, useState } from 'react'
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Activity, Calendar, Download } from 'lucide-react'
import { COMMODITY_LIST } from '@/data/commodities'
import type { CommodityId, DateRangeKey } from '@/data/types'
import { useMarket } from '@/context/useMarket'
import { apiClient, type ApiPriceIntelligence } from '@/lib/api'
import { CROP_NAMES_I18N, TRANSLATIONS } from '@/i18n/translations'
import { ChartCard } from '@/components/shared/ChartCard'
import { StatCard } from '@/components/shared/StatCard'
import { InfoTooltip } from '@/components/shared/InfoTooltip'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn, downloadCsv, formatINR, formatNumberIN } from '@/lib/utils'

const DATE_RANGES: { key: DateRangeKey; days: number }[] = [
  { key: '7D', days: 7 },
  { key: '30D', days: 30 },
  { key: '90D', days: 90 },
  { key: '1Y', days: 365 },
]

export function PriceTrendsPage() {
  const {
    commodity,
    commodityId,
    setCommodityId,
    dateRange,
    setDateRange,
    stateFilter,
    selectedMandiCode,
    setSelectedMandiCode,
    dataScope,
    activeMandis,
    backendConnected,
    viewState,
    refreshFeed,
    resetFilters,
    language,
  } = useMarket()

  const t = TRANSLATIONS[language]
  const cropNames = CROP_NAMES_I18N[language]
  const [showMinMaxBand, setShowMinMaxBand] = useState(true)
  const [fetchState, setFetchState] = useState<{
    key: string
    data: ApiPriceIntelligence | null
    error: boolean
  }>({ key: '', data: null, error: false })

  const windowDays = DATE_RANGES.find((d) => d.key === dateRange)?.days ?? 30
  const requestKey = `${commodityId}|${windowDays}|${selectedMandiCode}|${stateFilter}|${dataScope}`

  useEffect(() => {
    if (!backendConnected) return
    let cancelled = false
    apiClient
      .getPriceIntelligence({
        commodity: commodityId,
        window_days: windowDays,
        mandi: selectedMandiCode !== 'ALL' ? selectedMandiCode : undefined,
        state: stateFilter,
        data_classification: dataScope,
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
  }, [backendConnected, commodityId, windowDays, selectedMandiCode, stateFilter, dataScope, requestKey])

  const loading = backendConnected && fetchState.key !== requestKey
  const fetchError = backendConnected && fetchState.key === requestKey && fetchState.error
  const priceIntel = backendConnected && fetchState.key === requestKey ? fetchState.data : null

  const effectiveViewState =
    viewState !== 'ready'
      ? viewState
      : loading
        ? 'loading'
        : fetchError
          ? 'error'
          : 'ready'

  const chartData = useMemo(() => {
    const obs = Array.isArray(priceIntel?.observations) ? priceIntel.observations : []
    return obs.map((pt) => {
      const d = new Date(`${pt.observation_date}T00:00:00`)
      return {
        date: pt.observation_date,
        label: d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }),
        modalPrice: pt.modal_price,
        minPrice: pt.min_price,
        maxPrice: pt.max_price,
      }
    })
  }, [priceIntel])

  const m = priceIntel?.metrics
  const windowChangeAbs =
    windowDays <= 7
      ? m?.change_7d_abs
      : m?.change_30d_abs ?? m?.change_7d_abs
  const windowChangePct =
    windowDays <= 7
      ? m?.change_7d_pct
      : m?.change_30d_pct ?? m?.change_7d_pct

  const handleExportCsv = () => {
    const obs = Array.isArray(priceIntel?.observations) ? priceIntel.observations : []
    if (obs.length === 0) return
    downloadCsv(
      `krishinirnay-trends-${commodityId}-${dateRange}.csv`,
      ['Date', 'Modal Price (INR/Qtl)', 'Min Price (INR/Qtl)', 'Max Price (INR/Qtl)', 'Source'],
      obs.map((o) => [
        o.observation_date,
        o.modal_price,
        o.min_price ?? '',
        o.max_price ?? '',
        o.source,
      ])
    )
  }

  return (
    <div className="space-y-6">
      {/* Controls & Historical Disclosure Card */}
      <Card>
        <CardContent className="p-5 sm:p-6 space-y-4">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-base sm:text-lg font-semibold text-ink">{t.trends.title}</h2>
              <p className="text-xs text-ink-secondary">{t.trends.subtitle}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Select value={commodityId} onValueChange={(v) => setCommodityId(v as CommodityId)}>
                <SelectTrigger className="w-full sm:w-[155px]">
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

              <Select value={selectedMandiCode} onValueChange={setSelectedMandiCode}>
                <SelectTrigger className="w-full sm:w-[215px]">
                  <SelectValue placeholder={t.overview.allMandis} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">{t.overview.allMandis}</SelectItem>
                  {activeMandis.map((mandi) => (
                    <SelectItem key={mandi.apmcCode} value={mandi.apmcCode}>
                      {mandi.name} ({mandi.district})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <div
                className="inline-flex h-9 items-center rounded-lg border border-border bg-surface-muted p-0.5"
                role="group"
                aria-label="Date range"
              >
                {DATE_RANGES.map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    onClick={() => setDateRange(r.key)}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-xs font-medium tabular-nums transition-colors cursor-pointer',
                      dateRange === r.key
                        ? 'bg-surface text-ink shadow-2xs'
                        : 'text-ink-muted hover:text-ink'
                    )}
                  >
                    {r.key}
                  </button>
                ))}
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={handleExportCsv}
                disabled={!priceIntel || effectiveViewState !== 'ready'}
              >
                <Download className="h-3.5 w-3.5" />
                CSV
              </Button>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-border bg-canvas px-3.5 py-2 text-xs text-ink-secondary">
            <Calendar className="h-3.5 w-3.5 shrink-0 text-brand" />
            <span>{t.trends.historicalNotice}</span>
          </div>
        </CardContent>
      </Card>

      {/* 4 Summary Metrics */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Latest Modal Price"
          value={
            m?.latest_modal_price != null ? `${formatINR(m.latest_modal_price)}/qtl` : '—'
          }
          deltaPct={m?.change_1d_pct ?? undefined}
          deltaLabel="1-obs shift"
          subtext={m?.latest_date ? `Observed on ${m.latest_date}` : 'No observations'}
          viewState={effectiveViewState}
        />

        <StatCard
          label={`${dateRange} Price Change`}
          value={
            windowChangeAbs != null
              ? `${windowChangeAbs >= 0 ? '+' : ''}${formatINR(windowChangeAbs)}`
              : '—'
          }
          deltaPct={windowChangePct ?? undefined}
          subtext={
            m?.period_avg_modal_price != null
              ? `Window avg: ${formatINR(m.period_avg_modal_price)}/qtl`
              : 'Needs sufficient points'
          }
          viewState={effectiveViewState}
        />

        <StatCard
          label={`${dateRange} Low – High Range`}
          value={
            m?.period_min_price != null && m?.period_max_price != null
              ? `${formatINR(m.period_min_price)} – ${formatINR(m.period_max_price)}`
              : '—'
          }
          subtext={
            m?.avg_intraday_spread_pct != null
              ? `Avg intraday spread: ${m.avg_intraday_spread_pct}%`
              : 'Min/Max quote span'
          }
          viewState={effectiveViewState}
        />

        <StatCard
          label="Daily Volatility (Std Dev)"
          value={m?.daily_return_std_pct != null ? `${m.daily_return_std_pct.toFixed(2)}%` : '—'}
          subtext={`${priceIntel?.observations.length ?? 0} window obs · ${formatNumberIN(
            priceIntel?.total_available_days ?? 0
          )} total days`}
          icon={<Activity className="h-4 w-4" />}
          viewState={effectiveViewState}
        />
      </div>

      {/* Interactive Main Historical Chart */}
      <ChartCard
        title={`${cropNames[commodityId]} Historical Price Trend (${dateRange})`}
        description={`${priceIntel?.mandi_name ?? 'Maharashtra'} · Historical modal, minimum, and maximum prices (₹/Quintal)`}
        viewState={effectiveViewState}
        isEmpty={chartData.length === 0}
        emptyTitle="No historical data for this selection"
        emptyDescription="Connect the FastAPI backend or choose All Available Mandis."
        onReset={resetFilters}
        onRetry={refreshFeed}
        heightClass="h-84"
        action={
          <button
            type="button"
            onClick={() => setShowMinMaxBand((v) => !v)}
            className={cn(
              'rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
              showMinMaxBand
                ? 'border-brand-border bg-brand-soft text-brand'
                : 'border-border bg-surface text-ink-secondary hover:text-ink'
            )}
          >
            {showMinMaxBand ? 'Hide Min–Max Band' : 'Show Min–Max Band'}
          </button>
        }
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-brand" />
                Modal Price
              </span>
              {showMinMaxBand && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-brand/20 border border-brand/40" />
                  Min–Max Intraday Range
                </span>
              )}
              {commodity.msp !== null && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-3 border-t-2 border-dashed border-amber-text" />
                  MSP ({formatINR(commodity.msp)})
                </span>
              )}
            </div>
            <span>Historical AGMARKNET observations</span>
          </div>
        }
      >
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chartData} margin={{ top: 12, right: 16, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="trendsModalFill" x1="0" y1="0" x2="0" y2="1">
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
              minTickGap={22}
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
                if (v == null) return ['N/A', String(name)]
                const labels: Record<string, string> = {
                  modalPrice: 'Modal Price',
                  minPrice: 'Minimum Price',
                  maxPrice: 'Maximum Price',
                }
                return [`${formatINR(Number(v))}/qtl`, labels[String(name)] ?? String(name)]
              }}
            />
            {showMinMaxBand && (
              <>
                <Area
                  type="monotone"
                  dataKey="maxPrice"
                  stroke="none"
                  fill="#047857"
                  fillOpacity={0.08}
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
            )}
            {commodity.msp !== null && (
              <ReferenceLine
                y={commodity.msp}
                stroke="#D97706"
                strokeDasharray="5 4"
                strokeWidth={1.5}
              />
            )}
            <Area
              type="monotone"
              dataKey="modalPrice"
              stroke="#047857"
              strokeWidth={2.3}
              fill="url(#trendsModalFill)"
              dot={windowDays <= 7 ? { r: 3.5, fill: '#047857' } : false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </ChartCard>

      {/* District Benchmarks + Multi-Year Monthly Seasonality */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <ChartCard
          className="lg:col-span-6"
          title="District Average Modal Prices (Maharashtra)"
          description={`Historical average modal rate across Maharashtra districts (${cropNames[commodityId]})`}
          viewState={effectiveViewState}
          isEmpty={(priceIntel?.district_benchmarks ?? []).length === 0}
          onReset={resetFilters}
          onRetry={refreshFeed}
          heightClass="h-72"
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={(priceIntel?.district_benchmarks ?? []).slice(0, 10)}
              margin={{ top: 14, right: 12, left: 0, bottom: 0 }}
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
                formatter={(v) => [`${formatINR(Number(v))}/qtl`, 'District Avg Modal']}
              />
              <Bar
                dataKey="avg_modal_price"
                fill="#047857"
                radius={[6, 6, 0, 0]}
                maxBarSize={42}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          className="lg:col-span-6"
          title="12-Month Seasonal Price Index (2015–2025)"
          description="100 = multi-year average price. Arrival volume excluded (unavailable in source)."
          viewState={effectiveViewState}
          isEmpty={(priceIntel?.monthly_price_seasonality ?? []).length === 0}
          onReset={resetFilters}
          onRetry={refreshFeed}
          heightClass="h-72"
          action={
            <InfoTooltip
              text="Shows which calendar months historically traded above (>100) or below (<100) the multi-year average modal price."
              label="Seasonal index explanation"
            />
          }
        >
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={(priceIntel?.monthly_price_seasonality ?? []).map((s) => ({
                month: s.month,
                priceIndex: s.price_index,
              }))}
              margin={{ top: 14, right: 12, left: 0, bottom: 0 }}
            >
              <defs>
                <linearGradient id="trendsSeasonalFill" x1="0" y1="0" x2="0" y2="1">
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
                width={44}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  borderColor: '#E2E8F0',
                  borderRadius: '8px',
                  fontSize: '12px',
                }}
                formatter={(v) => [`${Number(v).toFixed(1)} (100=Avg)`, 'Seasonal Price Index']}
              />
              <ReferenceLine y={100} stroke="#64748B" strokeDasharray="4 4" />
              <Area
                type="monotone"
                dataKey="priceIndex"
                stroke="#047857"
                strokeWidth={2.2}
                fill="url(#trendsSeasonalFill)"
                dot={{ r: 3, fill: '#047857' }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
    </div>
  )
}

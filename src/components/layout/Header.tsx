import { useLocation } from 'react-router-dom'
import { Calendar, Languages, Menu, RefreshCw, Wheat } from 'lucide-react'
import { COMMODITY_LIST } from '@/data/commodities'
import type { CommodityId } from '@/data/types'
import { useMarket } from '@/context/useMarket'
import { CROP_NAMES_I18N, TRANSLATIONS, type AppLanguage } from '@/i18n/translations'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn, formatINR } from '@/lib/utils'

const LANG_OPTIONS: { value: AppLanguage; short: string }[] = [
  { value: 'en', short: 'EN' },
  { value: 'hi', short: 'हिन्दी' },
  { value: 'mr', short: 'मराठी' },
]

export function Header({ onOpenMobile }: { onOpenMobile: () => void }) {
  const { pathname } = useLocation()
  const {
    commodityId,
    setCommodityId,
    dataScope,
    viewState,
    refreshFeed,
    backendConnected,
    commodityComparisons,
    language,
    setLanguage,
  } = useMarket()

  const t = TRANSLATIONS[language]
  const cropNames = CROP_NAMES_I18N[language]

  const titles: Record<string, string> = {
    '/': t.nav.overview,
    '/mandis': t.nav.mandis,
    '/trends': t.nav.trends,
    '/intelligence': t.nav.trends,
    '/forecast': t.nav.forecast,
    '/advisor': t.nav.advisor,
    '/trust': t.nav.trust,
    '/simulator': t.nav.simulator,
  }

  const pageTitle = titles[pathname] ?? t.nav.overview
  const activeComp = commodityComparisons.find((c) => c.commodity_slug === commodityId)
  const latestObsDate = activeComp?.latest_date

  return (
    <header className="sticky top-0 z-20 border-b border-border bg-surface/95 backdrop-blur-sm">
      <div className="flex h-16 flex-nowrap items-center justify-between gap-3 px-4 sm:px-6">
        {/* Left: Mobile Drawer Button + Page Title + Freshness Indicator */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobile}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-ink-secondary hover:bg-surface-muted lg:hidden cursor-pointer"
            aria-label="Open menu"
          >
            <Menu className="h-4 w-4" />
          </button>

          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="truncate text-base font-semibold tracking-tight text-ink sm:text-lg">
              {pageTitle}
            </h1>
            {dataScope === 'synthetic_demo' ? (
              <Badge variant="amber" className="hidden md:inline-flex text-[10px] whitespace-nowrap">
                Demo Preview Data
              </Badge>
            ) : (
              <span className="hidden xl:inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-2.5 py-0.5 text-[11px] font-medium text-ink-secondary tabular-nums whitespace-nowrap">
                <Calendar className="h-3 w-3 text-brand" />
                {latestObsDate ? `Latest: ${latestObsDate} · Historical` : t.freshnessBadge}
              </span>
            )}
          </div>
        </div>

        {/* Right: Quick Crop Switcher + Trilingual Switch + Refresh */}
        <div className="flex flex-nowrap items-center gap-2 shrink-0 whitespace-nowrap">
          <Select value={commodityId} onValueChange={(v) => setCommodityId(v as CommodityId)}>
            <SelectTrigger
              className="hidden sm:flex w-[196px] h-9 whitespace-nowrap"
              aria-label="Select crop"
            >
              <div className="flex items-center gap-1.5 truncate">
                <Wheat className="h-3.5 w-3.5 text-brand shrink-0" />
                <SelectValue />
              </div>
            </SelectTrigger>
            <SelectContent>
              {COMMODITY_LIST.map((item) => {
                const liveComp = commodityComparisons.find((c) => c.commodity_slug === item.id)
                const priceTxt =
                  dataScope === 'genuine' && backendConnected && liveComp?.latest_modal_price != null
                    ? formatINR(liveComp.latest_modal_price)
                    : dataScope === 'synthetic_demo' && item.benchmarkModal != null
                      ? formatINR(item.benchmarkModal)
                      : null
                return (
                  <SelectItem key={item.id} value={item.id}>
                    <span className="font-medium">{cropNames[item.id]}</span>
                    {priceTxt && (
                      <span className="ml-1.5 text-ink-muted tabular-nums">({priceTxt})</span>
                    )}
                  </SelectItem>
                )
              })}
            </SelectContent>
          </Select>

          <div
            className="inline-flex h-9 shrink-0 items-center rounded-lg border border-border bg-surface-muted p-0.5"
            role="group"
            aria-label="Language"
          >
            <Languages className="mx-1.5 h-3.5 w-3.5 text-ink-muted hidden sm:block shrink-0" />
            {LANG_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setLanguage(opt.value)}
                className={cn(
                  'rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap',
                  language === opt.value
                    ? 'bg-surface text-ink shadow-2xs'
                    : 'text-ink-muted hover:text-ink'
                )}
              >
                {opt.short}
              </button>
            ))}
          </div>

          <Button
            variant="outline"
            size="icon"
            onClick={refreshFeed}
            title="Refresh data"
            aria-label="Refresh data"
            className="shrink-0 h-9 w-9"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', viewState === 'loading' && 'animate-spin')} />
          </Button>
        </div>
      </div>
    </header>
  )
}

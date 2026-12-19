import { useLocation } from 'react-router-dom'
import { Menu, RefreshCw } from 'lucide-react'
import { useMarket } from '@/context/useMarket'
import { TRANSLATIONS, type AppLanguage } from '@/i18n/translations'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const LANG_OPTIONS: { value: AppLanguage; short: string }[] = [
  { value: 'en', short: 'EN' },
  { value: 'hi', short: 'हिन्दी' },
  { value: 'mr', short: 'मराठी' },
]

export function Header({ onOpenMobile }: { onOpenMobile: () => void }) {
  const { pathname } = useLocation()
  const {
    commodityId,
    dataScope,
    setDataScope,
    viewState,
    refreshFeed,
    commodityComparisons,
    language,
    setLanguage,
  } = useMarket()

  const t = TRANSLATIONS[language]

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
  const comparisonsList = Array.isArray(commodityComparisons) ? commodityComparisons : []
  const activeComp = comparisonsList.find((c) => c.commodity_slug === commodityId)
  const latestObsDate = activeComp?.latest_date

  return (
    <header className="sticky top-0 z-20 border-b border-border bg-surface">
      <div className="flex h-14 flex-nowrap items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        {/* Left: Mobile Drawer Button + Page Title + Quiet Freshness Indicator */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobile}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-surface text-ink-secondary hover:bg-surface-muted lg:hidden cursor-pointer"
            aria-label="Open menu"
          >
            <Menu className="h-4 w-4" />
          </button>

          <div className="flex items-baseline gap-2.5 min-w-0">
            <h1 className="truncate text-[15px] font-semibold tracking-tight text-ink">
              {pageTitle}
            </h1>
            {dataScope === 'synthetic_demo' ? (
              <button
                type="button"
                onClick={() => setDataScope('genuine')}
                className="hidden sm:inline text-xs font-medium text-amber-text hover:underline cursor-pointer whitespace-nowrap"
              >
                Demo mode · Switch to genuine
              </button>
            ) : (
              latestObsDate && (
                <span className="hidden sm:inline text-xs text-ink-muted tabular-nums whitespace-nowrap">
                  Latest quote {latestObsDate} · Historical
                </span>
              )
            )}
          </div>
        </div>

        {/* Right: Clean Language Toggle + Refresh */}
        <div className="flex flex-nowrap items-center gap-2 shrink-0 whitespace-nowrap">
          <div
            className="inline-flex h-8 shrink-0 items-center rounded-lg border border-border bg-canvas p-0.5"
            role="group"
            aria-label="Language"
          >
            {LANG_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setLanguage(opt.value)}
                className={cn(
                  'rounded-md px-2 py-1 text-[11.5px] font-medium transition-colors cursor-pointer whitespace-nowrap',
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
            variant="ghost"
            size="icon"
            onClick={refreshFeed}
            title="Refresh data"
            aria-label="Refresh data"
            className="shrink-0 h-8 w-8 text-ink-secondary hover:text-ink"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', viewState === 'loading' && 'animate-spin')} />
          </Button>
        </div>
      </div>
    </header>
  )
}

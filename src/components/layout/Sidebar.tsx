import { NavLink } from 'react-router-dom'
import {
  Bot,
  LayoutDashboard,
  MapPin,
  ShieldCheck,
  Sparkles,
  Sprout,
  TrendingUp,
  X,
} from 'lucide-react'
import { cn, formatNumberIN } from '@/lib/utils'
import { useMarket, type UserPersona } from '@/context/useMarket'
import { TRANSLATIONS } from '@/i18n/translations'

interface SidebarProps {
  mobileOpen: boolean
  onCloseMobile: () => void
}

export function Sidebar({ mobileOpen, onCloseMobile }: SidebarProps) {
  const {
    persona,
    setPersona,
    savedMandiIds,
    backendConnected,
    backendHealth,
    dataScope,
    language,
  } = useMarket()

  const t = TRANSLATIONS[language]

  const navItems = [
    { to: '/', label: t.nav.overview, icon: LayoutDashboard },
    { to: '/mandis', label: t.nav.mandis, icon: MapPin },
    { to: '/trends', label: t.nav.trends, icon: TrendingUp },
    { to: '/forecast', label: t.nav.forecast, icon: Sparkles },
    { to: '/advisor', label: t.nav.advisor, icon: Bot },
    { to: '/trust', label: t.nav.trust, icon: ShieldCheck },
  ]

  const personas: { value: UserPersona; label: string }[] = [
    { value: 'Farmer', label: t.roles.Farmer },
    { value: 'Trader', label: t.roles.Trader },
    { value: 'Procurement', label: t.roles.Procurement },
  ]

  const content = (
    <div className="flex h-full flex-col bg-surface border-r border-border">
      {/* Brand Lockup */}
      <div className="flex h-14 items-center justify-between border-b border-border px-4">
        <NavLink to="/" onClick={onCloseMobile} className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-brand text-white">
            <Sprout className="h-4 w-4" />
          </div>
          <span className="text-[14px] font-semibold tracking-tight text-ink">
            KrishiNirnay <span className="text-brand">AI</span>
          </span>
        </NavLink>
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-md p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink lg:hidden cursor-pointer"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Primary Navigation */}
      <nav className="flex-1 space-y-0.5 px-3 py-4" aria-label="Main navigation">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            onClick={onCloseMobile}
            className={({ isActive }) =>
              cn(
                'group flex items-center gap-2.5 rounded-md px-3 py-2 text-[13px] transition-colors',
                isActive
                  ? 'bg-brand-soft text-brand font-semibold'
                  : 'text-ink-secondary font-medium hover:bg-surface-muted/70 hover:text-ink'
              )
            }
          >
            {({ isActive }) => (
              <>
                <item.icon
                  className={cn(
                    'h-4 w-4 shrink-0',
                    isActive ? 'text-brand' : 'text-ink-muted group-hover:text-ink'
                  )}
                />
                <span className="truncate flex-1">{item.label}</span>
                {item.to === '/mandis' && savedMandiIds.length > 0 && (
                  <span className="text-[11px] font-medium text-ink-muted tabular-nums">
                    {savedMandiIds.length}
                  </span>
                )}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      {/* Quiet Role & Connection Footer */}
      <div className="border-t border-border p-3.5 space-y-3">
        <div>
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted mb-1.5">
            {t.roleLabel}
          </span>
          <div className="grid grid-cols-3 rounded-md border border-border bg-canvas p-0.5">
            {personas.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => setPersona(item.value)}
                className={cn(
                  'rounded py-1 text-[11px] font-medium transition-colors cursor-pointer',
                  persona === item.value
                    ? 'bg-surface text-ink shadow-2xs'
                    : 'text-ink-muted hover:text-ink'
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <NavLink
          to="/trust"
          onClick={onCloseMobile}
          className="flex items-center justify-between gap-2 px-1 text-[11px] text-ink-muted hover:text-ink transition-colors"
        >
          <span className="inline-flex items-center gap-1.5 truncate">
            <span
              className={cn(
                'h-1.5 w-1.5 shrink-0 rounded-full',
                backendConnected ? 'bg-success' : 'bg-amber-accent'
              )}
            />
            {backendConnected ? 'API connected' : 'API offline'}
          </span>
          <span className="tabular-nums shrink-0">
            {backendConnected && backendHealth
              ? dataScope === 'genuine'
                ? `${formatNumberIN(backendHealth.genuine_price_records)} rows`
                : 'Demo mode'
              : 'Port 8000'}
          </span>
        </NavLink>
      </div>
    </div>
  )

  return (
    <>
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-56">
        {content}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-ink/35 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[82vw] h-full shadow-xl">{content}</aside>
        </div>
      )}
    </>
  )
}

import { useState, type ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { Bot, LayoutDashboard, MapPin, Sparkles, TrendingUp } from 'lucide-react'
import { Sidebar } from './Sidebar'
import { Header } from './Header'
import { cn } from '@/lib/utils'
import { useMarket } from '@/context/useMarket'
import { TRANSLATIONS } from '@/i18n/translations'

export function AppLayout({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false)
  const { language } = useMarket()
  const t = TRANSLATIONS[language]

  const mobileTabs = [
    { to: '/', label: t.nav.overview, icon: LayoutDashboard },
    { to: '/mandis', label: language === 'en' ? 'Mandis' : t.nav.mandis, icon: MapPin },
    { to: '/trends', label: language === 'en' ? 'Trends' : t.nav.trends, icon: TrendingUp },
    { to: '/forecast', label: language === 'en' ? 'Forecast' : t.nav.forecast, icon: Sparkles },
    { to: '/advisor', label: language === 'en' ? 'Advisor' : t.nav.advisor, icon: Bot },
  ]

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <Sidebar mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} />

      <div className="lg:pl-56 flex min-h-screen flex-col">
        <Header onOpenMobile={() => setMobileOpen(true)} />

        <main className="flex-1 px-4 py-5 pb-20 sm:px-6 lg:px-8 lg:py-6 lg:pb-8">
          <div className="mx-auto max-w-[1320px] space-y-6">{children}</div>
        </main>

        {/* Bottom Mobile Quick Navigation */}
        <nav
          className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-surface lg:hidden"
          aria-label="Mobile navigation"
        >
          {mobileTabs.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                cn(
                  'flex flex-col items-center justify-center gap-0.5 py-2 text-[10.5px] font-medium transition-colors',
                  isActive ? 'text-brand font-semibold' : 'text-ink-muted hover:text-ink'
                )
              }
            >
              <item.icon className="h-4 w-4" />
              <span className="truncate max-w-[66px]">{item.label}</span>
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  )
}

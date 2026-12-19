import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppErrorBoundary } from '@/components/shared/AppErrorBoundary'
import { MarketProvider } from '@/context/MarketContext'
import { AppLayout } from '@/components/layout/AppLayout'
import { LoadingPanel } from '@/components/shared/StateFeedback'

const OverviewPage = lazy(() =>
  import('@/pages/OverviewPage').then((m) => ({ default: m.OverviewPage }))
)
const MandiExplorerPage = lazy(() =>
  import('@/pages/MandiExplorerPage').then((m) => ({ default: m.MandiExplorerPage }))
)
const PriceTrendsPage = lazy(() =>
  import('@/pages/PriceTrendsPage').then((m) => ({ default: m.PriceTrendsPage }))
)
const AIForecastPage = lazy(() =>
  import('@/pages/AIForecastPage').then((m) => ({ default: m.AIForecastPage }))
)
const AIMarketAdvisorPage = lazy(() =>
  import('@/pages/AIMarketAdvisorPage').then((m) => ({ default: m.AIMarketAdvisorPage }))
)
const AboutDataPage = lazy(() =>
  import('@/pages/AboutDataPage').then((m) => ({ default: m.AboutDataPage }))
)
const DecisionSimulatorPage = lazy(() =>
  import('@/pages/DecisionSimulatorPage').then((m) => ({ default: m.DecisionSimulatorPage }))
)

function RouteFallback() {
  return (
    <div className="rounded-xl border border-border bg-surface p-6">
      <LoadingPanel rows={4} heightClass="h-64" />
    </div>
  )
}

export default function App() {
  return (
    <AppErrorBoundary>
      <BrowserRouter>
        <MarketProvider>
          <AppLayout>
            <Suspense fallback={<RouteFallback />}>
              <Routes>
                <Route path="/" element={<OverviewPage />} />
                <Route path="/mandis" element={<MandiExplorerPage />} />
                <Route path="/trends" element={<PriceTrendsPage />} />
                <Route path="/intelligence" element={<Navigate to="/trends" replace />} />
                <Route path="/forecast" element={<AIForecastPage />} />
                <Route path="/advisor" element={<AIMarketAdvisorPage />} />
                <Route path="/trust" element={<AboutDataPage />} />
                <Route path="/simulator" element={<DecisionSimulatorPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </AppLayout>
        </MarketProvider>
      </BrowserRouter>
    </AppErrorBoundary>
  )
}

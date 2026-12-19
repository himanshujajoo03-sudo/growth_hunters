import { CheckCircle2, Database, Download, ShieldCheck, Sparkles, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { useMarket } from '@/context/useMarket'
import { TRANSLATIONS } from '@/i18n/translations'
import { LoadingPanel } from '@/components/shared/StateFeedback'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { formatNumberIN } from '@/lib/utils'

export function AboutDataPage() {
  const {
    backendConnected,
    backendLoading,
    backendHealth,
    dataQualityReport,
    commodityComparisons,
    cedaStatus,
    dataScope,
    setDataScope,
    uploadGenuineCsv,
    language,
  } = useMarket()

  const TARGET_ORDER = ['soybean', 'wheat', 'cotton', 'maize', 'tur', 'chana']
  const supportedCoverage = (dataQualityReport?.commodity_coverage ?? [])
    .filter((c) => TARGET_ORDER.includes(c.commodity_slug))
    .sort((a, b) => TARGET_ORDER.indexOf(a.commodity_slug) - TARGET_ORDER.indexOf(b.commodity_slug))

  const t = TRANSLATIONS[language]
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [uploadStatus, setUploadStatus] = useState<string | null>(null)

  const handleDownloadAudit = () => {
    if (!dataQualityReport) return
    const blob = new Blob([JSON.stringify(dataQualityReport, null, 2)], {
      type: 'application/json;charset=utf-8',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'krishinirnay-data-quality-report.json'
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleCsv = async (file: File | undefined) => {
    if (!file) return
    try {
      const res = await uploadGenuineCsv(file)
      setUploadStatus(res.detail)
    } catch (err) {
      setUploadStatus(err instanceof Error ? err.message : 'CSV import failed')
    }
  }

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-brand-border bg-brand-soft text-brand">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <CardTitle className="text-base sm:text-lg">{t.trust.title}</CardTitle>
              <CardDescription>{t.trust.subtitle}</CardDescription>
            </div>
          </div>

          {dataQualityReport && (
            <Button variant="outline" size="sm" onClick={handleDownloadAudit}>
              <Download className="h-3.5 w-3.5" />
              Export Audit JSON
            </Button>
          )}
        </CardHeader>

        <CardContent className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-border bg-canvas p-4">
            <div className="text-[11px] font-medium text-ink-muted">Verified Market Records</div>
            <div className="mt-1.5 text-xl font-semibold text-ink tabular-nums">
              {formatNumberIN(backendHealth?.genuine_price_records ?? 0)}
            </div>
            <div className="mt-1 text-[11px] text-ink-secondary">
              AGMARKNET Maharashtra Parquet
            </div>
          </div>

          <div className="rounded-lg border border-border bg-canvas p-4">
            <div className="text-[11px] font-medium text-ink-muted">Historical Date Span</div>
            <div className="mt-1.5 text-xl font-semibold text-ink tabular-nums">
              2015 – 2025
            </div>
            <div className="mt-1 text-[11px] text-ink-secondary tabular-nums">
              {dataQualityReport?.genuine_earliest_date ?? '2015-01-01'} to{' '}
              {dataQualityReport?.genuine_latest_date ?? '2025-12-31'}
            </div>
          </div>

          <div className="rounded-lg border border-border bg-canvas p-4">
            <div className="text-[11px] font-medium text-ink-muted">Forecast Coverage</div>
            <div className="mt-1.5 text-xl font-semibold text-info">Soybean Only</div>
            <div className="mt-1 text-[11px] text-ink-secondary">
              134 Tier-1/2 mandis · 1–7d next obs
            </div>
          </div>

          <div className="rounded-lg border border-border bg-canvas p-4">
            <div className="text-[11px] font-medium text-ink-muted">Missing Arrivals Policy</div>
            <div className="mt-1.5 text-xl font-semibold text-ink">Strict NULL</div>
            <div className="mt-1 text-[11px] text-ink-secondary">
              Zero fabricated volume or interpolation
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Commodity Coverage Table */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle>Supported Crops & Coverage</CardTitle>
          <CardDescription>
            Live counts reported by the backend dataset & model registry
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          {backendLoading ? (
            <LoadingPanel heightClass="h-44" rows={4} />
          ) : !backendConnected || !dataQualityReport ? (
            <p className="py-6 text-center text-xs text-ink-muted">
              Connect the FastAPI backend to inspect live per-commodity record counts.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-[11px] font-medium text-ink-muted">
                    <th className="py-2.5 pr-3">Crop</th>
                    <th className="py-2.5 px-3 text-right">Genuine Observations</th>
                    <th className="py-2.5 px-3">Date Coverage</th>
                    <th className="py-2.5 pl-3 text-right">Forecast Model Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70 tabular-nums">
                  {supportedCoverage.map((c) => {
                    const compMatch = (
                      Array.isArray(commodityComparisons) ? commodityComparisons : []
                    ).find((item) => item.commodity_slug === c.commodity_slug)
                    const genuineLatest = compMatch?.latest_date ?? dataQualityReport.genuine_latest_date ?? c.latest_date
                    return (
                    <tr key={c.commodity_slug}>
                      <td className="py-2.5 pr-3 font-semibold text-ink">{c.commodity_name}</td>
                      <td className="py-2.5 px-3 text-right text-ink">
                        {formatNumberIN(c.genuine_records)}
                      </td>
                      <td className="py-2.5 px-3 text-ink-secondary">
                        {dataQualityReport.genuine_earliest_date ?? c.earliest_date ?? '—'} →{' '}
                        {genuineLatest ?? '—'}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        {c.commodity_slug === 'soybean' ? (
                          <Badge variant="info">
                            <Sparkles className="mr-1 h-3 w-3" />
                            XGBoost Trained (1–7d Next-Obs)
                          </Badge>
                        ) : (
                          <Badge variant="outline">Historical Analytics Only</Badge>
                        )}
                      </td>
                    </tr>
                  )})}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Plain-Language Trust Explanations */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Database className="h-4 w-4 text-brand" />
              Historical Data vs. Live Tickers
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs leading-relaxed text-ink-secondary space-y-2 pt-0">
            <p>
              Every price shown in Genuine Mode comes from cleaned Maharashtra AGMARKNET records
              spanning 2015 through 31 December 2025. The November 2025 reporting blackout (28 days)
              is preserved faithfully without artificial smoothing or interpolation.
            </p>
            <p>
              Because AGMARKNET daily price tables do not include arrival weights in the raw source,
              KrishiNirnay AI omits arrival tonnage and supply-demand gauges completely rather than
              guessing them.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <CheckCircle2 className="h-4 w-4 text-brand" />
              Forecasting Scope & Limitations
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs leading-relaxed text-ink-secondary space-y-2 pt-0">
            <p>
              Only Maharashtra Soybean has a trained and audited XGBoost model (<code>models/soybean</code>),
              predicting the <strong>next available observation within 1–7 calendar days</strong>{' '}
              from the origin date across 134 eligible Tier-1/Tier-2 mandis.
            </p>
            <p>
              Predictions never guarantee future prices or profits, and the AI Advisor relies
              strictly on retrieved backend observations rather than inventing market figures.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Data Mode & Optional Manual CSV Import */}
      <Card>
        <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between text-xs">
          <div className="space-y-0.5">
            <div className="font-semibold text-ink">
              Optional Tools: Data Mode & Manual AGMARKNET CSV Upload
            </div>
            <div className="text-ink-muted">
              CEDA live API status: <strong className="text-ink">{cedaStatus?.status ?? 'offline'}</strong> · Current UI mode:{' '}
              <strong className="text-ink">
                {dataScope === 'genuine' ? 'Genuine Market Data' : 'Demo Preview'}
              </strong>
            </div>
            {uploadStatus && <div className="text-brand font-medium pt-1">{uploadStatus}</div>}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={(e) => void handleCsv(e.target.files?.[0])}
            />
            <Button
              variant="outline"
              size="sm"
              disabled={!backendConnected}
              onClick={() => fileRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" />
              Import Genuine CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDataScope(dataScope === 'genuine' ? 'synthetic_demo' : 'genuine')}
            >
              {dataScope === 'genuine' ? 'Switch to Demo Preview' : 'Switch to Genuine Data'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

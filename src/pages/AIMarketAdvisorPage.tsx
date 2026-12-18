import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bot,
  Calculator,
  CheckCircle2,
  Languages,
  Loader2,
  MapPin,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  User,
} from 'lucide-react'
import { COMMODITY_LIST } from '@/data/commodities'
import { useMarket } from '@/context/useMarket'
import {
  apiClient,
  type AdvisorDecisionApi,
  type AdvisorLanguageApi,
  type AdvisorRoleApi,
  type AdvisorUrgencyApi,
  type ApiAdvisorResponse,
} from '@/lib/api'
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
import { cn, formatINR } from '@/lib/utils'

interface ConversationEntry {
  id: string
  role: 'user' | 'assistant'
  timestamp: string
  questionText?: string
  inputSummary?: string
  response?: ApiAdvisorResponse
  errorText?: string
}

const EXAMPLE_QUESTIONS: Record<AdvisorLanguageApi, { id: string; label: string }[]> = {
  en: [
    { id: 'ex-1', label: 'Should I sell now or consider storing for 30 days?' },
    { id: 'ex-2', label: 'How do mandi prices, MSP, and transport costs affect my net realization?' },
    { id: 'ex-3', label: 'What are the key price volatility and storage risks for this commodity?' },
    { id: 'ex-4', label: 'Is there enough data for a reliable forecast, or should I wait?' },
  ],
  hi: [
    { id: 'hi-1', label: 'क्या मुझे आज बेचना चाहिए या 30 दिन भंडारण करने पर विचार करना चाहिए?' },
    { id: 'hi-2', label: 'मंडी भाव, MSP और परिवहन खर्च के बाद शुद्ध प्राप्ति कितनी होगी?' },
    { id: 'hi-3', label: 'इस फसल के लिए मुख्य बाज़ार और आवक जोखिम क्या हैं?' },
  ],
}

const DECISION_META: Record<
  AdvisorDecisionApi,
  { labelEn: string; labelHi: string; variant: 'brand' | 'amber' | 'danger' | 'default' }
> = {
  sell: { labelEn: 'Sell at Spot', labelHi: 'तुरंत बेचें (Sell)', variant: 'danger' },
  consider_storing: {
    labelEn: 'Consider Storing',
    labelHi: 'भंडारण पर विचार करें',
    variant: 'brand',
  },
  partial_selling: {
    labelEn: 'Partial Selling',
    labelHi: 'आंशिक बिक्री (Partial Sell)',
    variant: 'amber',
  },
  wait_for_more_information: {
    labelEn: 'Wait for More Information',
    labelHi: 'अधिक जानकारी की प्रतीक्षा करें',
    variant: 'default',
  },
}

const ROLE_MAP_FROM_CONTEXT: Record<string, AdvisorRoleApi> = {
  Farmer: 'farmer',
  Trader: 'trader',
  Procurement: 'procurement_agency',
}

export function AIMarketAdvisorPage() {
  const navigate = useNavigate()
  const {
    commodityId,
    stateFilter,
    selectedMandiCode,
    persona,
    viewState,
    backendConnected,
    activeMandis,
    refreshFeed,
    resetFilters,
    language: uiLanguage,
  } = useMarket()

  // Structured advisor inputs (supporting incomplete/optional inputs cleanly)
  const [userRole, setUserRole] = useState<AdvisorRoleApi>(
    ROLE_MAP_FROM_CONTEXT[persona] ?? 'farmer'
  )
  const [language, setLanguage] = useState<AdvisorLanguageApi>(
    uiLanguage === 'hi' || uiLanguage === 'mr' ? 'hi' : 'en'
  )
  const [selectedCommodity, setSelectedCommodity] = useState<string>(commodityId)
  const [preferredMandi, setPreferredMandi] = useState<string>(
    selectedMandiCode !== 'ALL' ? selectedMandiCode : 'ANY'
  )
  const [quantityText, setQuantityText] = useState<string>('100')
  const [sellingUrgency, setSellingUrgency] = useState<string>('flexible')
  const [storageMode, setStorageMode] = useState<string>('yes')
  const [storageDaysText, setStorageDaysText] = useState<string>('30')
  const [transportCostText, setTransportCostText] = useState<string>('45')
  const [storageCostText, setStorageCostText] = useState<string>('32')

  const [question, setQuestion] = useState<string>('')
  const [submitting, setSubmitting] = useState<boolean>(false)
  const [thread, setThread] = useState<ConversationEntry[]>([])

  const askAdvisor = async (promptText: string) => {
    const trimmed = promptText.trim()
    if (!trimmed || submitting) return

    const qty = quantityText.trim() ? Number(quantityText) : null
    const storageDays = storageDaysText.trim() ? Number(storageDaysText) : null
    const transportCost = transportCostText.trim() ? Number(transportCostText) : null
    const storageCost = storageCostText.trim() ? Number(storageCostText) : null

    const storageAvailable =
      storageMode === 'yes' ? true : storageMode === 'no' ? false : null
    const urgencyVal =
      sellingUrgency === 'unspecified' ? null : (sellingUrgency as AdvisorUrgencyApi)

    const nowTime = new Date().toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
    })

    const summaryParts = [
      `Role: ${userRole.replace('_', ' ')}`,
      selectedCommodity === 'NONE' ? 'Commodity: Unspecified' : `Commodity: ${selectedCommodity}`,
      preferredMandi === 'ANY' ? 'Mandi: Any' : `Mandi: ${preferredMandi}`,
      qty ? `${qty} Qtl` : 'Qty: Unspecified',
    ]

    const userMsg: ConversationEntry = {
      id: `usr-${Date.now()}`,
      role: 'user',
      timestamp: nowTime,
      questionText: trimmed,
      inputSummary: summaryParts.join(' · '),
    }
    setThread((prev) => [...prev, userMsg])
    setQuestion('')
    setSubmitting(true)

    try {
      const resp = await apiClient.getAdvisorRecommendation({
        user_role: userRole,
        commodity: selectedCommodity === 'NONE' ? null : selectedCommodity,
        preferred_mandi: preferredMandi === 'ANY' ? null : preferredMandi,
        state: stateFilter === 'ALL' ? null : stateFilter,
        quantity_qtl: qty && qty > 0 ? qty : null,
        selling_urgency: urgencyVal,
        storage_available: storageAvailable,
        expected_storage_duration_days: storageDays !== null && storageDays >= 0 ? storageDays : null,
        estimated_transport_cost_per_qtl:
          transportCost !== null && transportCost >= 0 ? transportCost : null,
        estimated_storage_cost_per_qtl_month:
          storageCost !== null && storageCost >= 0 ? storageCost : null,
        language,
        question: trimmed,
      })

      setThread((prev) => [
        ...prev,
        {
          id: `ast-${Date.now()}`,
          role: 'assistant',
          timestamp: new Date().toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
          }),
          response: resp,
        },
      ])
    } catch (err) {
      setThread((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          timestamp: new Date().toLocaleTimeString('en-IN', {
            hour: '2-digit',
            minute: '2-digit',
          }),
          errorText:
            err instanceof Error
              ? err.message
              : 'Unable to reach /api/v1/advisor/recommend. Ensure FastAPI backend is running on port 8000.',
        },
      ])
    } finally {
      setSubmitting(false)
    }
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    void askAdvisor(
      question.trim() ||
        (language === 'hi'
          ? 'मेरे इनपुट के आधार पर बाज़ार सलाह दें।'
          : 'Provide a structured market recommendation for my inputs.')
    )
  }

  const clearInputsForIncompleteTest = () => {
    setQuantityText('')
    setSellingUrgency('unspecified')
    setStorageMode('unknown')
    setStorageDaysText('')
    setTransportCostText('')
    setStorageCostText('')
  }

  const restoreDefaultInputs = () => {
    setSelectedCommodity(commodityId)
    setPreferredMandi('ANY')
    setQuantityText('100')
    setSellingUrgency('flexible')
    setStorageMode('yes')
    setStorageDaysText('30')
    setTransportCostText('45')
    setStorageCostText('32')
  }

  return (
    <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
      {/* Left Rail: Narrow Decision Parameters Form */}
      <div className="w-full lg:w-[340px] shrink-0">
        <Card>
          <CardHeader className="p-5 pb-3">
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Decision Parameters</CardTitle>
              <div className="inline-flex rounded-lg border border-border bg-surface-muted p-0.5">
                {(['en', 'hi'] as AdvisorLanguageApi[]).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setLanguage(lang)}
                    className={cn(
                      'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer',
                      language === lang
                        ? 'bg-surface text-ink shadow-2xs'
                        : 'text-ink-muted hover:text-ink'
                    )}
                  >
                    <Languages className="h-3 w-3" />
                    {lang === 'en' ? 'EN' : 'हिन्दी'}
                  </button>
                ))}
              </div>
            </div>
            <CardDescription>
              Backend computes all market & net-payout math before calling Gemini
              {uiLanguage === 'mr' ? ' · Advisor briefs currently generate in English or हिन्दी' : ''}
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-3.5 p-5 pt-1 text-xs">
            {/* Role */}
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-ink-secondary">User Role</label>
              <Select
                value={userRole}
                onValueChange={(v) => setUserRole(v as AdvisorRoleApi)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="farmer">Farmer (Producer)</SelectItem>
                  <SelectItem value="trader">Trader / Aggregator</SelectItem>
                  <SelectItem value="procurement_agency">Procurement Agency</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Commodity & Mandi */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-1">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-ink-secondary">Commodity</label>
                <Select value={selectedCommodity} onValueChange={setSelectedCommodity}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">Unspecified (Missing Input)</SelectItem>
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
                  Preferred APMC Mandi
                </label>
                <Select value={preferredMandi} onValueChange={setPreferredMandi}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ANY">Any Available Mandi</SelectItem>
                    {activeMandis.map((m) => (
                      <SelectItem key={m.apmcCode} value={m.apmcCode}>
                        {m.name} ({m.apmcCode})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Quantity & Urgency */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-ink-secondary">
                  Quantity (Qtl)
                </label>
                <Input
                  type="number"
                  min={1}
                  placeholder="Optional"
                  value={quantityText}
                  onChange={(e) => setQuantityText(e.target.value)}
                  className="h-8 text-xs tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-ink-secondary">
                  Selling Urgency
                </label>
                <Select value={sellingUrgency} onValueChange={setSellingUrgency}>
                  <SelectTrigger className="h-8 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unspecified">Unspecified</SelectItem>
                    <SelectItem value="immediate">Immediate</SelectItem>
                    <SelectItem value="flexible">Flexible</SelectItem>
                    <SelectItem value="patient">Patient</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Storage & Horizon */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-ink-secondary">
                  Storage Available
                </label>
                <Select value={storageMode} onValueChange={setStorageMode}>
                  <SelectTrigger className="h-8 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unknown">Unspecified</SelectItem>
                    <SelectItem value="yes">Yes (Available)</SelectItem>
                    <SelectItem value="no">No Storage</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-ink-secondary">
                  Storage Days
                </label>
                <Input
                  type="number"
                  min={0}
                  max={365}
                  placeholder="Optional"
                  value={storageDaysText}
                  onChange={(e) => setStorageDaysText(e.target.value)}
                  className="h-8 text-xs tabular-nums"
                />
              </div>
            </div>

            {/* Costs */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-ink-secondary">
                  Transport (₹/Qtl)
                </label>
                <Input
                  type="number"
                  min={0}
                  placeholder="Optional"
                  value={transportCostText}
                  onChange={(e) => setTransportCostText(e.target.value)}
                  className="h-8 text-xs tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-ink-secondary">
                  Storage (₹/Qtl/Mo)
                </label>
                <Input
                  type="number"
                  min={0}
                  placeholder="Optional"
                  value={storageCostText}
                  onChange={(e) => setStorageCostText(e.target.value)}
                  className="h-8 text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1 text-[11px] h-8"
                onClick={clearInputsForIncompleteTest}
              >
                Leave Optional Blank
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-[11px] h-8"
                onClick={restoreDefaultInputs}
              >
                Restore Defaults
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Right Workspace: Conversational Thread & Structured Recommendation Cards */}
      <Card className="flex flex-1 min-w-0 flex-col min-h-[640px]">
        <CardHeader className="flex flex-row items-center justify-between border-b border-border py-3.5 space-y-0">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-soft text-brand border border-brand-border">
              <Bot className="h-4 w-4" />
            </div>
            <div>
              <CardTitle>Evidence-Grounded AI Market Advisor</CardTitle>
              <CardDescription>
                {backendConnected
                  ? 'Connected to /api/v1/advisor/recommend · Strictly grounded in verified DB records'
                  : 'FastAPI backend offline — start backend on port 8000 to query advisor'}
              </CardDescription>
            </div>
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setThread([])}
            disabled={thread.length === 0}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Clear Thread
          </Button>
        </CardHeader>

          <CardContent className="flex flex-1 flex-col justify-between p-5 sm:p-6 gap-5">
            {viewState === 'loading' ? (
              <LoadingPanel heightClass="h-80" rows={5} />
            ) : viewState === 'error' ? (
              <ErrorStatePanel
                title="Advisory workspace paused"
                description="Simulated error view active. Click Retry Market Sync to restore."
                onRetry={refreshFeed}
                className="my-auto"
              />
            ) : viewState === 'empty' ? (
              <EmptyStatePanel
                title="No advisory thread"
                description="Reset global view state to ask the Evidence-Grounded Market Advisor."
                onAction={resetFilters}
                className="my-auto"
              />
            ) : (
              <div className="space-y-4 overflow-y-auto flex-1 pr-1">
                {thread.length === 0 && (
                  <div className="mx-auto my-8 max-w-2xl space-y-6 text-center">
                    <div className="space-y-2.5">
                      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-brand border border-brand-border">
                        <Bot className="h-5 w-5" />
                      </div>
                      <h4 className="text-base font-semibold text-ink">
                        {language === 'hi'
                          ? 'बाज़ार डेटा-आधारित सलाह पूछें'
                          : 'Ask the Evidence-Grounded Market Advisor'}
                      </h4>
                      <p className="mx-auto max-w-lg text-xs text-ink-secondary leading-relaxed">
                        Every recommendation retrieves verified AGMARKNET observations and XGBoost
                        forecast status from FastAPI first, computing net payout math before drafting
                        your brief.
                      </p>
                    </div>

                    <div className="space-y-2.5 text-left">
                      <p className="text-center text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                        {language === 'hi' ? 'उदाहरण प्रश्न चुनें' : 'Quick-Start Prompts'}
                      </p>
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {EXAMPLE_QUESTIONS[language].map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            disabled={submitting}
                            onClick={() => void askAdvisor(item.label)}
                            className="group flex items-start justify-between gap-2.5 rounded-xl border border-border bg-canvas/70 p-3.5 text-left text-xs font-medium text-ink-secondary transition-colors hover:border-brand-border hover:bg-brand-soft/60 hover:text-ink disabled:opacity-50 cursor-pointer"
                          >
                            <span className="leading-relaxed">{item.label}</span>
                            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand opacity-75 group-hover:opacity-100" />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

              {thread.map((entry) => {
                if (entry.role === 'user') {
                  return (
                    <div key={entry.id} className="flex justify-end gap-2.5">
                      <div className="max-w-[85%] rounded-xl bg-ink px-4 py-2.5 text-xs text-white">
                        <p className="font-medium">{entry.questionText}</p>
                        {entry.inputSummary && (
                          <p className="mt-1 text-[10.5px] text-white/75">{entry.inputSummary}</p>
                        )}
                      </div>
                      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-surface-muted text-ink-secondary">
                        <User className="h-3.5 w-3.5" />
                      </div>
                    </div>
                  )
                }

                if (entry.errorText) {
                  return (
                    <div
                      key={entry.id}
                      className="rounded-xl border border-danger-border bg-danger-soft/50 p-4 text-xs text-danger-text flex items-start gap-2.5"
                    >
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold">Advisor Request Failed</div>
                        <p className="mt-0.5 text-ink-secondary">{entry.errorText}</p>
                      </div>
                    </div>
                  )
                }

                const r = entry.response!
                const decisionMeta = DECISION_META[r.suggested_decision]
                const ref = r.relevant_market_data

                return (
                  <div key={entry.id} className="flex items-start gap-2.5">
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-brand-border bg-brand-soft text-brand">
                      <Bot className="h-3.5 w-3.5" />
                    </div>

                    <div className="flex-1 rounded-xl border border-border bg-canvas/80 p-4 space-y-3.5 text-xs">
                      {/* Header Badges */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={decisionMeta.variant} className="text-xs px-2.5 py-0.5">
                            {r.language === 'hi' ? decisionMeta.labelHi : decisionMeta.labelEn}
                          </Badge>
                          <Badge
                            variant={
                              r.data_sufficiency === 'sufficient'
                                ? 'brand'
                                : r.data_sufficiency === 'partial'
                                  ? 'amber'
                                  : 'danger'
                            }
                          >
                            Data: {r.data_sufficiency}
                          </Badge>
                          <Badge variant="outline">
                            {r.gemini_used
                              ? `Gemini (${r.gemini_model})`
                              : 'Grounded Backend Engine'}
                          </Badge>
                        </div>
                        <span className="text-[10.5px] text-ink-muted">
                          {r.synthetic_records_excluded > 0
                            ? `${r.synthetic_records_excluded} demo excluded · `
                            : ''}
                          {entry.timestamp}
                        </span>
                      </div>

                      {!r.gemini_used && r.gemini_unavailable_reason && (
                        <div className="rounded-lg border border-amber-border bg-amber-soft/50 px-3 py-1.5 text-[11px] text-ink-secondary flex items-center gap-2">
                          <AlertCircle className="h-3.5 w-3.5 text-amber-text shrink-0" />
                          <span>{r.gemini_unavailable_reason}</span>
                        </div>
                      )}

                      {/* Market Situation & Price Trend */}
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <div className="rounded-lg border border-border bg-surface p-3 space-y-1">
                          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-ink-muted">
                            {r.language === 'hi' ? 'वर्तमान बाज़ार स्थिति' : 'Current Market Situation'}
                          </div>
                          <p className="leading-relaxed text-ink-secondary">
                            {r.current_market_situation}
                          </p>
                        </div>

                        <div className="rounded-lg border border-border bg-surface p-3 space-y-1">
                          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-ink-muted">
                            {r.language === 'hi'
                              ? 'मूल्य रुझान (वास्तविक बनाम अनुमान)'
                              : 'Relevant Price Trend (Actual vs. Forecast)'}
                          </div>
                          <p className="leading-relaxed text-ink-secondary">
                            {r.relevant_price_trend}
                          </p>
                        </div>
                      </div>

                      {/* Relevant Market Data Reference Grid */}
                      <div className="rounded-lg border border-border bg-surface p-3 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-ink-muted">
                          <span className="font-semibold uppercase tracking-wider">
                            {r.language === 'hi'
                              ? 'संदर्भ मंडी डेटा'
                              : 'Verified Market Data References'}
                          </span>
                          <span>
                            Obs Date: <strong className="text-ink">{ref.observation_date ?? 'N/A'}</strong>{' '}
                            · Source: <strong className="text-ink">{ref.source ?? 'None'}</strong>
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <div className="rounded-md bg-canvas px-2.5 py-1.5 border border-border/70">
                            <div className="text-[10px] text-ink-muted">Mandi & Modal</div>
                            <div className="font-semibold text-ink tabular-nums truncate">
                              {ref.latest_modal_price != null
                                ? `${formatINR(ref.latest_modal_price)}/qtl`
                                : 'Unavailable'}
                            </div>
                            <div className="text-[10px] text-ink-muted truncate">
                              {ref.apmc_code ?? ref.mandi_name ?? '—'}
                            </div>
                          </div>

                          <div className="rounded-md bg-canvas px-2.5 py-1.5 border border-border/70">
                            <div className="text-[10px] text-ink-muted">Historical Trend & MSP</div>
                            <div className="font-semibold text-ink tabular-nums">
                              {ref.change_30d_pct != null
                                ? `${ref.change_30d_pct >= 0 ? '+' : ''}${ref.change_30d_pct.toFixed(1)}% (30D)`
                                : ref.change_7d_pct != null
                                  ? `${ref.change_7d_pct >= 0 ? '+' : ''}${ref.change_7d_pct.toFixed(1)}% (7D)`
                                  : 'Trend N/A'}
                            </div>
                            <div className="text-[10px] text-ink-muted tabular-nums">
                              MSP: {ref.msp != null ? formatINR(ref.msp) : 'None'}
                            </div>
                          </div>

                          <div className="rounded-md bg-canvas px-2.5 py-1.5 border border-border/70">
                            <div className="text-[10px] text-ink-muted">Next-Obs (1–7d) / MAE</div>
                            <div className="font-semibold text-ink tabular-nums">
                              {ref.forecast_7d_price != null
                                ? `${formatINR(ref.forecast_7d_price)}/qtl`
                                : 'Unavailable'}
                            </div>
                            <div className="text-[10px] text-ink-muted truncate">
                              {ref.forecast_status === 'xgboost_ready'
                                ? `XGB MAE ₹${ref.model_mae}`
                                : ref.forecast_status === 'insufficient_data_baseline'
                                  ? 'Persistence Baseline'
                                  : 'Not Trained / N/A'}
                            </div>
                          </div>

                          <div className="rounded-md bg-canvas px-2.5 py-1.5 border border-border/70">
                            <div className="text-[10px] text-ink-muted">Net Spot Est.</div>
                            <div className="font-semibold text-brand tabular-nums">
                              {ref.net_spot_per_qtl != null
                                ? `${formatINR(ref.net_spot_per_qtl)}/qtl`
                                : '—'}
                            </div>
                            <div className="text-[10px] text-ink-muted tabular-nums">
                              {ref.estimated_net_spot_total_inr != null
                                ? `Total: ${formatINR(ref.estimated_net_spot_total_inr)}`
                                : 'Qty not provided'}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Reasons & Risks */}
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-ink">
                            <CheckCircle2 className="h-3.5 w-3.5 text-brand" />
                            <span>
                              {r.language === 'hi' ? 'सुझाव के कारण' : 'Reasons Behind Suggestion'}
                            </span>
                          </div>
                          <ul className="space-y-1 text-[11.5px] text-ink-secondary">
                            {r.reasons.map((item, idx) => (
                              <li key={idx} className="flex items-start gap-1.5">
                                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-brand" />
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-ink">
                            <ShieldAlert className="h-3.5 w-3.5 text-amber-text" />
                            <span>
                              {r.language === 'hi' ? 'संभावित जोखिम' : 'Potential Risks'}
                            </span>
                          </div>
                          <ul className="space-y-1 text-[11.5px] text-ink-secondary">
                            {r.potential_risks.map((item, idx) => (
                              <li key={idx} className="flex items-start gap-1.5">
                                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-amber-text" />
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      {/* Important Assumptions & Missing Inputs */}
                      <div className="rounded-lg border border-border/80 bg-surface-muted/50 px-3 py-2 space-y-1">
                        <div className="text-[10.5px] font-semibold uppercase tracking-wider text-ink-muted">
                          {r.language === 'hi' ? 'महत्वपूर्ण मान्यताएं' : 'Important Assumptions'}
                          {r.missing_inputs.length > 0 && (
                            <span className="ml-2 text-amber-text normal-case font-medium">
                              (Missing inputs: {r.missing_inputs.join(', ')})
                            </span>
                          )}
                        </div>
                        <ul className="space-y-0.5 text-[11px] text-ink-secondary">
                          {r.important_assumptions.map((a, idx) => (
                            <li key={idx}>• {a}</li>
                          ))}
                        </ul>
                      </div>

                      {/* Disclaimer + Action Links */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2 text-[10.5px] text-ink-muted">
                        <span className="max-w-xl">{r.disclaimer}</span>
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-[11px]"
                            onClick={() => navigate('/simulator')}
                          >
                            <Calculator className="h-3 w-3" />
                            Simulator
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-[11px]"
                            onClick={() => navigate('/mandis')}
                          >
                            <MapPin className="h-3 w-3" />
                            Mandis
                            <ArrowRight className="h-3 w-3" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })}

              {submitting && (
                <div className="flex items-center gap-2 text-xs text-ink-muted pl-9">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" />
                  <span>Retrieving genuine market observations and preparing grounded brief...</span>
                </div>
              )}
            </div>
          )}

          {/* Decision Intent Quick Chips + Prompt Composer */}
          <div className="space-y-2.5 border-t border-border pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(language === 'hi'
                ? [
                    'क्या मुझे आज बेचना चाहिए?',
                    'क्या 30 दिन इंतज़ार करना उचित है?',
                    'क्या आंशिक बिक्री बेहतर विकल्प है?',
                  ]
                : [
                    'Should I sell immediately?',
                    'Should I wait or store for 30 days?',
                    'Should I consider partial selling?',
                  ]
              ).map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={viewState !== 'ready' || submitting}
                  onClick={() => void askAdvisor(chip)}
                  className="rounded-full border border-border bg-canvas px-3 py-1 text-[11px] font-medium text-ink-secondary transition-colors hover:border-brand-border hover:bg-brand-soft/60 hover:text-ink disabled:opacity-50 cursor-pointer"
                >
                  {chip}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <Input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={
                language === 'hi'
                  ? 'फसल बिक्री, भंडारण या मंडी भाव के बारे में पूछें...'
                  : 'Ask about selling vs. storing, mandi realization, MSP, or risks...'
              }
              disabled={viewState !== 'ready' || submitting}
              className="flex-1"
            />
            <Button type="submit" disabled={viewState !== 'ready' || submitting}>
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">
                {language === 'hi' ? 'सलाह लें' : 'Get Brief'}
              </span>
            </Button>
          </form>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { ViewStateMode } from '@/context/useMarket'

interface StatCardProps {
  label: string
  value: string
  subtext?: string
  deltaPct?: number
  deltaLabel?: string
  invertDeltaColor?: boolean
  icon?: React.ReactNode
  viewState?: ViewStateMode
  className?: string
}

export function StatCard({
  label,
  value,
  subtext,
  deltaPct,
  deltaLabel,
  invertDeltaColor = false,
  icon,
  viewState = 'ready',
  className,
}: StatCardProps) {
  if (viewState === 'loading') {
    return (
      <Card className={cn('p-5 h-full', className)}>
        <Skeleton className="h-3.5 w-24 mb-3.5" />
        <Skeleton className="h-7 w-32 mb-3" />
        <Skeleton className="h-3 w-28" />
      </Card>
    )
  }

  if (viewState === 'empty') {
    return (
      <Card className={cn('p-5 h-full flex flex-col justify-between', className)}>
        <div className="flex items-center justify-between text-xs text-ink-muted">
          <span>{label}</span>
          {icon}
        </div>
        <div className="my-2.5 text-2xl font-semibold text-ink-muted tabular-nums">—</div>
        <p className="text-xs text-ink-muted">No records in active filter</p>
      </Card>
    )
  }

  if (viewState === 'error') {
    return (
      <Card className={cn('p-5 h-full flex flex-col justify-between border-danger-border/70 bg-danger-soft/20', className)}>
        <div className="flex items-center justify-between text-xs text-danger-text">
          <span>{label}</span>
          {icon}
        </div>
        <div className="my-2.5 text-base font-medium text-danger-text">Unavailable</div>
        <p className="text-xs text-ink-muted">Telemetry sync paused</p>
      </Card>
    )
  }

  const hasDelta = typeof deltaPct === 'number'
  const isPositive = (deltaPct ?? 0) > 0
  const isNegative = (deltaPct ?? 0) < 0

  const toneClass = !hasDelta
    ? 'text-ink-muted'
    : invertDeltaColor
      ? isPositive
        ? 'text-amber-text bg-amber-soft border-amber-border'
        : isNegative
          ? 'text-brand bg-brand-soft border-brand-border'
          : 'text-ink-muted bg-surface-muted border-border'
      : isPositive
        ? 'text-brand bg-brand-soft border-brand-border'
        : isNegative
          ? 'text-danger-text bg-danger-soft border-danger-border'
          : 'text-ink-muted bg-surface-muted border-border'

  return (
    <Card className={cn('h-full transition-colors hover:border-border-strong', className)}>
      <CardContent className="flex h-full flex-col justify-between p-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-ink-muted">{label}</span>
          {icon && <span className="text-ink-muted shrink-0">{icon}</span>}
        </div>

        <div className="mt-2.5 text-2xl font-semibold tracking-tight text-ink tabular-nums">
          {value}
        </div>

        {(subtext || hasDelta || deltaLabel) && (
          <div className="mt-3 flex items-center justify-between gap-2 text-[11.5px] text-ink-muted">
            <span className="truncate tabular-nums">
              {subtext ?? deltaLabel ?? 'Verified snapshot'}
            </span>
            {hasDelta ? (
              <span
                className={cn(
                  'inline-flex shrink-0 items-center gap-0.5 rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums',
                  toneClass
                )}
              >
                {isPositive ? (
                  <ArrowUpRight className="h-3 w-3" />
                ) : isNegative ? (
                  <ArrowDownRight className="h-3 w-3" />
                ) : (
                  <Minus className="h-3 w-3" />
                )}
                {isPositive ? '+' : ''}
                {deltaPct?.toFixed(1)}%
              </span>
            ) : (
              deltaLabel && <span className="shrink-0 tabular-nums">{deltaLabel}</span>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

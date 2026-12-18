import { AlertTriangle, Inbox, RefreshCw, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

export function LoadingPanel({
  rows = 3,
  heightClass = 'h-56',
  className,
}: {
  rows?: number
  heightClass?: string
  className?: string
}) {
  return (
    <div className={cn('space-y-3', heightClass, className)} aria-busy="true" aria-label="Loading data">
      <div className="flex items-center justify-between gap-4">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="h-4 w-20" />
      </div>
      <Skeleton className="h-28 w-full rounded-lg" />
      <div className="space-y-2">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-3.5 w-full" />
        ))}
      </div>
    </div>
  )
}

export function EmptyStatePanel({
  title = 'No matching market records',
  description = 'Try clearing your state filter, adjusting your search terms, or resetting to national benchmarks.',
  actionLabel = 'Reset Filters',
  onAction,
  className,
}: {
  title?: string
  description?: string
  actionLabel?: string
  onAction?: () => void
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-surface-muted/40 px-6 py-10 text-center',
        className
      )}
    >
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-border bg-surface text-ink-muted">
        <Inbox className="h-5 w-5" />
      </div>
      <h4 className="text-sm font-semibold text-ink">{title}</h4>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-ink-muted">{description}</p>
      {onAction && (
        <Button variant="outline" size="sm" onClick={onAction} className="mt-4">
          <RotateCcw className="h-3.5 w-3.5" />
          {actionLabel}
        </Button>
      )}
    </div>
  )
}

export function ErrorStatePanel({
  title = 'Market telemetry temporarily unavailable',
  description = 'Simulated feed interruption: unable to load commodity pricing series for the current selection.',
  onRetry,
  className,
}: {
  title?: string
  description?: string
  onRetry?: () => void
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center rounded-xl border border-danger-border bg-danger-soft/50 px-6 py-10 text-center',
        className
      )}
      role="alert"
    >
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full border border-danger-border bg-surface text-danger-text">
        <AlertTriangle className="h-5 w-5" />
      </div>
      <h4 className="text-sm font-semibold text-ink">{title}</h4>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-ink-secondary">{description}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry} className="mt-4 bg-surface">
          <RefreshCw className="h-3.5 w-3.5" />
          Retry Market Sync
        </Button>
      )}
    </div>
  )
}

import type { ReactNode } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { EmptyStatePanel, ErrorStatePanel, LoadingPanel } from './StateFeedback'
import type { ViewStateMode } from '@/context/useMarket'
import { cn } from '@/lib/utils'

interface ChartCardProps {
  title: string
  description?: string
  action?: ReactNode
  footer?: ReactNode
  viewState?: ViewStateMode
  isEmpty?: boolean
  emptyTitle?: string
  emptyDescription?: string
  onReset?: () => void
  onRetry?: () => void
  heightClass?: string
  className?: string
  children: ReactNode
}

export function ChartCard({
  title,
  description,
  action,
  footer,
  viewState = 'ready',
  isEmpty = false,
  emptyTitle,
  emptyDescription,
  onReset,
  onRetry,
  heightClass = 'h-72',
  className,
  children,
}: ChartCardProps) {
  const effectiveState: ViewStateMode =
    viewState === 'ready' && isEmpty ? 'empty' : viewState

  return (
    <Card className={cn('flex flex-col', className)}>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0 pb-3">
        <div className="min-w-0">
          <CardTitle className="truncate">{title}</CardTitle>
          {description && <CardDescription className="mt-0.5">{description}</CardDescription>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </CardHeader>

      <CardContent className="flex-1 pt-1">
        {effectiveState === 'loading' && <LoadingPanel heightClass={heightClass} />}
        {effectiveState === 'empty' && (
          <EmptyStatePanel
            title={emptyTitle}
            description={emptyDescription}
            onAction={onReset}
            className={heightClass}
          />
        )}
        {effectiveState === 'error' && (
          <ErrorStatePanel onRetry={onRetry} className={heightClass} />
        )}
        {effectiveState === 'ready' && <div className={cn('w-full', heightClass)}>{children}</div>}

        {footer && effectiveState === 'ready' && (
          <div className="mt-3 border-t border-border pt-2.5 text-[11px] text-ink-muted">
            {footer}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

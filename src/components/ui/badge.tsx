import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium tracking-tight',
  {
    variants: {
      variant: {
        default: 'border-border bg-surface-muted text-ink-secondary',
        brand: 'border-brand-border bg-brand-soft text-brand',
        info: 'border-info-border bg-info-soft text-info',
        amber: 'border-amber-border bg-amber-soft text-amber-text',
        danger: 'border-danger-border bg-danger-soft text-danger-text',
        outline: 'border-border bg-transparent text-ink-secondary',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}

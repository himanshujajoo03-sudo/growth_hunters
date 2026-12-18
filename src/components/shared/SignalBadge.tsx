import { Badge } from '@/components/ui/badge'
import type { MarketSignal } from '@/data/types'

export function SignalBadge({ signal }: { signal: MarketSignal | null }) {
  if (!signal) return null
  switch (signal) {
    case 'Accumulate / Hold':
      return <Badge variant="brand">{signal}</Badge>
    case 'Staggered Sell':
      return <Badge variant="amber">{signal}</Badge>
    case 'Sell at Spot':
      return <Badge variant="danger">{signal}</Badge>
    case 'Procurement Watch':
      return <Badge variant="default">{signal}</Badge>
  }
}

export function ImpactBadge({ impact }: { impact: 'Bullish' | 'Neutral' | 'Bearish' }) {
  if (impact === 'Bullish') return <Badge variant="brand">Bullish</Badge>
  if (impact === 'Bearish') return <Badge variant="danger">Bearish</Badge>
  return <Badge variant="default">Neutral</Badge>
}

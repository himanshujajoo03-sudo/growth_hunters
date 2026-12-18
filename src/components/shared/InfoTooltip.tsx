import { Info } from 'lucide-react'

interface InfoTooltipProps {
  text: string
  label?: string
}

export function InfoTooltip({ text, label = 'More information' }: InfoTooltipProps) {
  return (
    <span className="group relative inline-flex items-center align-middle">
      <button
        type="button"
        aria-label={label}
        className="inline-flex h-4 w-4 items-center justify-center rounded-full text-ink-muted hover:text-info focus:outline-none focus:ring-2 focus:ring-info/30 cursor-help transition-colors"
      >
        <Info className="h-3.5 w-3.5" />
      </button>
      <span
        role="tooltip"
        className="pointer-events-none hidden group-hover:block group-focus-within:block absolute bottom-full right-0 z-40 mb-2 w-56 rounded-lg border border-border bg-ink px-3 py-2 text-[11px] font-normal leading-relaxed text-white shadow-md"
      >
        {text}
      </span>
    </span>
  )
}

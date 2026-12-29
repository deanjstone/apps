import { isSourceIncluded, toggleSource } from '../lib/source-filter'
import { sourceColor, sourceLabel } from '../lib/source-styles'
import { Toggle } from '@/components/ui/toggle'
import { cn } from '@/lib/utils'

interface Props {
  sources: string[]
  excluded: ReadonlySet<string>
  onChange: (excluded: Set<string>) => void
  className?: string
}

export default function SourceFilterBar({ sources, excluded, onChange, className }: Props) {
  if (sources.length < 2) return null
  return (
    <div role="group" aria-label="Filter by source" className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {sources.map(source => {
        const included = isSourceIncluded(source, excluded)
        return (
          <Toggle
            key={source}
            pressed={included}
            onPressedChange={() => onChange(toggleSource(excluded, source))}
            className={cn(
              'h-auto min-w-0 text-[11px] px-2 py-0.5 rounded border font-medium transition-colors',
              included
                ? sourceColor(source)
                : 'bg-transparent text-muted-foreground/60 border-border line-through hover:text-muted-foreground',
            )}
          >
            {sourceLabel(source)}
          </Toggle>
        )
      })}
    </div>
  )
}

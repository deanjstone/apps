import type { EmbedProgress } from '../hooks/useEmbedProgress'

// True while a model file is part-way down. The shell's `banner` prop draws a strip for any
// truthy node, so the layout asks this first and passes nothing when there is nothing to say.
export function isDownloading(progress: EmbedProgress | null): progress is EmbedProgress {
  return progress !== null && progress.total > 0 && progress.loaded < progress.total
}

// The content of the shell banner: the shell draws the strip (above the tab bar, on glass), so this
// is only the text and the bar.
export default function EmbedProgressBanner({ progress }: { progress: EmbedProgress }) {
  const pct = Math.round((progress.loaded / progress.total) * 100)
  const fileName = progress.name.split('/').pop() ?? progress.name

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-1.5 flex items-center justify-between">
        <p className="text-2xs text-primary">Downloading AI model…</p>
        <p className="text-2xs tabular-nums text-muted-foreground">{pct}%</p>
      </div>
      <div className="h-0.5 w-full rounded-full bg-muted">
        <div
          className="h-0.5 rounded-full bg-primary transition-all duration-200"
          style={{ width: `${Math.max(2, pct)}%` }}
        />
      </div>
      <p className="mt-1 truncate text-[10px] text-muted-foreground">{fileName}</p>
    </div>
  )
}

import { Skeleton } from '@/components/ui/skeleton'

export function ArticleCardSkeleton() {
  return (
    <div className="space-y-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-3 w-1/2" />
      <Skeleton className="h-3 w-1/4" />
    </div>
  )
}

const READER_LINE_WIDTHS = [96, 88, 92, 80, 94, 86, 90, 78]

export function ArticleReaderSkeleton() {
  return (
    <div role="status" aria-label="Loading article" className="mx-auto max-w-2xl space-y-4 py-4">
      <Skeleton className="h-8 w-3/4" />
      <Skeleton className="h-4 w-1/3" />
      <div className="space-y-2 pt-4">
        {READER_LINE_WIDTHS.map((width, i) => (
          <Skeleton key={i} className="h-4" style={{ width: `${width}%` }} />
        ))}
      </div>
    </div>
  )
}

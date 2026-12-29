import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { JobsError } from '../lib/roles'

export function Loading({ label, rows = 5 }: { label: string; rows?: number }) {
  return (
    <div role="status" aria-live="polite" className="space-y-2">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-10 w-full rounded-lg" />
      ))}
    </div>
  )
}

interface ErrorNoticeProps {
  title: string
  error: JobsError
  onRetry: () => void
  onSignOut?: () => void
}

export function ErrorNotice({ title, error, onRetry, onSignOut }: ErrorNoticeProps) {
  return (
    <Card role="alert" className="border-destructive/50">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription className="text-destructive">{error.message}</CardDescription>
      </CardHeader>
      <div className="flex flex-wrap gap-2 px-4 pb-4">
        <Button variant="outline" onClick={onRetry}>
          Try again
        </Button>
        {error.kind === 'unauthorised' && onSignOut && (
          <Button variant="ghost" onClick={onSignOut}>
            Sign out
          </Button>
        )}
      </div>
    </Card>
  )
}

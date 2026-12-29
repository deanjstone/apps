import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { BriefingsError } from '../lib/briefings'

export function Loading({ label }: { label: string }) {
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-20 w-full rounded-lg" />
      <Skeleton className="h-20 w-full rounded-lg" />
    </div>
  )
}

export function ErrorNotice({ error, apiOrigin }: { error: BriefingsError; apiOrigin: string | null }) {
  const needsSignIn = error.kind === 'unauthorised' || error.kind === 'unreachable'
  return (
    <Card role="alert" className="border-destructive/50">
      <CardHeader>
        <CardTitle>Couldn't load briefings</CardTitle>
        <CardDescription className="text-destructive">{error.message}</CardDescription>
      </CardHeader>
      {needsSignIn && apiOrigin && (
        <p className="px-4 pb-4 text-sm text-muted-foreground">
          Cloudflare Access signs you in per site.{' '}
          <a href={apiOrigin} className="text-primary underline">
            Open {new URL(apiOrigin).host}
          </a>
          , sign in, then reload this page.
        </p>
      )}
    </Card>
  )
}

import { ExternalLinkIcon } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button'
import { formatDay, formatSynced } from '../lib/dates'
import { closingLabel, daysLeft } from '../lib/role-view'
import { RoleNote, safeHref } from '../lib/role-note'
import type { JobsError, JobsResult, Role, RoleDetail as RoleDetailData } from '../lib/roles'
import { FitBadge } from './RolesTable'
import { ErrorNotice, Loading } from './Notice'

interface RoleDetailProps {
  /** The list row for the selected role, shown while the full note loads. */
  summary: Role | null
  detail: JobsResult<RoleDetailData> | null
  today: string
  onRetry: () => void
  onSignOut: () => void
}

function Facts({ role, today }: { role: Role; today: string }) {
  const days = daysLeft(role.closingDate, today)
  const listing = safeHref(role.source)
  return (
    <div className="space-y-2">
      <h2 className="font-heading text-lg font-semibold">{role.title}</h2>
      <p className="text-sm text-muted-foreground">
        {role.agency} · {role.classification} · {role.positionNumber}
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Closes</dt>
        <dd>
          {formatDay(role.closingDate, true)} ({closingLabel(days).toLowerCase()})
        </dd>
        <dt className="text-muted-foreground">Where</dt>
        <dd>
          {role.locations} · {role.officeArrangement}
        </dd>
        <dt className="text-muted-foreground">Salary</dt>
        <dd>{role.salary}</dd>
        <dt className="text-muted-foreground">Fit</dt>
        <dd>
          <FitBadge score={role.fitScore} />
        </dd>
        <dt className="text-muted-foreground">Status</dt>
        <dd>{role.status}</dd>
      </dl>
      {listing && (
        <a href={listing} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: 'outline', size: 'sm' })}>
          Open the listing
          <ExternalLinkIcon data-icon="inline-end" />
        </a>
      )}
    </div>
  )
}

export function RoleDetailPane({ summary, detail, today, onRetry, onSignOut }: RoleDetailProps) {
  const role: Role | null = detail?.ok ? detail.data : summary
  const error: JobsError | null = detail && !detail.ok ? detail.error : null

  return (
    <section aria-label="Role detail" className="space-y-4 rounded-lg border border-border bg-card p-4">
      {role && <Facts role={role} today={today} />}
      {detail === null && <Loading label="Loading the role note…" rows={3} />}
      {error && <ErrorNotice title="Couldn't load this role" error={error} onRetry={onRetry} onSignOut={onSignOut} />}
      {detail?.ok && (
        <>
          <hr className="border-border" />
          <RoleNote source={detail.data.body} />
          <p className="text-xs text-muted-foreground">Synced {formatSynced(detail.data.syncedAt)}</p>
        </>
      )}
    </section>
  )
}

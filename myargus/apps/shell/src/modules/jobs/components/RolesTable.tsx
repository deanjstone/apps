import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon, ExternalLinkIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { CardList, CardListGroup, CardListItem } from '@/components/ui/card-list'
import { useMediaQuery } from '@/hooks/use-media-query'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { formatDay } from '../lib/dates'
import { closingLabel, daysLeft, type SortKey, type SortState } from '../lib/role-view'
import { safeHref } from '../lib/role-note'
import type { Role } from '../lib/roles'

interface RolesTableProps {
  roles: Role[]
  today: string
  sort: SortState
  selectedId: string | null
  onSort: (key: SortKey) => void
  onSelect: (id: string) => void
}

// The desktop table keeps every column; below md the roles are stacked cards, since the table's
// columns run off a phone's right edge. 767.98px is the complement of Tailwind's md (768px).
const NARROW = '(max-width: 767.98px)'

const SORT_OPTIONS: Array<{ key: SortKey; label: string }> = [
  { key: 'closingDate', label: 'Closing date' },
  { key: 'fitScore', label: 'Fit' },
  { key: 'title', label: 'Role' },
  { key: 'classification', label: 'Level' },
  { key: 'agency', label: 'Agency' },
  { key: 'status', label: 'Status' },
]

const ARIA_SORT = { asc: 'ascending', desc: 'descending' } as const

export function FitBadge({ score }: { score: number | null }) {
  if (score === null) return <span className="text-muted-foreground">Not scored</span>
  const variant = score >= 4 ? 'success' : score === 3 ? 'warning' : 'secondary'
  return (
    <Badge variant={variant} aria-label={`Fit ${score} out of 5`}>
      {score}/5
    </Badge>
  )
}

export function RolesTable(props: RolesTableProps) {
  const narrow = useMediaQuery(NARROW)
  return narrow ? <RoleCards {...props} /> : <RolesDataTable {...props} />
}

function RoleCards({ roles, today, sort, selectedId, onSort, onSelect }: RolesTableProps) {
  const ascending = sort.direction === 'asc'
  return (
    <div>
      <div className="flex items-center gap-2 border-b border-border p-3">
        <label htmlFor="roles-sort" className="text-sm text-muted-foreground">
          Sort by
        </label>
        <select
          id="roles-sort"
          value={sort.key}
          onChange={(event) => onSort(event.target.value as SortKey)}
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-input bg-background px-2.5 text-base text-foreground"
        >
          {SORT_OPTIONS.map(({ key, label }) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <Button variant="outline" className="min-h-11 min-w-11" aria-label={ascending ? 'Ascending' : 'Descending'} onClick={() => onSort(sort.key)}>
          {ascending ? <ArrowUpIcon /> : <ArrowDownIcon />}
        </Button>
      </div>
      <CardList className="p-3">
        <CardListGroup heading="Open roles" count={roles.length}>
          {roles.map((role) => {
            const days = daysLeft(role.closingDate, today)
            const listing = safeHref(role.source)
            const where = [role.classification, role.agency, role.status, role.locations, role.officeArrangement, role.salary]
              .filter(Boolean)
              .join(' · ')
            return (
              <CardListItem
                key={role.id}
                className="relative"
                active={role.id === selectedId}
                // The level, agency and the rest sit under the title, not in the second row: beside the fit,
                // the closing day and the 44 px listing link that row leaves them no room, and they would wrap one letter a line.
                title={
                  <>
                    <Button
                      variant="link"
                      className="block h-auto w-full min-w-0 p-0 text-left font-medium whitespace-normal text-foreground no-underline wrap-anywhere after:absolute after:inset-0"
                      onClick={() => onSelect(role.id)}
                    >
                      {role.title}
                    </Button>
                    <span className="block font-mono text-xs font-normal text-muted-foreground wrap-anywhere">{where}</span>
                  </>
                }
                status={<FitBadge score={role.fitScore} />}
                // Below 360px the days left give way, so the closing day and the listing link stay whole.
                check={
                  <span className={days <= 3 ? 'font-medium text-warning' : undefined}>
                    <span>{formatDay(role.closingDate)}</span>
                    <span className="max-[359px]:hidden"> · {closingLabel(days)}</span>
                  </span>
                }
                time={
                  listing ? (
                    <a
                      href={listing}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open the listing for ${role.title}`}
                      className={cn(buttonVariants({ variant: 'ghost', size: 'icon-sm' }), 'relative z-10 -my-1 size-11')}
                    >
                      <ExternalLinkIcon />
                    </a>
                  ) : undefined
                }
              />
            )
          })}
        </CardListGroup>
      </CardList>
    </div>
  )
}

function RolesDataTable({ roles, today, sort, selectedId, onSort, onSelect }: RolesTableProps) {
  const sortIcon = (key: SortKey) =>
    sort.key !== key ? <ArrowUpDownIcon data-icon="inline-end" /> : sort.direction === 'asc' ? <ArrowUpIcon data-icon="inline-end" /> : <ArrowDownIcon data-icon="inline-end" />

  const sortHead = (key: SortKey, label: string) => (
    <TableHead aria-sort={sort.key === key ? ARIA_SORT[sort.direction] : undefined}>
      <Button variant="ghost" size="sm" onClick={() => onSort(key)}>
        {label}
        {sortIcon(key)}
      </Button>
    </TableHead>
  )

  return (
    <Table>
      <TableHeader>
        <TableRow>
          {sortHead('title', 'Role')}
          {sortHead('classification', 'Level')}
          {sortHead('agency', 'Agency')}
          {sortHead('closingDate', 'Closes')}
          <TableHead>Where</TableHead>
          <TableHead>Salary</TableHead>
          {sortHead('fitScore', 'Fit')}
          {sortHead('status', 'Status')}
          <TableHead>
            <span className="sr-only">Listing</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {roles.map((role) => {
          const days = daysLeft(role.closingDate, today)
          const listing = safeHref(role.source)
          const selected = role.id === selectedId
          return (
            <TableRow key={role.id} data-state={selected ? 'selected' : undefined}>
              <TableCell className="max-w-64 whitespace-normal">
                <Button variant="link" className="h-auto whitespace-normal p-0 text-left" aria-current={selected ? 'true' : undefined} onClick={() => onSelect(role.id)}>
                  {role.title}
                </Button>
              </TableCell>
              <TableCell>{role.classification}</TableCell>
              <TableCell className="max-w-48 whitespace-normal">{role.agency}</TableCell>
              <TableCell className="whitespace-nowrap">
                <div>{formatDay(role.closingDate)}</div>
                <div className={days <= 3 ? 'text-xs font-medium text-warning' : 'text-xs text-muted-foreground'}>{closingLabel(days)}</div>
              </TableCell>
              <TableCell className="max-w-48 whitespace-normal">
                <div>{role.locations}</div>
                <div className="text-xs text-muted-foreground">{role.officeArrangement}</div>
              </TableCell>
              <TableCell className="max-w-40 whitespace-normal">{role.salary}</TableCell>
              <TableCell>
                <FitBadge score={role.fitScore} />
              </TableCell>
              <TableCell>
                <Badge variant="outline">{role.status}</Badge>
              </TableCell>
              <TableCell>
                {listing && (
                  <a
                    href={listing}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Open the listing for ${role.title}`}
                    className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })}
                  >
                    <ExternalLinkIcon />
                  </a>
                )}
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

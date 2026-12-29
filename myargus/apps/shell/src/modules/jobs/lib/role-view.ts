import { DISPLAY_TIME_ZONE } from '../../../lib/display-zone'
import type { Role } from './roles'

// Pure view logic for the roles table: which roles are still open, how long they have left,
// and the sort order. Dates are calendar days (YYYY-MM-DD); the day is the display zone's,
// the same day the roles server compares closing dates against.

/** The calendar day (YYYY-MM-DD) that `now` falls on in `timeZone`. */
export function todayInZone(now: Date, timeZone: string = DISPLAY_TIME_ZONE): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
}

const DAY_MS = 24 * 60 * 60 * 1000

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS

export function daysLeft(closingDate: string, today: string): number {
  return Math.round(dayNumber(closingDate) - dayNumber(today))
}

export function closingLabel(days: number): string {
  if (days < 0) return 'Closed'
  if (days === 0) return 'Closes today'
  return days === 1 ? '1 day left' : `${days} days left`
}

/** A role closing today is still open; the server lists it until the display zone's day ends. */
export function openRoles(roles: Role[], today: string): Role[] {
  return roles.filter((role) => role.closingDate >= today)
}

export type SortKey = 'title' | 'classification' | 'agency' | 'closingDate' | 'fitScore' | 'status'
export type SortDirection = 'asc' | 'desc'
export interface SortState {
  key: SortKey
  direction: SortDirection
}

export const defaultSort: SortState = { key: 'closingDate', direction: 'asc' }

const text = (a: string, b: string) => a.localeCompare(b, 'en-AU', { sensitivity: 'base' })

// Ties break the way the server lists roles: higher fit first, unscored last, then id.
const byFitDescending = (a: Role, b: Role) => (b.fitScore ?? -1) - (a.fitScore ?? -1)

// Ascending order on one column. Fit's own ascending is low-to-high, with unscored roles
// kept last by sortRoles whichever way it runs.
function compare(a: Role, b: Role, key: SortKey): number {
  switch (key) {
    case 'closingDate':
      return a.closingDate.localeCompare(b.closingDate)
    case 'fitScore':
      return (a.fitScore ?? 0) - (b.fitScore ?? 0)
    default:
      return text(a[key], b[key])
  }
}

export function sortRoles(roles: Role[], { key, direction }: SortState): Role[] {
  const sign = direction === 'asc' ? 1 : -1
  return [...roles].sort((a, b) => {
    if (key === 'fitScore' && (a.fitScore === null) !== (b.fitScore === null)) return a.fitScore === null ? 1 : -1
    return (
      sign * compare(a, b, key) ||
      byFitDescending(a, b) ||
      a.closingDate.localeCompare(b.closingDate) ||
      a.id.localeCompare(b.id)
    )
  })
}

export function toggleSort(current: SortState, key: SortKey): SortState {
  if (current.key === key) return { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
  return { key, direction: key === 'fitScore' ? 'desc' : 'asc' }
}

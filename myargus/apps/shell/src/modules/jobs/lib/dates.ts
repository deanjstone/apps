import { DISPLAY_TIME_ZONE } from '../../../lib/display-zone'

// Closing dates are calendar days (YYYY-MM-DD), so they format in UTC and never shift a day.
export function formatDay(date: string, withYear = false): string {
  const options: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }
  if (withYear) options.year = 'numeric'
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-AU', options)
}

// A moment in time (the roles database's last write), shown in the display zone.
export function formatSynced(iso: string): string {
  const moment = new Date(iso)
  if (Number.isNaN(moment.getTime())) return iso
  return moment.toLocaleString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: DISPLAY_TIME_ZONE, timeZoneName: 'short' })
}

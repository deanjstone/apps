import { DISPLAY_TIME_ZONE } from '../../../lib/display-zone'

// Briefing dates are calendar days (YYYY-MM-DD), so they format in UTC and never shift a day.

export function formatDay(date: string, withYear = true): string {
  const options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', timeZone: 'UTC' }
  if (withYear) options.year = 'numeric'
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-AU', options)
}

export function formatWeekday(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-AU', { weekday: 'short', timeZone: 'UTC' })
}

/** A UTC instant as a clock time in a zone with its zone name, for example `09:07 NZDT` in Auckland. */
export function formatLocalTime(iso: string, timeZone: string = DISPLAY_TIME_ZONE): string {
  const instant = new Date(iso)
  if (Number.isNaN(instant.getTime())) return iso
  return new Intl.DateTimeFormat('en-AU', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false, timeZoneName: 'short' }).format(instant)
}

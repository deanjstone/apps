import type { LiveNote } from './live-notes'

export type NoteStatus = 'active' | 'failing' | 'paused' | 'auto-paused' | 'never-run'

/** The tick auto-pauses a note after this many failed runs in a row. */
export const AUTO_PAUSE_AFTER = 3

export const STATUS_LABEL: Record<NoteStatus, string> = {
  active: 'Active',
  failing: 'Failing',
  paused: 'Paused',
  'auto-paused': 'Auto-paused',
  'never-run': 'Waiting for first run',
}

/** The registry Badge variant for each status (success and warning arrived with frontend v3.1.0). */
export const STATUS_VARIANT = {
  active: 'success',
  failing: 'warning',
  paused: 'outline',
  'auto-paused': 'destructive',
  'never-run': 'secondary',
} as const satisfies Record<NoteStatus, string>

export function noteStatus(note: Pick<LiveNote, 'isActive' | 'pauseReason' | 'consecutiveFailures' | 'lastRunAt'>): NoteStatus {
  if (!note.isActive) return note.pauseReason === 'auto-failure' ? 'auto-paused' : 'paused'
  if (note.consecutiveFailures > 0) return 'failing'
  if (!note.lastRunAt) return 'never-run'
  return 'active'
}

export const CADENCE_PRESETS = [
  { label: 'Hourly', minutes: 60 },
  { label: 'Every 12 hours', minutes: 720 },
  { label: 'Daily', minutes: 1440 },
  { label: 'Weekly', minutes: 10080 },
] as const

export const DEFAULT_CADENCE_MINUTES = 1440

export function cadenceLabel(intervalMinutes: number): string {
  if (intervalMinutes % 1440 === 0) {
    const days = intervalMinutes / 1440
    return days === 1 ? 'every day' : `every ${days}d`
  }
  if (intervalMinutes % 60 === 0) {
    const hours = intervalMinutes / 60
    return hours === 1 ? 'every hour' : `every ${hours}h`
  }
  return `every ${intervalMinutes}m`
}

export function relativeTime(iso: string | null, now: number = Date.now()): string {
  if (!iso) return 'never'
  const minutes = Math.round((now - Date.parse(iso)) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  if (minutes < 1440) return `${Math.round(minutes / 60)}h ago`
  return `${Math.round(minutes / 1440)}d ago`
}

const TITLE_MAX = 60

/** The create form's starting title: the objective's first sentence, capped at a word boundary. */
export function deriveTitle(objective: string): string {
  const firstLine = objective.trim().split('\n')[0] ?? ''
  const firstSentence = firstLine.split(/[.!?](?:\s|$)/)[0] ?? ''
  const text = firstSentence.replace(/\s+/g, ' ').trim()
  if (!text) return ''
  const capped =
    text.length <= TITLE_MAX
      ? text
      : text[TITLE_MAX] === ' '
        ? text.slice(0, TITLE_MAX)
        : text.slice(0, text.lastIndexOf(' ', TITLE_MAX))
  return capped.charAt(0).toUpperCase() + capped.slice(1)
}

/** One plain line for the raw executor error, which the UI keeps expandable underneath. */
export function friendlyError(raw: string): string {
  if (/time(?:d)?[ -]?out/i.test(raw)) return 'The last run took too long and was stopped.'
  if (/empty/i.test(raw)) return 'The model returned nothing, so the previous body was kept.'
  if (/rate[ -]?limit|429/i.test(raw)) return 'The model was busy (rate limited). The next run will try again.'
  return "The last run didn't finish."
}

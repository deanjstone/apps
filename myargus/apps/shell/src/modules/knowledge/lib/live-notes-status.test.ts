// @vitest-environment node
import { describe, expect, it } from 'vitest'
import {
  AUTO_PAUSE_AFTER,
  CADENCE_PRESETS,
  STATUS_LABEL,
  STATUS_VARIANT,
  cadenceLabel,
  deriveTitle,
  friendlyError,
  noteStatus,
  relativeTime,
} from './live-notes-status'
import type { LiveNote } from './live-notes'

function note(overrides: Partial<LiveNote> = {}): LiveNote {
  return {
    id: 'n1',
    title: 'A note',
    objective: 'Track things',
    body: '',
    intervalMinutes: 1440,
    isActive: true,
    lastRunAt: '2026-10-19T09:00:00Z',
    consecutiveFailures: 0,
    lastError: null,
    lastErrorAt: null,
    pauseReason: null,
    createdAt: '2026-10-01T00:00:00Z',
    updatedAt: '2026-10-19T09:00:00Z',
    ...overrides,
  }
}

describe('noteStatus', () => {
  it('is active for a running note whose last run worked', () => {
    expect(noteStatus(note())).toBe('active')
  })

  it('is waiting for first run when an active note has never run', () => {
    expect(noteStatus(note({ lastRunAt: null }))).toBe('never-run')
  })

  it('is failing when an active note has failed runs in a row', () => {
    expect(noteStatus(note({ consecutiveFailures: 2 }))).toBe('failing')
  })

  it('prefers failing over waiting when the first runs have failed', () => {
    expect(noteStatus(note({ lastRunAt: null, consecutiveFailures: 1 }))).toBe('failing')
  })

  it('is paused when the owner paused it', () => {
    expect(noteStatus(note({ isActive: false, pauseReason: 'user' }))).toBe('paused')
  })

  it('is auto-paused when the failure streak paused it', () => {
    expect(noteStatus(note({ isActive: false, pauseReason: 'auto-failure', consecutiveFailures: 3 }))).toBe('auto-paused')
  })

  it('reads a paused note with no reason as paused', () => {
    expect(noteStatus(note({ isActive: false, pauseReason: null }))).toBe('paused')
  })

  it('keeps a paused note paused even if it never ran', () => {
    expect(noteStatus(note({ isActive: false, pauseReason: 'user', lastRunAt: null }))).toBe('paused')
  })

  it('labels all five statuses', () => {
    expect(STATUS_LABEL).toEqual({
      active: 'Active',
      failing: 'Failing',
      paused: 'Paused',
      'auto-paused': 'Auto-paused',
      'never-run': 'Waiting for first run',
    })
    expect(AUTO_PAUSE_AFTER).toBe(3)
  })

  it('gives each status a registry Badge variant, success and warning for the two running states', () => {
    expect(STATUS_VARIANT).toEqual({
      active: 'success',
      failing: 'warning',
      paused: 'outline',
      'auto-paused': 'destructive',
      'never-run': 'secondary',
    })
  })
})

describe('deriveTitle', () => {
  it('uses the first sentence of the objective', () => {
    expect(deriveTitle('Track open questions about the memory system. Drop answered ones.')).toBe(
      'Track open questions about the memory system',
    )
  })

  it('uses the first line', () => {
    expect(deriveTitle('Self-hosted hardware decisions\nWith the reasoning for each')).toBe('Self-hosted hardware decisions')
  })

  it('collapses whitespace and capitalises the first letter', () => {
    expect(deriveTitle('  collect   every   feature idea ')).toBe('Collect every feature idea')
  })

  it('cuts a long objective at a word boundary', () => {
    const title = deriveTitle('List every book or long-form article that I said I wanted to read across all of my chats')
    expect(title.length).toBeLessThanOrEqual(60)
    expect(title).toBe('List every book or long-form article that I said I wanted to')
  })

  it('is empty for a blank objective', () => {
    expect(deriveTitle('   \n ')).toBe('')
  })
})

describe('cadence', () => {
  it('offers hourly, 12h, daily and weekly presets', () => {
    expect(CADENCE_PRESETS.map((preset) => [preset.label, preset.minutes])).toEqual([
      ['Hourly', 60],
      ['Every 12 hours', 720],
      ['Daily', 1440],
      ['Weekly', 10080],
    ])
  })

  it('labels intervals in the largest whole unit', () => {
    expect(cadenceLabel(60)).toBe('every hour')
    expect(cadenceLabel(720)).toBe('every 12h')
    expect(cadenceLabel(1440)).toBe('every day')
    expect(cadenceLabel(10080)).toBe('every 7d')
    expect(cadenceLabel(45)).toBe('every 45m')
  })
})

describe('relativeTime', () => {
  const now = Date.parse('2026-10-19T09:00:00Z')

  it('says never for no run', () => {
    expect(relativeTime(null, now)).toBe('never')
  })

  it('counts minutes, hours and days back', () => {
    expect(relativeTime('2026-10-19T08:59:40Z', now)).toBe('just now')
    expect(relativeTime('2026-10-19T08:30:00Z', now)).toBe('30m ago')
    expect(relativeTime('2026-10-19T06:00:00Z', now)).toBe('3h ago')
    expect(relativeTime('2026-10-16T09:00:00Z', now)).toBe('3d ago')
  })
})

describe('friendlyError', () => {
  it('explains a timeout', () => {
    expect(friendlyError('LiveNoteRefreshExecutor timed out after 120s composing objective')).toBe(
      'The last run took too long and was stopped.',
    )
  })

  it('explains an empty model response', () => {
    expect(friendlyError('Model returned an empty body; previous body kept.')).toBe(
      'The model returned nothing, so the previous body was kept.',
    )
  })

  it('explains a rate limit', () => {
    expect(friendlyError('429 Too Many Requests: rate limit exceeded')).toBe(
      'The model was busy (rate limited). The next run will try again.',
    )
  })

  it('falls back to a generic line for anything else', () => {
    expect(friendlyError('ECONNRESET at socket 4')).toBe("The last run didn't finish.")
  })
})

import { describe, expect, it } from 'vitest'
import { formatLocalTime } from './dates'

describe('formatLocalTime', () => {
  it('shows the zone name in daylight saving and outside it, for a named zone', () => {
    expect(formatLocalTime('2026-11-24T20:07:00Z', 'Pacific/Auckland')).toBe('09:07 NZDT')
    expect(formatLocalTime('2026-07-01T00:30:00Z', 'Pacific/Auckland')).toBe('12:30 NZST')
  })

  it('uses UTC when no zone is passed and none is configured', () => {
    expect(formatLocalTime('2026-07-01T00:30:00Z')).toBe('00:30 UTC')
  })

  it('returns the input unchanged when it is not a time', () => {
    expect(formatLocalTime('not a time', 'Pacific/Auckland')).toBe('not a time')
  })
})

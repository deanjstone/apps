import { describe, expect, it } from 'vitest'
import { normalisePublishedAt } from './supabase'

describe('normalisePublishedAt', () => {
  it('keeps a parseable date as ISO', () => {
    expect(normalisePublishedAt('2026-12-01T09:00:00Z')).toBe('2026-12-01T09:00:00.000Z')
    expect(normalisePublishedAt('December 1, 2026')).toBe(new Date('December 1, 2026').toISOString())
  })

  it('drops a date Postgres could not cast, instead of failing the save', () => {
    expect(normalisePublishedAt('not a date')).toBeNull()
    expect(normalisePublishedAt('')).toBeNull()
    expect(normalisePublishedAt(null)).toBeNull()
  })
})

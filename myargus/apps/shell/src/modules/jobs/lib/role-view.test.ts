import { describe, expect, it } from 'vitest'
import { closingLabel, daysLeft, defaultSort, openRoles, sortRoles, todayInZone, toggleSort, type SortState } from './role-view'
import { role } from '../fixtures'

describe('todayInZone', () => {
  it('is the calendar day in the given zone, not UTC', () => {
    // 11:30 UTC on 30 Oct is 00:30 NZDT on 31 Oct.
    expect(todayInZone(new Date('2026-10-30T11:30:00Z'), 'Pacific/Auckland')).toBe('2026-10-31')
    expect(todayInZone(new Date('2026-10-30T10:59:00Z'), 'Pacific/Auckland')).toBe('2026-10-30')
  })

  it('follows the end of daylight saving (NZST, UTC+12)', () => {
    expect(todayInZone(new Date('2027-05-01T11:30:00Z'), 'Pacific/Auckland')).toBe('2027-05-01')
  })

  it('uses UTC when no zone is passed and none is configured', () => {
    expect(todayInZone(new Date('2026-10-30T23:30:00Z'))).toBe('2026-10-30')
  })
})

describe('daysLeft', () => {
  it('counts calendar days to the closing date', () => {
    expect(daysLeft('2026-11-04', '2026-10-31')).toBe(4)
    expect(daysLeft('2026-10-31', '2026-10-31')).toBe(0)
    expect(daysLeft('2026-10-30', '2026-10-31')).toBe(-1)
  })

  it('is exact across a month, a year and a leap day', () => {
    expect(daysLeft('2027-01-02', '2026-12-30')).toBe(3)
    expect(daysLeft('2028-03-01', '2028-02-28')).toBe(2)
  })
})

describe('closingLabel', () => {
  it.each([
    [0, 'Closes today'],
    [1, '1 day left'],
    [9, '9 days left'],
    [-1, 'Closed'],
  ])('labels %i days as %s', (days, label) => {
    expect(closingLabel(days)).toBe(label)
  })
})

describe('openRoles', () => {
  const today = '2026-10-31'

  it('keeps a role closing today and drops one that closed yesterday', () => {
    const roles = [role({ id: 'today', closingDate: '2026-10-31' }), role({ id: 'yesterday', closingDate: '2026-10-30' }), role({ id: 'later', closingDate: '2026-12-01' })]
    expect(openRoles(roles, today).map((r) => r.id)).toEqual(['today', 'later'])
  })

  it('returns nothing when every role has closed', () => {
    expect(openRoles([role({ closingDate: '2026-01-01' })], today)).toEqual([])
  })

  it('does not mutate its input', () => {
    const roles = [role({ closingDate: '2026-01-01' })]
    openRoles(roles, today)
    expect(roles).toHaveLength(1)
  })
})

describe('sortRoles', () => {
  const a = role({ id: 'a', title: 'Alpha', agency: 'Zeta Agency', classification: 'G7', closingDate: '2026-11-10', fitScore: 2, status: 'applied' })
  const b = role({ id: 'b', title: 'bravo', agency: 'Alpha Agency', classification: 'G6', closingDate: '2026-11-02', fitScore: 5, status: 'discovered' })
  const c = role({ id: 'c', title: 'Charlie', agency: 'Mid Agency', classification: 'G6', closingDate: '2026-11-02', fitScore: null, status: 'discovered' })
  const ids = (roles: ReturnType<typeof sortRoles>) => roles.map((r) => r.id)

  it('defaults to closing date ascending, then higher fit first, unscored last', () => {
    expect(defaultSort).toEqual({ key: 'closingDate', direction: 'asc' })
    expect(ids(sortRoles([a, c, b], defaultSort))).toEqual(['b', 'c', 'a'])
  })

  it('reverses closing date, keeping the fit tie-break', () => {
    expect(ids(sortRoles([a, c, b], { key: 'closingDate', direction: 'desc' }))).toEqual(['a', 'b', 'c'])
  })

  it('sorts titles without regard to case', () => {
    expect(ids(sortRoles([c, b, a], { key: 'title', direction: 'asc' }))).toEqual(['a', 'b', 'c'])
  })

  it('sorts agencies alphabetically', () => {
    expect(ids(sortRoles([a, b, c], { key: 'agency', direction: 'asc' }))).toEqual(['b', 'c', 'a'])
  })

  it('sorts fit score with unscored roles last in either direction', () => {
    expect(ids(sortRoles([c, a, b], { key: 'fitScore', direction: 'desc' }))).toEqual(['b', 'a', 'c'])
    expect(ids(sortRoles([c, a, b], { key: 'fitScore', direction: 'asc' }))).toEqual(['a', 'b', 'c'])
  })

  it('sorts by level and status, breaking ties by closing date', () => {
    expect(ids(sortRoles([a, b, c], { key: 'classification', direction: 'asc' }))).toEqual(['b', 'c', 'a'])
    expect(ids(sortRoles([b, a, c], { key: 'status', direction: 'asc' }))).toEqual(['a', 'b', 'c'])
  })

  it('does not mutate its input', () => {
    const input = [a, b, c]
    sortRoles(input, defaultSort)
    expect(ids(input)).toEqual(['a', 'b', 'c'])
  })
})

describe('toggleSort', () => {
  const current: SortState = { key: 'closingDate', direction: 'asc' }

  it('flips the direction when the same column is chosen again', () => {
    expect(toggleSort(current, 'closingDate')).toEqual({ key: 'closingDate', direction: 'desc' })
  })

  it('starts a new column ascending, except fit, which starts highest first', () => {
    expect(toggleSort(current, 'agency')).toEqual({ key: 'agency', direction: 'asc' })
    expect(toggleSort(current, 'fitScore')).toEqual({ key: 'fitScore', direction: 'desc' })
  })
})

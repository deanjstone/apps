import { describe, expect, it } from 'vitest'
import { parseStoredPlan, serialiseStoredPlan } from '../src/stored'
import type { Plan } from '../src/index'

const EMPTY: Plan = { creates: [], updates: [], deletes: [], drift: [], aliases: [], errors: [] }

describe('the stored plan file', () => {
  it('round-trips the plan with the tree and commit it was made for', () => {
    const text = serialiseStoredPlan({ version: 1, edgeTree: 'tree1', commit: 'sha1', capturedAt: '2026-11-21T00:00:00.000Z', plan: EMPTY })

    expect(parseStoredPlan(text)).toEqual({ version: 1, edgeTree: 'tree1', commit: 'sha1', capturedAt: '2026-11-21T00:00:00.000Z', plan: EMPTY })
  })

  it('refuses a file that is not a stored plan', () => {
    expect(() => parseStoredPlan('{"version":2}')).toThrow(/not a stored edge plan/)
    expect(() => parseStoredPlan('{"version":1,"capturedAt":"x","plan":{"creates":[]}}')).toThrow(/not a stored edge plan/)
  })
})

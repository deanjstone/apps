import { describe, expect, it } from 'vitest'
import { plan, planMatches } from '../src/index'
import { BASE_HOSTS, baseRegistry, registryWith, snapshot, withAnalytics } from './helpers'

const OLD_READER_ALIAS =
  '{ host: old-reader.example.invalid, platform: pages, target: reader, audience: owner, status: alias, canonical: reader.example.invalid, callers: [] }'

describe('planMatches(stored, recomputed)', () => {
  it('two plans of the same registry and live state match', () => {
    const stored = plan(baseRegistry(), snapshot('empty-live'))
    const recomputed = plan(baseRegistry(), snapshot('empty-live'))

    expect(planMatches(stored, recomputed)).toEqual({ match: true, differences: [] })
  })

  it('a plan whose changes moved on does not match, and names what differs', () => {
    const stored = plan(baseRegistry(), snapshot('empty-live'))
    const recomputed = plan(baseRegistry(), snapshot('drifted-live'))

    const verdict = planMatches(stored, recomputed)
    expect(verdict.match).toBe(false)
    expect(verdict.differences).toContain('creates')
    expect(verdict.differences).toContain('updates')
  })

  it('a registry edit between the stored plan and the deploy SHA does not match', () => {
    const stored = plan(baseRegistry(), snapshot('matching-live'))
    const edited = plan(
      registryWith({ hosts: [...BASE_HOSTS, '{ host: old.example.invalid, platform: pages, target: reader, audience: owner, status: retired }'] }),
      snapshot('retired-entry'),
    )

    expect(planMatches(stored, edited)).toEqual({ match: false, differences: ['deletes'] })
  })

  it('a registry that stopped validating does not match one that does', () => {
    const stored = plan(baseRegistry(), snapshot('empty-live'))
    const broken = plan(registryWith({ hosts: [...BASE_HOSTS, ...BASE_HOSTS] }), snapshot('empty-live'))

    expect(planMatches(stored, broken)).toMatchObject({ match: false })
    expect(planMatches(stored, broken).differences).toContain('errors')
  })

  it('drift appearing between the stored plan and the deploy does not block an apply: drift is reported, never compared', () => {
    const stored = plan(baseRegistry(), snapshot('matching-live'))
    const live = snapshot('matching-live')
    const recomputed = plan(baseRegistry(), { ...live, dns: [...live.dns, { name: 'board.example.invalid', type: 'CNAME', proxied: true }] })

    expect(recomputed.drift).toHaveLength(1)
    expect(planMatches(stored, recomputed)).toEqual({ match: true, differences: [] })
  })

  it('days passing under an alias do not make a stored plan stale: the alias report is not compared', () => {
    const registry = registryWith({ hosts: [...BASE_HOSTS, OLD_READER_ALIAS] })
    const onPrDay = plan(registry, snapshot('alias-quiet-14d'))
    const nextDay = plan(registry, {
      ...withAnalytics(snapshot('alias-quiet-14d'), 'old-reader.example.invalid', '2026-11-07T00:00:00Z'),
      capturedAt: '2026-11-22T00:00:00Z',
    })

    expect(onPrDay.aliases[0]?.daysQuiet).toBe(14)
    expect(nextDay.aliases[0]?.daysQuiet).toBe(15)
    expect(planMatches(onPrDay, nextDay)).toEqual({ match: true, differences: [] })
  })
})

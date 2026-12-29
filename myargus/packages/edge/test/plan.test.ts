import { describe, expect, it } from 'vitest'
import { plan } from '../src/index'
import { BASE_HOSTS, baseRegistry, isEmptyPlan, keys, registryWith, snapshot, withAnalytics } from './helpers'

const OLD_READER_ALIAS = (callers: string): string =>
  `{ host: old-reader.example.invalid, platform: pages, target: reader, audience: owner, status: alias, canonical: reader.example.invalid, callers: ${callers} }`

describe('plan() over the recorded scenarios', () => {
  it('empty live: every resource the registry owns is a create, nothing else', () => {
    const result = plan(baseRegistry(), snapshot('empty-live'))

    expect(result.errors).toEqual([])
    expect(keys(result.creates)).toEqual([
      'dns:api.example.invalid',
      'dns:example.invalid',
      'dns:reader.example.invalid',
      'pagesDomain:example.invalid',
      'pagesDomain:reader.example.invalid',
      'workerRoute:api.example.invalid/reader/*',
      'access:*.example.invalid',
      'access:api.example.invalid',
      'access:api.example.invalid/reader/mcp',
      'access:example.invalid',
    ])
    expect(result.updates).toEqual([])
    expect(result.deletes).toEqual([])
    expect(result.drift).toEqual([])
  })

  it('matching live: the plan is empty', () => {
    expect(isEmptyPlan(plan(baseRegistry(), snapshot('matching-live')))).toBe(true)
  })

  it('drifted live: wrong settings are updates, unknown resources are drift and nothing is deleted', () => {
    const result = plan(baseRegistry(), snapshot('drifted-live'))

    expect(result.errors).toEqual([])
    expect(result.creates).toEqual([])
    expect(keys(result.updates)).toEqual(['dns:reader.example.invalid', 'workerRoute:api.example.invalid/reader/*'])
    expect(result.updates.find((change) => change.kind === 'workerRoute')).toMatchObject({
      from: { worker: 'reader-api-old' },
      to: { worker: 'reader-api' },
    })
    expect(result.updates.find((change) => change.kind === 'dns')).toMatchObject({ from: { proxied: false }, to: { proxied: true } })
    expect(result.deletes).toEqual([])
    expect(keys(result.drift)).toEqual(['dns:board.example.invalid', 'workerRoute:api.example.invalid/legacy/*', 'access:ops.example.invalid'])
  })

  it('retired entry: its live resources are deletes, an unknown resource beside them stays drift', () => {
    const registry = registryWith({
      hosts: [...BASE_HOSTS, '{ host: old.example.invalid, platform: pages, target: reader, audience: owner, status: retired }'],
    })
    const result = plan(registry, snapshot('retired-entry'))

    expect(result.errors).toEqual([])
    expect(keys(result.deletes)).toEqual(['dns:old.example.invalid', 'pagesDomain:old.example.invalid'])
    expect(result.creates).toEqual([])
    expect(result.updates).toEqual([])
    expect(keys(result.drift)).toEqual(['dns:board.example.invalid'])
  })

  it('retired entry with nothing live changes nothing', () => {
    const registry = registryWith({
      hosts: [...BASE_HOSTS, '{ host: old.example.invalid, platform: pages, target: reader, audience: owner, status: retired }'],
    })
    expect(isEmptyPlan(plan(registry, snapshot('matching-live')))).toBe(true)
  })

  it('alias with callers left: reported with its callers and not safe to retire, however quiet', () => {
    const registry = registryWith({
      hosts: [...BASE_HOSTS, OLD_READER_ALIAS('[mcp-config:claude-ai, webhook:github-argus]')],
    })
    const result = plan(registry, withAnalytics(snapshot('alias-with-callers'), 'old-reader.example.invalid', '2026-10-01T00:00:00Z'))

    expect(result.errors).toEqual([])
    expect(result.creates).toEqual([])
    expect(result.aliases).toEqual([
      {
        host: 'old-reader.example.invalid',
        canonical: 'reader.example.invalid',
        lastHit: '2026-10-01T00:00:00Z',
        daysQuiet: 51,
        callers: ['mcp-config:claude-ai', 'webhook:github-argus'],
        callersLeft: 2,
        safeToRetire: false,
      },
    ])
  })

  it('alias quiet 14 days with no callers: safe to retire', () => {
    const registry = registryWith({ hosts: [...BASE_HOSTS, OLD_READER_ALIAS('[]')] })
    const result = plan(registry, snapshot('alias-quiet-14d'))

    expect(result.errors).toEqual([])
    expect(result.aliases).toMatchObject([{ host: 'old-reader.example.invalid', daysQuiet: 14, callersLeft: 0, safeToRetire: true }])
  })

  it('alias quiet only 13 days is not yet safe', () => {
    const registry = registryWith({ hosts: [...BASE_HOSTS, OLD_READER_ALIAS('[]')] })
    const result = plan(registry, withAnalytics(snapshot('alias-quiet-14d'), 'old-reader.example.invalid', '2026-11-08T00:00:00Z'))

    expect(result.aliases).toMatchObject([{ daysQuiet: 13, safeToRetire: false }])
  })

  it('alias with no hit inside the analytics window counts as quiet for the whole window', () => {
    const registry = registryWith({ hosts: [...BASE_HOSTS, OLD_READER_ALIAS('[]')] })
    const result = plan(registry, withAnalytics(snapshot('alias-quiet-14d'), 'old-reader.example.invalid', null))

    expect(result.aliases).toMatchObject([{ lastHit: null, daysQuiet: 30, safeToRetire: true }])
  })

  it('alias the analytics know nothing about is never safe to retire', () => {
    const registry = registryWith({ hosts: [...BASE_HOSTS, OLD_READER_ALIAS('[]')] })
    const withoutHost = snapshot('alias-quiet-14d')
    const result = plan(registry, { ...withoutHost, analytics: { windowDays: 30, hosts: {} } })

    expect(result.aliases).toMatchObject([{ lastHit: null, daysQuiet: null, safeToRetire: false }])
  })
})

describe('what the registry owns in Cloudflare', () => {
  it('an app host is outside the owner wildcard: it gets its own bypass Access app', () => {
    const registry = registryWith({
      hosts: [...BASE_HOSTS, '{ host: budget.example.invalid, platform: pages, target: budget, audience: app, status: live }'],
      exposed: ['{ host: budget.example.invalid, audience: app, signup: invite, reason: invited people with app-managed accounts }'],
    })
    const live = snapshot('matching-live')
    const result = plan(registry, { ...live, deployed: { ...live.deployed, pages: [...live.deployed.pages, 'budget'] } })

    expect(result.errors).toEqual([])
    expect(keys(result.creates)).toEqual(['dns:budget.example.invalid', 'pagesDomain:budget.example.invalid', 'access:budget.example.invalid'])
    expect(result.creates.find((change) => change.kind === 'access')).toMatchObject({ to: { preset: 'bypass' } })
  })

  it('a Worker custom domain host binds its Worker', () => {
    const registry = registryWith({
      hosts: [...BASE_HOSTS, '{ host: ops.example.invalid, platform: worker, target: ops-ui, audience: owner, status: live }'],
    })
    const live = snapshot('matching-live')
    const result = plan(registry, { ...live, deployed: { ...live.deployed, workers: [...live.deployed.workers, 'ops-ui'] } })

    expect(keys(result.creates)).toEqual(['dns:ops.example.invalid', 'workerDomain:ops.example.invalid'])
    expect(result.creates.find((change) => change.kind === 'workerDomain')).toMatchObject({ to: { worker: 'ops-ui' } })
  })

  it('a tunnel host asks for DNS and Access only, even when it names its future Worker target', () => {
    const registry = registryWith({
      hosts: [...BASE_HOSTS, '{ host: ops.example.invalid, platform: tunnel, target: ops-ui, audience: owner, status: live }'],
    })
    const result = plan(registry, snapshot('matching-live'))

    expect(result.errors).toEqual([])
    expect(keys(result.creates)).toEqual(['dns:ops.example.invalid'])
  })

  it('planned entries are applied as nothing, and a registry of planned entries plans nothing against empty live', () => {
    const registry = registryWith({
      hosts: [
        '{ host: example.invalid, platform: pages, target: myargus, audience: owner, status: planned }',
        '{ host: ops.example.invalid, audience: owner, status: planned }',
        '{ host: api.example.invalid, platform: routes, audience: machine, status: planned }',
      ],
      apiApps: ['{ app: reader, path: /reader, worker: reader-api, status: planned }'],
    })
    expect(isEmptyPlan(plan(registry, snapshot('empty-live')))).toBe(true)
  })

  it('the plan is the same however the registry lists its entries', () => {
    const forward = plan(baseRegistry(), snapshot('empty-live'))
    const reversed = plan(registryWith({ hosts: [...BASE_HOSTS].reverse() }), snapshot('empty-live'))
    expect(reversed).toEqual(forward)
  })
})

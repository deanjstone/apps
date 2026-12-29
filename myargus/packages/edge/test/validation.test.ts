import { describe, expect, it } from 'vitest'
import { plan, parseRegistry, type Plan } from '../src/index'
import { BASE_API_APPS, BASE_BYPASSES, BASE_HOSTS, baseRegistry, codes, isEmptyPlan, registryWith, registryYaml, snapshot, withAnalytics } from './helpers'

const planOf = (overrides: Parameters<typeof registryWith>[0], live = 'matching-live'): Plan => plan(registryWith(overrides), snapshot(live))
const withHosts = (...extra: string[]): string[] => [...BASE_HOSTS, ...extra]
const withBypass = (entry: string): string[] => [...BASE_BYPASSES, entry]
const subjectsOf = (result: Plan, code: string): string[] => result.errors.filter((error) => error.code === code).map((error) => error.subject)

describe('a valid registry', () => {
  it('has no validation errors', () => {
    expect(plan(baseRegistry(), snapshot('matching-live')).errors).toEqual([])
  })

  it('with any error returns the errors and no changes, because no plan from an invalid registry can be trusted', () => {
    const result = planOf({ hosts: withHosts(BASE_HOSTS[1]!) }, 'empty-live')

    expect(result.errors.length).toBeGreaterThan(0)
    expect(result.creates).toEqual([])
    expect(result.updates).toEqual([])
    expect(result.deletes).toEqual([])
    expect(result.drift).toEqual([])
    expect(result.aliases).toEqual([])
  })
})

describe('names and duplicates', () => {
  it('duplicate hostname', () => {
    const result = planOf({ hosts: withHosts(BASE_HOSTS[1]!) })
    expect(codes(result)).toEqual(['duplicate-host'])
    expect(subjectsOf(result, 'duplicate-host')).toEqual(['reader.example.invalid'])
  })

  it('duplicate path key', () => {
    const result = planOf({ apiApps: [...BASE_API_APPS, '{ app: reader, path: /reader, worker: reader-two, status: planned }'] })
    expect(codes(result)).toEqual(['duplicate-path-key'])
    expect(subjectsOf(result, 'duplicate-path-key')).toEqual(['api.example.invalid/reader'])
  })

  it.each([
    ['uppercase', 'Reader.example.invalid'],
    ['an underscore', 'my_reader.example.invalid'],
    ['outside the zone', 'reader.example.org'],
    ['a leading hyphen', '-reader.example.invalid'],
    ['two labels deep', 'a.b.example.invalid'],
  ])('bad host name: %s', (_label, host) => {
    const result = planOf({ hosts: withHosts(`{ host: ${host}, platform: pages, target: reader, audience: owner, status: planned }`) })
    expect(codes(result)).toEqual(['bad-name'])
  })

  it('bad app name', () => {
    const result = planOf({ apiApps: ['{ app: Reader_App, path: /Reader_App, worker: reader-api, status: planned }'] })
    expect(codes(result)).toContain('bad-name')
  })

  it('an api path that is not /<app>', () => {
    const result = planOf({ apiApps: ['{ app: reader, path: /read, worker: reader-api, status: planned }'] })
    expect(codes(result)).toEqual(['bad-name'])
  })

  it('bad target name', () => {
    const result = planOf({ hosts: withHosts('{ host: ops.example.invalid, platform: worker, target: Ops UI, audience: owner, status: planned }') })
    expect(codes(result)).toEqual(['bad-name'])
  })
})

describe('bypasses', () => {
  it('a bypass outside api', () => {
    const result = planOf({
      bypasses: withBypass('{ host: reader.example.invalid, path: /reader/mcp, verify: bearer, reason: because }'),
    })
    expect(codes(result)).toEqual(['bypass-outside-api'])
  })

  it.each([
    ['a path that is not under an app', '/webhook/*'],
    ['a wildcard mcp', '/reader/mcp/*'],
    ['an exact webhook path', '/reader/webhook/github'],
    ['an app path', '/reader/articles'],
    ['a whole app', '/reader/*'],
  ])('a bypass that is not exactly /<app>/webhook/* or /<app>/mcp: %s', (_label, path) => {
    const result = planOf({ bypasses: withBypass(`{ host: api.example.invalid, path: ${path}, verify: hmac, reason: because }`) })
    expect(codes(result)).toEqual(['bypass-bad-path'])
  })

  it('a bypass without verify', () => {
    const result = planOf({ bypasses: withBypass('{ host: api.example.invalid, path: /reader/webhook/*, reason: because }') })
    expect(codes(result)).toEqual(['bypass-missing-verify'])
  })

  it('a bypass verified by something other than hmac or bearer', () => {
    const result = planOf({ bypasses: withBypass('{ host: api.example.invalid, path: /reader/webhook/*, verify: none, reason: because }') })
    expect(codes(result)).toEqual(['bypass-bad-verify'])
  })

  it('a bypass without a reason', () => {
    const result = planOf({ bypasses: withBypass('{ host: api.example.invalid, path: /reader/webhook/*, verify: hmac }') })
    expect(codes(result)).toEqual(['exposed-missing-reason'])
  })

  it('a bypass declared in apps.yaml instead of exposed.yaml', () => {
    const files = registryYaml()
    const registry = parseRegistry({
      ...files,
      apps: files.apps.replace('{ app: reader, path: /reader, worker: reader-api, status: live }', '{ app: reader, path: /reader, worker: reader-api, status: live, bypass: { path: /reader/mcp, verify: bearer } }'),
    })
    expect(codes(plan(registry, snapshot('matching-live')))).toEqual(['bypass-outside-exposed'])
  })

  it('a valid webhook and mcp bypass each become a bypass Access app', () => {
    const result = plan(
      registryWith({ bypasses: withBypass('{ host: api.example.invalid, path: /reader/webhook/*, verify: hmac, reason: github deliveries are signed }') }),
      snapshot('matching-live'),
    )
    expect(result.errors).toEqual([])
    expect(result.creates.map((change) => change.key)).toEqual(['api.example.invalid/reader/webhook/*'])
  })
})

describe('exposure', () => {
  it('an exposed.yaml entry without a reason', () => {
    const result = planOf({
      hosts: withHosts('{ host: budget.example.invalid, platform: pages, target: budget, audience: app, status: planned }'),
      exposed: ['{ host: budget.example.invalid, audience: app, signup: invite }'],
    })
    expect(codes(result)).toEqual(['exposed-missing-reason'])
  })

  it('an app entry without signup: invite', () => {
    const result = planOf({
      hosts: withHosts('{ host: budget.example.invalid, platform: pages, target: budget, audience: app, status: planned }'),
      exposed: ['{ host: budget.example.invalid, audience: app, reason: invited people }'],
    })
    expect(codes(result)).toEqual(['app-missing-signup'])
  })

  it('an app entry whose signup is open', () => {
    const result = planOf({
      hosts: withHosts('{ host: budget.example.invalid, platform: pages, target: budget, audience: app, status: planned }'),
      exposed: ['{ host: budget.example.invalid, audience: app, signup: open, reason: anyone }'],
    })
    expect(codes(result)).toEqual(['app-missing-signup'])
  })

  it.each([
    ['app', 'app'],
    ['public', 'public'],
  ])('a %s host declared in apps.yaml with no exposed.yaml entry', (audience) => {
    const result = planOf({
      hosts: withHosts(`{ host: budget.example.invalid, platform: pages, target: budget, audience: ${audience}, status: planned }`),
    })
    expect(codes(result)).toEqual(['undeclared-exposure'])
    expect(subjectsOf(result, 'undeclared-exposure')).toEqual(['budget.example.invalid'])
  })

  it('an exposed.yaml entry for a host apps.yaml does not list', () => {
    const result = planOf({ exposed: ['{ host: ghost.example.invalid, audience: public, reason: because }'] })
    expect(codes(result)).toEqual(['exposed-unknown-host'])
  })

  it('an exposed.yaml entry that disagrees with the host audience', () => {
    const result = planOf({ exposed: ['{ host: reader.example.invalid, audience: public, reason: because }'] })
    expect(codes(result)).toEqual(['exposed-audience-mismatch'])
  })

  it('a public host with a reason is valid', () => {
    const result = planOf({
      hosts: withHosts('{ host: status.example.invalid, platform: pages, target: status, audience: public, status: planned }'),
      exposed: ['{ host: status.example.invalid, audience: public, reason: the public status page }'],
    })
    expect(result.errors).toEqual([])
  })

  it('the reserved guests audience cannot be declared yet', () => {
    const result = planOf({ hosts: withHosts('{ host: share.example.invalid, platform: pages, target: share, audience: guests, status: planned }') })
    expect(codes(result)).toEqual(['audience-reserved'])
  })

  it('an unknown audience', () => {
    const result = planOf({ hosts: withHosts('{ host: x.example.invalid, platform: pages, target: x, audience: everyone, status: planned }') })
    expect(codes(result)).toEqual(['bad-audience'])
  })
})

describe('statuses and transitions', () => {
  it('an unknown status', () => {
    const result = planOf({ hosts: withHosts('{ host: x.example.invalid, platform: pages, target: x, audience: owner, status: maybe }') })
    expect(codes(result)).toEqual(['bad-status'])
  })

  it('an api app cannot be an alias or a redirect: machine endpoints keep serving on the old host instead', () => {
    const result = planOf({ apiApps: ['{ app: reader, path: /reader, worker: reader-api, status: redirect }'] })
    expect(codes(result)).toEqual(['bad-status'])
  })

  it('a live entry needs a platform and a target, a planned one may leave them out', () => {
    const live = planOf({ hosts: withHosts('{ host: ops.example.invalid, audience: owner, status: live }') })
    expect(codes(live)).toEqual(['missing-target'])

    const planned = planOf({ hosts: withHosts('{ host: ops.example.invalid, audience: owner, status: planned }') })
    expect(planned.errors).toEqual([])
  })

  it('an alias must name a live canonical host', () => {
    const missing = planOf({ hosts: withHosts('{ host: old.example.invalid, platform: pages, target: reader, audience: owner, status: alias }') })
    expect(codes(missing)).toEqual(['bad-canonical'])

    const retired = planOf({
      hosts: [
        ...BASE_HOSTS,
        '{ host: gone.example.invalid, platform: pages, target: reader, audience: owner, status: retired }',
        '{ host: old.example.invalid, platform: pages, target: reader, audience: owner, status: redirect, canonical: gone.example.invalid }',
      ],
    })
    expect(codes(retired)).toEqual(['bad-canonical'])

    const unknown = planOf({
      hosts: withHosts('{ host: old.example.invalid, platform: pages, target: reader, audience: owner, status: alias, canonical: nowhere.example.invalid }'),
    })
    expect(codes(unknown)).toEqual(['bad-canonical'])
  })

  it('canonical belongs to aliases and redirects only', () => {
    const result = planOf({
      hosts: withHosts('{ host: ops.example.invalid, platform: pages, target: ops, audience: owner, status: live, canonical: reader.example.invalid }'),
    })
    expect(codes(result)).toEqual(['canonical-not-allowed'])
  })

  it('a planned entry cannot already be live in Cloudflare: that is a step back, not a plan', () => {
    const result = plan(
      registryWith({
        hosts: [
          '{ host: example.invalid, platform: pages, target: myargus, audience: owner, status: planned }',
          BASE_HOSTS[1]!,
          BASE_HOSTS[2]!,
        ],
      }),
      snapshot('matching-live'),
    )
    expect(codes(result)).toContain('bad-transition')
    expect(subjectsOf(result, 'bad-transition')).toContain('example.invalid')
  })

  it('retiring an entry that still lists callers is refused', () => {
    const result = planOf({
      hosts: withHosts('{ host: old.example.invalid, platform: pages, target: reader, audience: owner, status: retired, callers: [webhook:github] }'),
    })
    expect(codes(result)).toEqual(['retire-has-callers'])
  })

  it('retiring an entry that had a hit inside 14 days is refused, one quiet for 14 days is allowed', () => {
    const registry = registryWith({
      hosts: withHosts('{ host: old.example.invalid, platform: pages, target: reader, audience: owner, status: retired }'),
    })
    const busy = plan(registry, withAnalytics(snapshot('matching-live'), 'old.example.invalid', '2026-11-08T00:00:00Z'))
    expect(codes(busy)).toEqual(['retire-not-quiet'])

    const quiet = plan(registry, withAnalytics(snapshot('matching-live'), 'old.example.invalid', '2026-11-07T00:00:00Z'))
    expect(quiet.errors).toEqual([])
  })
})

describe('deployed targets', () => {
  it('a live entry whose Pages project is not deployed', () => {
    const live = snapshot('matching-live')
    const result = plan(baseRegistry(), { ...live, deployed: { ...live.deployed, pages: ['myargus'] } })
    expect(codes(result)).toEqual(['target-not-deployed'])
    expect(subjectsOf(result, 'target-not-deployed')).toEqual(['reader.example.invalid'])
  })

  it('a live api app whose Worker is not deployed', () => {
    const live = snapshot('matching-live')
    const result = plan(baseRegistry(), { ...live, deployed: { ...live.deployed, workers: [] } })
    expect(codes(result)).toEqual(['target-not-deployed'])
    expect(subjectsOf(result, 'target-not-deployed')).toEqual(['api.example.invalid/reader'])
  })

  it('a planned entry needs no deployed target', () => {
    const result = planOf({
      hosts: withHosts('{ host: ops.example.invalid, platform: worker, target: ops-ui, audience: owner, status: planned }'),
    })
    expect(result.errors).toEqual([])
  })

  it('an external target needs no deployed target in the snapshot', () => {
    const registry = registryWith({
      hosts: withHosts('{ host: budget.example.invalid, platform: pages, target: budget, audience: app, status: live }'),
      exposed: ['{ host: budget.example.invalid, audience: app, signup: invite, reason: invited people with app-managed accounts }'],
    })
    const live = snapshot('matching-live')
    expect(codes(plan(registry, live))).toEqual(['target-not-deployed'])

    const result = plan(registry, live, [{ platform: 'pages', target: 'budget' }])
    expect(result.errors).toEqual([])
  })

  it('an external api Worker needs no deployed target in the snapshot', () => {
    const live = snapshot('matching-live')
    const result = plan(baseRegistry(), { ...live, deployed: { ...live.deployed, workers: [] } }, [{ platform: 'worker', target: 'reader-api' }])
    expect(result.errors).toEqual([])
  })
})

describe('the api host', () => {
  it('a live api app needs a live api host', () => {
    const result = planOf({
      hosts: [BASE_HOSTS[0]!, BASE_HOSTS[1]!, '{ host: api.example.invalid, platform: routes, audience: machine, status: planned }'],
      bypasses: [],
    })
    expect(codes(result)).toContain('api-host-not-live')
  })

  it('a registry with api apps and no api host entry', () => {
    const result = planOf({ hosts: [BASE_HOSTS[0]!, BASE_HOSTS[1]!], bypasses: [] })
    expect(codes(result)).toContain('api-host-missing')
  })
})

describe('modules', () => {
  it('a module on a host apps.yaml does not list', () => {
    const result = planOf({ modules: ['{ host: ghost.example.invalid, id: plans, path: /plans, label: Plans }'] })
    expect(codes(result)).toEqual(['module-unknown-host'])
  })

  it('duplicate module paths on one host', () => {
    const result = planOf({
      modules: [
        '{ host: example.invalid, id: plans, path: /plans, label: Plans }',
        '{ host: example.invalid, id: more-plans, path: /plans, label: More plans }',
      ],
    })
    expect(codes(result)).toEqual(['duplicate-path-key'])
  })

  it('modules create no Cloudflare resources', () => {
    const result = planOf({ modules: ['{ host: example.invalid, id: plans, path: /plans, label: Plans }'] })
    expect(isEmptyPlan(result)).toBe(true)
  })
})

describe('access presets', () => {
  it('both presets must exist, and name identities only', () => {
    const result = planOf({ presets: '{ owner: { identities: [owner] } }' })
    expect(codes(result)).toEqual(['missing-preset'])
  })
})

describe('shapes', () => {
  it('a document of the wrong shape is a named error, not a crash', () => {
    const result = plan({ apps: 'nonsense', exposed: null, modules: [] }, snapshot('empty-live'))
    expect(codes(result)).toContain('invalid-shape')
    expect(result.creates).toEqual([])
  })

  it('a host entry missing its hostname', () => {
    const result = planOf({ hosts: withHosts('{ platform: pages, target: x, audience: owner, status: planned }') })
    expect(codes(result)).toEqual(['invalid-shape'])
  })

  it('a live snapshot of the wrong shape is a named error', () => {
    const result = plan(baseRegistry(), { capturedAt: 'yesterday' } as never)
    expect(codes(result)).toEqual(['invalid-snapshot'])
  })
})

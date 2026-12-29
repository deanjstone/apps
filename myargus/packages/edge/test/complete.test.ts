import { describe, expect, it } from 'vitest'
import { BASE_HOSTS, registryWith } from './helpers'
import { checkComplete, parseExternalTargets, type CompleteFinding, type ExternalTarget } from '../src/complete'
import type { ConfigFile } from '../src/routes'

const config = (path: string, text: string): ConfigFile => ({ path, text })

const PAGES = config('wrangler.toml', ['name = "myargus"', 'pages_build_output_dir = "apps/shell/dist"'].join('\n'))
const READER_PAGES = config('apps/reader/wrangler.toml', ['name = "reader"', 'pages_build_output_dir = "dist"'].join('\n'))
const READER_API = config('workers/reader-api/wrangler.toml', 'name = "reader-api"\nmain = "src/index.ts"')
const OPS_UI = config('workers/ops-ui/wrangler.toml', 'name = "ops-ui"\nmain = "src/index.ts"')

const ALL = [PAGES, READER_PAGES, READER_API]
const QUIET = registryWith({ hosts: ['{ host: api.example.invalid, platform: routes, audience: machine, status: planned }'], apiApps: [] })
const OPS_HOST = '{ host: ops.example.invalid, platform: worker, target: ops-ui, audience: owner, status: live }'
const codesOf = (findings: CompleteFinding[]): string[] => findings.map((finding) => finding.code)

describe('an app in the repo must have its registry entry', () => {
  it('is complete when every config names a target the registry lists', () => {
    expect(checkComplete(registryWith(), ALL, [])).toEqual([])
  })

  it('fails a Worker whose name no host target or api app lists, and names what to add', () => {
    const findings = checkComplete(registryWith(), [...ALL, OPS_UI], [])
    expect(codesOf(findings)).toEqual(['app-not-registered'])
    expect(findings[0]).toMatchObject({ file: 'workers/ops-ui/wrangler.toml', subject: 'ops-ui' })
    expect(findings[0]?.message).toContain('edge/apps.yaml')
  })

  it('takes a planned entry as enough: reserving the name is the first step of the recipe', () => {
    const planned = '{ host: ops.example.invalid, platform: worker, target: ops-ui, audience: owner, status: planned }'
    const registry = registryWith({ hosts: [...BASE_HOSTS, planned] })
    expect(checkComplete(registry, [...ALL, OPS_UI], [])).toEqual([])
  })

  it('takes a retired entry as enough too: the code is still in the repo until it is deleted', () => {
    const retired = '{ host: ops.example.invalid, platform: worker, target: ops-ui, audience: owner, status: retired }'
    const registry = registryWith({ hosts: [...BASE_HOSTS, retired] })
    expect(checkComplete(registry, [...ALL, OPS_UI], [])).toEqual([])
  })

  it('matches a Pages config against Pages targets only, so a Worker entry does not cover it', () => {
    const asWorker = '{ host: example.invalid, platform: worker, target: myargus, audience: owner, status: live }'
    const registry = registryWith({ hosts: [asWorker, '{ host: api.example.invalid, platform: routes, audience: machine, status: live }'], apiApps: [] })
    const findings = checkComplete(registry, [PAGES], [])
    expect(codesOf(findings)).toContain('app-not-registered')
  })

  it('reads a Worker named by an api app', () => {
    const named = config('workers/jobs-api/wrangler.toml', 'name = "jobs-api"')
    const registry = registryWith({
      hosts: ['{ host: api.example.invalid, platform: routes, audience: machine, status: planned }'],
      apiApps: ['{ app: jobs, path: /jobs, worker: jobs-api, status: planned }'],
    })
    expect(checkComplete(registry, [named], [])).toEqual([])
    expect(codesOf(checkComplete(QUIET, [named], []))).toEqual(['app-not-registered'])
  })

  it('reads json and jsonc configs', () => {
    const jsonc = config('workers/ops-ui/wrangler.jsonc', '{ // the Worker\n "name": "ops-ui", }')
    const registry = registryWith({ hosts: [...BASE_HOSTS, OPS_HOST] })
    expect(checkComplete(registry, [...ALL, jsonc], [])).toEqual([])
  })

  it('fails a config with no name, because nothing can match it to an entry', () => {
    const findings = checkComplete(QUIET, [config('workers/x/wrangler.toml', 'main = "src/index.ts"')], [])
    expect(codesOf(findings)).toEqual(['config-no-name'])
  })

  it('fails a config that does not parse', () => {
    const findings = checkComplete(QUIET, [config('workers/x/wrangler.toml', 'name = ')], [])
    expect(codesOf(findings)).toEqual(['config-unreadable'])
  })

  it('reports only the registry errors when the registry is invalid: nothing is compared against it', () => {
    const findings = checkComplete(registryWith({ hosts: [...BASE_HOSTS, BASE_HOSTS[0] ?? ''] }), [OPS_UI], [])
    expect(codesOf(findings)).toEqual(['registry-invalid'])
  })
})

describe('a serving registry entry must have its code', () => {
  it('fails a live Worker host with no config in the repo', () => {
    const registry = registryWith({ hosts: [...BASE_HOSTS, OPS_HOST] })
    const findings = checkComplete(registry, ALL, [])
    expect(codesOf(findings)).toEqual(['entry-without-code'])
    expect(findings[0]).toMatchObject({ file: 'edge/apps.yaml', subject: 'ops.example.invalid' })
  })

  it('fails a live api app whose Worker has no config', () => {
    const findings = checkComplete(registryWith(), [PAGES, READER_PAGES], [])
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ code: 'entry-without-code', subject: 'api.example.invalid/reader' })
  })

  it('applies to alias and redirect entries, which still serve', () => {
    const hosts = [
      ...BASE_HOSTS,
      '{ host: old.example.invalid, platform: worker, target: old-ui, audience: owner, status: alias, canonical: ops.example.invalid }',
      OPS_HOST,
    ]
    const findings = checkComplete(registryWith({ hosts }), [...ALL, OPS_UI], [])
    expect(findings.map((finding) => finding.subject)).toEqual(['old.example.invalid'])
  })

  it('asks nothing of planned and retired entries', () => {
    const hosts = [
      ...BASE_HOSTS,
      '{ host: ops.example.invalid, platform: worker, target: ops-ui, audience: owner, status: planned }',
      '{ host: gone.example.invalid, platform: worker, target: gone-ui, audience: owner, status: retired }',
    ]
    expect(checkComplete(registryWith({ hosts }), ALL, [])).toEqual([])
  })

  it('asks nothing of the api host itself, which has no target', () => {
    expect(checkComplete(registryWith({ apiApps: [] }), [PAGES, READER_PAGES], [])).toEqual([])
  })

  it('asks nothing of a live tunnel host, which has no target', () => {
    const tunnel = '{ host: ops.example.invalid, platform: tunnel, audience: owner, status: live }'
    expect(checkComplete(registryWith({ hosts: [...BASE_HOSTS, tunnel] }), ALL, [])).toEqual([])
  })

  it('keeps the optional Worker target of a tunnel host registered', () => {
    const tunnel = '{ host: ops.example.invalid, platform: tunnel, target: ops-ui, audience: owner, status: live }'
    expect(checkComplete(registryWith({ hosts: [...BASE_HOSTS, tunnel] }), [...ALL, OPS_UI], [])).toEqual([])
  })

  it('wants a Worker config for a Worker target and a Pages config for a Pages target', () => {
    const asWorker = config('workers/reader/wrangler.toml', 'name = "reader"')
    const findings = checkComplete(registryWith(), [PAGES, asWorker, READER_API], [])
    expect(findings.map((finding) => finding.code)).toEqual(['app-not-registered', 'entry-without-code'])
  })

  it('is excused for a target the external list names, whose code lives in another repo', () => {
    const external: ExternalTarget[] = [{ platform: 'pages', target: 'reader' }]
    expect(checkComplete(registryWith(), [PAGES, READER_API], external)).toEqual([])
  })
})

describe('the list of targets whose code is in another repo', () => {
  it('parses lines of platform, target and a written reason', () => {
    const text = '# header\n\npages stockade  # deployed from the stockade repo\nworker taskview-proxy # third-party app\n'
    const parsed = parseExternalTargets(text)
    expect(parsed.errors).toEqual([])
    expect(parsed.targets).toEqual([
      { platform: 'pages', target: 'stockade' },
      { platform: 'worker', target: 'taskview-proxy' },
    ])
  })

  it.each([
    ['a line with no reason', 'pages stockade\n'],
    ['an unknown platform', 'lambda x # reason\n'],
    ['a repeated line', 'pages a # r\npages a # r\n'],
    ['too many fields', 'pages a b # reason\n'],
  ])('rejects %s', (_label, text) => {
    expect(codesOf(parseExternalTargets(text).errors)).toEqual(['external-bad-line'])
  })

  it('calls a line stale once the repo has the config for its target', () => {
    const findings = checkComplete(registryWith(), ALL, [{ platform: 'pages', target: 'reader' }])
    expect(codesOf(findings)).toEqual(['external-stale'])
  })

  it('calls a line stale when no registry entry targets it', () => {
    const findings = checkComplete(registryWith(), ALL, [{ platform: 'worker', target: 'nothing' }])
    expect(codesOf(findings)).toEqual(['external-stale'])
  })
})

import { describe, expect, it } from 'vitest'
import { BASE_API_APPS, BASE_HOSTS, registryWith } from './helpers'
import { checkRoutes, parseLegacyRoutes, readConfigRoutes, type ConfigFile, type LegacyRoute, type RouteFinding } from '../src/routes'

const toml = (path: string, text: string): ConfigFile => ({ path, text })

const codesOf = (findings: RouteFinding[]): string[] => findings.map((finding) => finding.code)

const API_WORKER = [
  'name = "reader-api"',
  '[[routes]]',
  'pattern = "api.example.invalid/reader/*"',
  'zone_name = "example.invalid"',
].join('\n')

describe('reading routes out of a wrangler config', () => {
  it('reads [[routes]] tables, a route string and a custom_domain table from toml', () => {
    const text = [
      'name = "app"',
      'route = "a.example.invalid/*"',
      '[[routes]]',
      'pattern = "b.example.invalid/x/*"',
      'zone_name = "example.invalid"',
      '[[routes]]',
      'pattern = "c.example.invalid"',
      'custom_domain = true',
    ].join('\n')
    const read = readConfigRoutes('app/wrangler.toml', text)
    expect(read.error).toBeUndefined()
    expect(read.name).toBe('app')
    expect(read.routes).toEqual([
      { kind: 'route', pattern: 'a.example.invalid/*' },
      { kind: 'route', pattern: 'b.example.invalid/x/*' },
      { kind: 'custom_domain', pattern: 'c.example.invalid' },
    ])
  })

  it('reads a routes array of strings and objects from json with comments and trailing commas', () => {
    const text = `{
      // the worker
      "name": "app",
      "routes": ["a.example.invalid/*", { "pattern": "b.example.invalid", "custom_domain": true },],
      "vars": { "URL": "https://x.example.invalid/*/not-a-route" /* inline */ },
    }`
    const read = readConfigRoutes('app/wrangler.jsonc', text)
    expect(read.error).toBeUndefined()
    expect(read.routes).toEqual([
      { kind: 'route', pattern: 'a.example.invalid/*' },
      { kind: 'custom_domain', pattern: 'b.example.invalid' },
    ])
  })

  it('reads routes under env.<name> too, so an environment cannot hide a binding', () => {
    const text = ['name = "app"', '[env.staging]', 'route = "s.example.invalid/*"'].join('\n')
    expect(readConfigRoutes('app/wrangler.toml', text).routes).toEqual([{ kind: 'route', pattern: 's.example.invalid/*', env: 'staging' }])
  })

  it('finds no route in a Pages config', () => {
    const text = ['name = "myargus"', 'pages_build_output_dir = "apps/shell/dist"'].join('\n')
    expect(readConfigRoutes('wrangler.toml', text)).toEqual({ name: 'myargus', routes: [] })
  })

  it('reports a config it cannot parse and a route it cannot read, never skipping them', () => {
    expect(readConfigRoutes('a/wrangler.toml', 'name = ').error).toBeDefined()
    expect(readConfigRoutes('a/wrangler.json', '{ "name": ').error).toBeDefined()
    expect(readConfigRoutes('a/wrangler.toml', 'routes = [1]').error).toMatch(/route/)
  })
})

describe('comparing config routes with the registry', () => {
  const registry = registryWith()

  it('passes when no config carries a route', () => {
    expect(checkRoutes(registry, [toml('wrangler.toml', 'name = "myargus"')], [])).toEqual([])
  })

  it('fails a route the registry already owns: the registry alone binds hostnames', () => {
    const findings = checkRoutes(registry, [toml('workers/reader-api/wrangler.toml', API_WORKER)], [])
    expect(codesOf(findings)).toEqual(['route-in-config'])
    expect(findings[0]).toMatchObject({ file: 'workers/reader-api/wrangler.toml', subject: 'api.example.invalid/reader/*' })
  })

  it('lets a legacy route stand while its migration is open, and only that route', () => {
    const legacy: LegacyRoute[] = [{ config: 'workers/reader-api/wrangler.toml', pattern: 'api.example.invalid/reader/*' }]
    expect(checkRoutes(registry, [toml('workers/reader-api/wrangler.toml', API_WORKER)], legacy)).toEqual([])
    const other = toml('workers/other/wrangler.toml', API_WORKER)
    expect(codesOf(checkRoutes(registry, [other], legacy))).toEqual(['route-in-config', 'legacy-route-stale'])
  })

  it('fails a legacy entry whose route has gone from the config, so the list only shrinks', () => {
    const legacy: LegacyRoute[] = [{ config: 'workers/reader-api/wrangler.toml', pattern: 'api.example.invalid/reader/*' }]
    const findings = checkRoutes(registry, [toml('workers/reader-api/wrangler.toml', 'name = "reader-api"')], legacy)
    expect(codesOf(findings)).toEqual(['legacy-route-stale'])
  })

  it('a legacy entry does not excuse a route the registry does not know', () => {
    const text = ['name = "x"', 'route = "api.example.invalid/vault/*"'].join('\n')
    const legacy: LegacyRoute[] = [{ config: 'x/wrangler.toml', pattern: 'api.example.invalid/vault/*' }]
    expect(codesOf(checkRoutes(registry, [toml('x/wrangler.toml', text)], legacy))).toEqual(['route-unregistered'])
  })

  it('fails a route on a hostname the registry does not list', () => {
    const text = ['name = "x"', 'route = "newthing.example.invalid/*"'].join('\n')
    expect(codesOf(checkRoutes(registry, [toml('x/wrangler.toml', text)], []))).toEqual(['route-unregistered'])
  })

  it('fails an api route whose path is not an api app of the registry', () => {
    const text = ['name = "x"', 'route = "api.example.invalid/ghost/*"'].join('\n')
    expect(codesOf(checkRoutes(registry, [toml('x/wrangler.toml', text)], []))).toEqual(['route-unregistered'])
  })

  it('fails an api route deeper than the registry route key', () => {
    const text = ['name = "reader-api"', 'route = "api.example.invalid/reader/webhook/*"'].join('\n')
    expect(codesOf(checkRoutes(registry, [toml('x/wrangler.toml', text)], []))).toEqual(['route-unregistered'])
  })

  it('fails a wildcard host, which no registry entry can own', () => {
    const text = ['name = "x"', 'route = "*.example.invalid/*"'].join('\n')
    expect(codesOf(checkRoutes(registry, [toml('x/wrangler.toml', text)], []))).toEqual(['route-unregistered'])
  })

  it('fails a route outside the zone', () => {
    const text = ['name = "x"', 'route = "example.com/*"'].join('\n')
    expect(codesOf(checkRoutes(registry, [toml('x/wrangler.toml', text)], []))).toEqual(['route-outside-zone'])
  })

  it('fails a route a Worker config binds to a host the registry serves from Pages', () => {
    const text = ['name = "x"', '[[routes]]', 'pattern = "reader.example.invalid"', 'custom_domain = true'].join('\n')
    expect(codesOf(checkRoutes(registry, [toml('x/wrangler.toml', text)], []))).toEqual(['route-in-config', 'route-platform-mismatch'])
  })

  it('fails a route that names a worker other than the one the registry maps to the path', () => {
    const text = ['name = "someone-else"', 'route = "api.example.invalid/reader/*"'].join('\n')
    expect(codesOf(checkRoutes(registry, [toml('x/wrangler.toml', text)], []))).toEqual(['route-in-config', 'route-worker-mismatch'])
  })

  it('fails a route to an entry the registry has retired', () => {
    const retired = registryWith({
      hosts: [...BASE_HOSTS, '{ host: old.example.invalid, platform: worker, target: old, audience: owner, status: retired }'],
    })
    const text = ['name = "old"', '[[routes]]', 'pattern = "old.example.invalid"', 'custom_domain = true'].join('\n')
    expect(codesOf(checkRoutes(retired, [toml('x/wrangler.toml', text)], []))).toContain('route-retired')
  })

  it('reports a config that cannot be read', () => {
    expect(codesOf(checkRoutes(registry, [toml('x/wrangler.toml', 'name = ')], []))).toEqual(['config-unreadable'])
  })

  it('reports an invalid registry rather than comparing against it', () => {
    const broken = registryWith({ apiApps: [...BASE_API_APPS, '{ app: reader, path: /reader, status: live }'] })
    const findings = checkRoutes(broken, [toml('workers/reader-api/wrangler.toml', API_WORKER)], [])
    expect(findings.length).toBeGreaterThan(0)
    expect(new Set(codesOf(findings))).toEqual(new Set(['registry-invalid']))
  })
})

describe('the legacy route list', () => {
  it('reads <config> <pattern> lines and skips comments and blanks', () => {
    const text = ['# jobs-api', '', 'workers/jobs-api/wrangler.toml api.example.invalid/jobs/*  # until issue', ''].join('\n')
    expect(parseLegacyRoutes(text)).toEqual({
      routes: [{ config: 'workers/jobs-api/wrangler.toml', pattern: 'api.example.invalid/jobs/*' }],
      errors: [],
    })
  })

  it('reports a malformed line and a duplicate', () => {
    const read = parseLegacyRoutes(['one-word', 'a/wrangler.toml x.y/*', 'a/wrangler.toml x.y/*'].join('\n'))
    expect(read.errors.map((error) => error.code)).toEqual(['legacy-route-bad-line', 'legacy-route-bad-line'])
  })
})

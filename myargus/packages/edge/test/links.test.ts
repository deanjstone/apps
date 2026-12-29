import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadRegistry } from '../src/index'
import { generateLinks, serialiseLinks, type LinkEntry, type LinksFile } from '../src/links'
import { BASE_API_APPS, BASE_HOSTS, registryWith } from './helpers'

const generated = (overrides: Parameters<typeof registryWith>[0] = {}): LinksFile => {
  const result = generateLinks(registryWith(overrides))
  expect(result.errors).toEqual([])
  if (result.links === undefined) throw new Error('no links generated')
  return result.links
}

const entry = (links: LinksFile, id: string): LinkEntry => {
  const found = links.entries.find((candidate) => candidate.id === id)
  if (found === undefined) throw new Error(`no entry ${id}`)
  return found
}

describe('generating the links file from the registry', () => {
  it('names the zone and the cookie domain, and carries no tailnet host', () => {
    const links = generated()
    expect(links).toMatchObject({ domain: 'example.invalid', cookieDomain: '.example.invalid', revision: 1 })
    expect(links).not.toHaveProperty('tailnetHost')
    expect(links.entries.some((candidate) => candidate.bucket === 'tailnet')).toBe(false)
  })

  it('makes the apex an internal entry and every other UI host an external one', () => {
    const links = generated()
    expect(entry(links, 'example')).toMatchObject({ bucket: 'internal', host: 'example.invalid', path: '/', hosting: 'pages', status: 'live', access: true, switcher: true })
    expect(entry(links, 'reader')).toMatchObject({ bucket: 'external', host: 'reader.example.invalid', path: '/', hosting: 'pages' })
  })

  it('leaves the api host itself out and turns each api app into an api entry on it', () => {
    const links = generated()
    expect(links.entries.some((candidate) => candidate.host === 'api.example.invalid' && candidate.bucket !== 'api')).toBe(false)
    expect(entry(links, 'reader-api')).toMatchObject({ bucket: 'api', host: 'api.example.invalid', path: '/reader', hosting: 'worker', status: 'live', switcher: false, routes: [], probe: null })
  })

  it('carries modules as the routes of their host', () => {
    const links = generated({
      modules: ['{ host: example.invalid, id: briefings, path: /briefings, label: Briefings }', '{ host: example.invalid, id: jobs, path: /jobs, label: Jobs }'],
    })
    expect(entry(links, 'example').routes).toEqual(['/briefings', '/jobs'])
    expect(entry(links, 'reader').routes).toEqual([])
  })

  it('maps a tunnel host to tunnel hosting', () => {
    const links = generated({
      hosts: [...BASE_HOSTS, '{ host: ops.example.invalid, platform: tunnel, audience: owner, status: live }'],
    })
    expect(entry(links, 'ops')).toMatchObject({ hosting: 'tunnel', status: 'live' })
  })

  it('maps a redirect host to a redirect entry naming its canonical entry', () => {
    const links = generated({
      hosts: [...BASE_HOSTS, '{ host: board.example.invalid, platform: pages, target: board, audience: owner, status: redirect, canonical: reader.example.invalid }'],
    })
    expect(entry(links, 'board')).toMatchObject({ status: 'redirect', redirect: 'reader', switcher: false })
  })

  it('maps an alias host to a live entry that says what it is an alias of', () => {
    const links = generated({
      hosts: [...BASE_HOSTS, '{ host: old.example.invalid, platform: worker, target: old, audience: owner, status: alias, canonical: reader.example.invalid }'],
    })
    expect(entry(links, 'old')).toMatchObject({ status: 'live', switcher: false })
    expect(entry(links, 'old').note).toContain('reader.example.invalid')
  })

  it('keeps planned and retired entries, with no probe and out of the switcher', () => {
    const links = generated({
      hosts: [
        ...BASE_HOSTS,
        '{ host: ops.example.invalid, audience: owner, status: planned }',
        '{ host: gone.example.invalid, platform: worker, target: gone, audience: owner, status: retired }',
      ],
    })
    expect(entry(links, 'ops')).toMatchObject({ status: 'planned', hosting: 'worker', probe: null, switcher: false })
    expect(entry(links, 'ops').note).toMatch(/not decided/i)
    expect(entry(links, 'gone')).toMatchObject({ status: 'retired', routes: [], switcher: false })
  })

  it('marks public and app-auth hosts as outside Access', () => {
    const links = generated({
      hosts: [...BASE_HOSTS, '{ host: budget.example.invalid, platform: pages, target: budget, audience: app, status: live }'],
      exposed: ['{ host: budget.example.invalid, audience: app, signup: invite, reason: app accounts }'],
    })
    expect(entry(links, 'budget')).toMatchObject({ access: false })
  })

  it('returns the registry errors and no links for an invalid registry', () => {
    const result = generateLinks(registryWith({ apiApps: [...BASE_API_APPS, '{ app: reader, path: /reader, status: live }'] }))
    expect(result.links).toBeUndefined()
    expect(result.errors.length).toBeGreaterThan(0)
  })

  it('serialises to the same text every time, ending in one newline', () => {
    const text = serialiseLinks(generated())
    expect(serialiseLinks(generated())).toBe(text)
    expect(text.endsWith('}\n')).toBe(true)
  })
})

// The rules the frontend registry enforces that bind a generated entry (frontend scripts/links/registry.mjs,
// ADR-0004). Kept here as a small copy, so a registry change that would break the links file fails in this repo.
const frontendRules = (links: LinksFile): string[] => {
  const problems: string[] = []
  const ids = new Set<string>()
  const places = new Set<string>()
  for (const item of links.entries) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(item.id)) problems.push(`${item.id}: id is not kebab-case`)
    if (ids.has(item.id)) problems.push(`${item.id}: duplicate id`)
    ids.add(item.id)
    if (!['internal', 'external', 'api', 'mcp', 'tailnet'].includes(item.bucket)) problems.push(`${item.id}: bucket`)
    if (!['live', 'planned', 'redirect', 'retired'].includes(item.status)) problems.push(`${item.id}: status ${item.status}`)
    if (!['pages', 'worker', 'tunnel', 'tailnet'].includes(item.hosting)) problems.push(`${item.id}: hosting`)
    if (item.name === '') problems.push(`${item.id}: name`)
    if (item.bucket === 'internal' && item.host !== links.domain) problems.push(`${item.id}: internal apps live on the apex`)
    if (item.bucket === 'external' && (item.host === links.domain || item.path !== '/')) problems.push(`${item.id}: external apps live on <app>.${links.domain}`)
    if (item.bucket === 'api' && item.status !== 'retired' && (item.host !== `api.${links.domain}` || !/^\/[a-z0-9]+(-[a-z0-9]+)*$/.test(item.path ?? ''))) {
      problems.push(`${item.id}: api path`)
    }
    if ((item.status === 'planned' || item.status === 'retired') && item.probe !== null) problems.push(`${item.id}: planned or retired entries have no probe`)
    if (item.status === 'retired' && item.routes.length > 0) problems.push(`${item.id}: retired entries have no routes`)
    if (item.switcher && item.status !== 'live') problems.push(`${item.id}: only live entries are in the switcher`)
    if (item.status === 'redirect') {
      const target = links.entries.find((candidate) => candidate.id === item.redirect)
      if (target === undefined || target.status === 'retired' || target.status === 'redirect') problems.push(`${item.id}: redirect target`)
    }
    if (item.bucket !== 'tailnet') {
      const where = `${item.host}${item.path}`
      if (places.has(where)) problems.push(`${item.id}: shares ${where}`)
      places.add(where)
    }
  }
  return problems
}

describe('the links file committed beside the engine', () => {
  const root = (path: string): string => fileURLToPath(new URL(`../../../${path}`, import.meta.url))
  const result = generateLinks(loadRegistry(root('edge')))

  it('is generated from the committed registry, byte for byte', () => {
    expect(result.errors).toEqual([])
    if (result.links === undefined) throw new Error('no links generated')
    const committed = readFileSync(root('packages/edge/generated/links.json'), 'utf8')
    expect(committed, 'run `pnpm --filter @myargus/edge links` and commit the result').toBe(serialiseLinks(result.links))
  })

  it('satisfies the frontend links rules', () => {
    if (result.links === undefined) throw new Error('no links generated')
    expect(frontendRules(result.links)).toEqual([])
  })
})

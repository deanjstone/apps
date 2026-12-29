// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'

// Resolves deep links against the shell's _redirects the way Cloudflare Pages does
// (). Pages drops some rules without failing the deploy — `/reader/*
// /reader/index.html 200` never applied, so reader deep links served the shell —
// so this re-implements the validation in wrangler's parseRedirects
// (workers-shared/utils/configuration/parseRedirects.ts) and the serving order
// from https://developers.cloudflare.com/pages/configuration/redirects/: the
// first matching rule wins, rules apply before static assets, and with no
// top-level 404.html every unmatched path falls back to `/` (SPA mode).

const redirectsSource = readFileSync(path.join(__dirname, 'public/_redirects'), 'utf8')

interface Rule {
  from: string
  to: string
  status: number
}

const PERMITTED_STATUS_CODES = new Set([200, 301, 302, 303, 307, 308])

function parseRedirects(input: string): { rules: Rule[]; invalid: string[] } {
  const rules: Rule[] = []
  const invalid: string[] = []
  const seenPaths = new Set<string>()
  input.split('\n').forEach((rawLine, index) => {
    const line = rawLine.trim()
    if (line.length === 0 || line.startsWith('#')) return
    const reject = (message: string) => invalid.push(`line ${index + 1} "${line}": ${message}`)
    const tokens = line.replace(/\s+#.*$/, '').split(/\s+/)
    if (tokens.length < 2 || tokens.length > 3) return reject('expected 2 or 3 tokens')
    const [from, to, statusToken = '302'] = tokens
    const status = Number(statusToken)
    if (!PERMITTED_STATUS_CODES.has(status)) return reject(`invalid status ${statusToken}`)
    const relative = to.startsWith('/')
    const wildcardToIndex = from.endsWith('/*') && /\/index(.html)?$/.test(to)
    const rootToIndex = from.endsWith('/') && /\/index(.html)?$/.test(to)
    if (relative && (wildcardToIndex || rootToIndex)) return reject('infinite loop, ignored by Pages')
    if (seenPaths.has(from)) return reject('duplicate rule, ignored by Pages')
    seenPaths.add(from)
    if (status === 200 && !relative) return reject('proxy rules must point to relative paths')
    rules.push({ from, to, status })
  })
  return { rules, invalid }
}

function matches(rule: Rule, pathname: string): boolean {
  const pattern = rule.from
    .split(/(\*|:[A-Za-z]\w*)/)
    .map(part => (part === '*' ? '.*' : part.startsWith(':') ? '[^/]+' : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')))
    .join('')
  return new RegExp(`^${pattern}$`).test(pathname)
}

const { rules, invalid } = parseRedirects(redirectsSource)

// The document Pages serves for a path that is not a static asset.
function documentFor(pathname: string): string {
  const rule = rules.find(candidate => matches(candidate, pathname))
  if (rule) return rule.status === 200 ? rule.to : `redirect ${rule.status} → ${rule.to}`
  return '/'
}

function routePaths(app: string): string[] {
  const source = readFileSync(path.join(__dirname, `../${app}/src/App.tsx`), 'utf8')
  return [...source.matchAll(/<Route\s+path="([^"]+)"/g)].map(match => match[1])
}

function sampleUrl(app: string, routePath: string): string {
  return `/${app}${routePath.replace(/:[^/]+/g, 'x').replace(/\*/g, 'x')}`
}

const apps = [
  { app: 'reader', assets: ['/reader/assets/index-abc123.js', '/reader/sw.js', '/reader/registerSW.js', '/reader/manifest.webmanifest', '/reader/icon-192.png', '/reader/index.html'] },
]

describe('shell _redirects under Cloudflare Pages rules', () => {
  it('has no rule Pages would silently drop', () => {
    expect(invalid).toEqual([])
  })

  it('lists static rules before any splat or placeholder rule', () => {
    const isDynamic = (rule: Rule) => /\*|\/:[A-Za-z]/.test(rule.from)
    const firstDynamic = rules.findIndex(isDynamic)
    expect(rules.slice(firstDynamic === -1 ? rules.length : firstDynamic).filter(rule => !isDynamic(rule))).toEqual([])
  })

  // jobs is a module of the shell bundle: /jobs, /jobs/ and a role deep link are the
  // shell's own routes, so no rule may rewrite or redirect them, and no file of a standalone jobs
  // app is deployed any more.
  it.each(['/jobs', '/jobs/', '/jobs?role=abc'])('serves the shell for the jobs module path %s', (url) => {
    expect(documentFor(url.split('?')[0]!)).toBe('/')
  })

  // knowledge is a module of the shell bundle. Every route of the module is a path
  // the shell's SPA serves, so no rule may rewrite one to a directory of its own or shadow the
  // worker file that retires the old standalone scope.
  describe('knowledge module', () => {
    const moduleSource = readFileSync(path.join(__dirname, 'src/modules/knowledge/index.tsx'), 'utf8')
    const moduleRoutes = [...moduleSource.matchAll(/<Route\s+path="([^"]+)"/g)].map(match => match[1]).filter(routePath => routePath !== '*')

    it('finds the module routes', () => {
      expect(moduleRoutes).toEqual(expect.arrayContaining(['chat/:id', 'entity/:id', 'entities', 'live-notes', 'live-notes/:id', 'settings']))
      expect(moduleRoutes).not.toContain('graph')
      expect(moduleRoutes).not.toContain('timeline')
    })

    it.each(['/knowledge', '/knowledge/', '/knowledge/signin', '/knowledge/graph', '/knowledge/chat/abc', '/knowledge/live-notes/n1'])('serves the shell for %s', pathname => {
      expect(documentFor(pathname)).toBe('/')
    })

    it.each(moduleRoutes)('serves the shell for the module route %s', routePath => {
      expect(documentFor(`/knowledge/${routePath.replace(/:[^/]+/g, 'x')}`)).toBe('/')
    })

    it('never shadows the kill switch worker, and ships no file of the standalone app', () => {
      expect(rules.filter(rule => matches(rule, '/knowledge/sw.js')).map(rule => rule.from)).toEqual([])
      expect(rules.filter(rule => rule.from.startsWith('/knowledge') || rule.to.startsWith('/knowledge')).map(rule => rule.from)).toEqual([])
    })
  })

  // Briefings is a module of the shell's own SPA: the address has no directory in the
  // deploy, so every form of the old standalone URL falls through to the shell's index, where the
  // module's route renders it. A rule here would only risk dropping the ?date= query.
  describe('briefings (a module of the shell)', () => {
    it.each(['/briefings', '/briefings/', '/briefings/anything/else'])('serves the shell for %s', pathname => {
      expect(documentFor(pathname)).toBe('/')
    })

    it('has no rule of its own', () => {
      expect(rules.filter(rule => rule.from.includes('briefings'))).toEqual([])
    })
  })

  describe.each(apps)('$app', ({ app, assets }) => {
    const deepRoutes = routePaths(app).filter(routePath => routePath !== '/' && routePath !== '*')

    it('finds the app routes', () => {
      expect(deepRoutes.length).toBeGreaterThan(0)
    })

    it.each(deepRoutes)(`serves the ${app} index for deep link %s`, routePath => {
      expect(documentFor(sampleUrl(app, routePath))).toBe(`/${app}/`)
    })

    it.each(assets)('never shadows the static asset %s', assetPath => {
      expect(rules.filter(rule => matches(rule, assetPath)).map(rule => rule.from)).toEqual([])
    })
  })
})

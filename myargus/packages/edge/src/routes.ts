import { parse as parseToml } from 'smol-toml'
import { readRegistry } from './registry'
import type { HostEntry, Registry, RegistryInput } from './types'

// The shared CI check on app routes (ADR-012, decision 6, spec issue slice 4): the registry in
// edge/ is the only owner of hostname bindings, so an app's wrangler config carries no `route`,
// `routes` or `custom_domain`. This reads those fields out of the configs and compares them with the
// registry. It makes no Cloudflare call; live drift is the real gate, this stops the config being the
// place a route is claimed.

export interface ConfigFile {
  // Repo-relative, with forward slashes: it is what the legacy list names and what a finding reports.
  path: string
  text: string
}

export interface ConfigRoute {
  kind: 'route' | 'custom_domain'
  pattern: string
  // The `env.<name>` table the route sits in; absent for the top level.
  env?: string
}

export interface ConfigRead {
  name?: string
  routes: ConfigRoute[]
  error?: string
}

// A route that predates the registry and is still in a config: its app's migration removes it, and
// until then it may stay. Nothing else is excused.
export interface LegacyRoute {
  config: string
  pattern: string
}

export type RouteCode =
  | 'registry-invalid'
  | 'config-unreadable'
  | 'route-in-config'
  | 'route-unregistered'
  | 'route-outside-zone'
  | 'route-retired'
  | 'route-platform-mismatch'
  | 'route-worker-mismatch'
  | 'legacy-route-stale'
  | 'legacy-route-bad-line'

export interface RouteFinding {
  code: RouteCode
  file: string
  subject: string
  message: string
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

// JSON with comments and trailing commas (what wrangler accepts as .jsonc), reduced to JSON. A string
// is copied whole, so a `//` or `/*` inside one survives.
const stripJsonc = (text: string): string => {
  let out = ''
  let index = 0
  while (index < text.length) {
    const char = text.charAt(index)
    const next = text.charAt(index + 1)
    if (char === '"') {
      let end = index + 1
      while (end < text.length && text.charAt(end) !== '"') end += text.charAt(end) === '\\' ? 2 : 1
      out += text.slice(index, end + 1)
      index = end + 1
    } else if (char === '/' && next === '/') {
      while (index < text.length && text.charAt(index) !== '\n') index += 1
    } else if (char === '/' && next === '*') {
      const end = text.indexOf('*/', index + 2)
      index = end === -1 ? text.length : end + 2
    } else {
      out += char
      index += 1
    }
  }
  return out.replace(/,(\s*[\]}])/g, '$1')
}

const parseConfig = (path: string, text: string): unknown => (path.endsWith('.toml') ? parseToml(text) : JSON.parse(stripJsonc(text)))

// `route` and each item of `routes` is a pattern string, or a table with a `pattern` and, for a custom
// domain, `custom_domain = true`.
const routeOf = (value: unknown, env: string | undefined): ConfigRoute | string => {
  const withEnv = (route: ConfigRoute): ConfigRoute => (env === undefined ? route : { ...route, env })
  if (typeof value === 'string') return withEnv({ kind: 'route', pattern: value })
  if (isRecord(value) && typeof value.pattern === 'string') {
    return withEnv({ kind: value.custom_domain === true ? 'custom_domain' : 'route', pattern: value.pattern })
  }
  return `a route is neither a pattern string nor a table with a pattern: ${JSON.stringify(value)}`
}

const collect = (table: Record<string, unknown>, env: string | undefined, routes: ConfigRoute[]): string | undefined => {
  const values: unknown[] = []
  if (table.route !== undefined) values.push(table.route)
  if (table.routes !== undefined) {
    if (!Array.isArray(table.routes)) return 'routes is not a list'
    values.push(...table.routes)
  }
  for (const value of values) {
    const route = routeOf(value, env)
    if (typeof route === 'string') return route
    routes.push(route)
  }
  if (env === undefined && isRecord(table.env)) {
    for (const [name, nested] of Object.entries(table.env)) {
      if (!isRecord(nested)) continue
      const problem = collect(nested, name, routes)
      if (problem !== undefined) return problem
    }
  }
  return undefined
}

export const readConfigRoutes = (path: string, text: string): ConfigRead => {
  let document: unknown
  try {
    document = parseConfig(path, text)
  } catch (error) {
    return { routes: [], error: `could not parse: ${error instanceof Error ? error.message : 'unknown error'}` }
  }
  if (!isRecord(document)) return { routes: [], error: 'the config is not a table' }
  const routes: ConfigRoute[] = []
  const problem = collect(document, undefined, routes)
  const name = typeof document.name === 'string' ? document.name : undefined
  const read: ConfigRead = { routes }
  if (name !== undefined) read.name = name
  if (problem !== undefined) read.error = problem
  return read
}

export interface ConfigApp {
  name?: string
  // A config with `pages_build_output_dir` is a Pages project; any other is a Worker.
  platform: 'pages' | 'worker'
  error?: string
}

// What a config deploys: the name Cloudflare knows it by, and whether that is a Pages project or a Worker.
export const readConfigApp = (path: string, text: string): ConfigApp => {
  let document: unknown
  try {
    document = parseConfig(path, text)
  } catch (error) {
    return { platform: 'worker', error: `could not parse: ${error instanceof Error ? error.message : 'unknown error'}` }
  }
  if (!isRecord(document)) return { platform: 'worker', error: 'the config is not a table' }
  const app: ConfigApp = { platform: document.pages_build_output_dir === undefined ? 'worker' : 'pages' }
  if (typeof document.name === 'string' && document.name !== '') app.name = document.name
  return app
}

export const parseLegacyRoutes =(text: string): { routes: LegacyRoute[]; errors: RouteFinding[] } => {
  const routes: LegacyRoute[] = []
  const errors: RouteFinding[] = []
  const seen = new Set<string>()
  text.split('\n').forEach((raw, index) => {
    const line = raw.replace(/#.*$/, '').trim()
    if (line === '') return
    const fields = line.split(/\s+/)
    const subject = `line ${index + 1}`
    const bad = (message: string): void => {
      errors.push({ code: 'legacy-route-bad-line', file: 'legacy-routes', subject, message })
    }
    const [config, pattern] = fields
    if (fields.length !== 2 || config === undefined || pattern === undefined) {
      bad(`${subject} is not "<config path> <route pattern>"`)
    } else if (seen.has(`${config} ${pattern}`)) {
      bad(`${subject} repeats ${config} ${pattern}`)
    } else {
      seen.add(`${config} ${pattern}`)
      routes.push({ config, pattern })
    }
  })
  return { routes, errors }
}

const hostOf = (pattern: string): string => pattern.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split('/')[0] ?? ''
interface Owner {
  entry: string
  host?: HostEntry
  worker?: string
  retired: boolean
}

// Who in the registry owns a route pattern, or undefined when nothing does.
const ownerOf = (registry: Registry, pattern: string): Owner | undefined => {
  const host = hostOf(pattern)
  if (host === registry.apiHost) {
    const app = registry.apiApps.find((candidate) => `${registry.apiHost}${candidate.path}/*` === pattern.replace(/^[a-z][a-z0-9+.-]*:\/\//i, ''))
    return app === undefined ? undefined : { entry: `${registry.apiHost}${app.path}`, worker: app.worker, retired: app.status === 'retired' }
  }
  const entry = registry.hosts.find((candidate) => candidate.host === host)
  return entry === undefined ? undefined : { entry: entry.host, host: entry, worker: entry.target, retired: entry.status === 'retired' }
}

const inZone = (registry: Registry, host: string): boolean => host === registry.zone || host.endsWith(`.${registry.zone}`)

export const checkRoutes = (input: RegistryInput, configs: ConfigFile[], legacy: LegacyRoute[]): RouteFinding[] => {
  const read = readRegistry(input)
  if (read.registry === undefined || read.errors.length > 0) {
    return read.errors.map((error) => ({
      code: 'registry-invalid',
      file: `edge/${error.file}.yaml`,
      subject: error.subject,
      message: `${error.code}: ${error.message}`,
    }))
  }
  const registry = read.registry
  const findings: RouteFinding[] = []
  const used = new Set<string>()

  const ordered = [...configs].sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0))
  for (const config of ordered) {
    const parsed = readConfigRoutes(config.path, config.text)
    if (parsed.error !== undefined) {
      findings.push({ code: 'config-unreadable', file: config.path, subject: config.path, message: `${config.path}: ${parsed.error}` })
      continue
    }
    for (const route of parsed.routes) {
      const subject = route.pattern
      const report = (code: RouteCode, message: string): void => {
        findings.push({ code, file: config.path, subject, message })
      }
      const legacyKey = legacy.find((item) => item.config === config.path && item.pattern === route.pattern)
      if (legacyKey !== undefined) used.add(`${legacyKey.config} ${legacyKey.pattern}`)
      const host = hostOf(route.pattern)
      if (!inZone(registry, host)) {
        report('route-outside-zone', `${config.path} binds ${subject}, which is outside the zone ${registry.zone}`)
        continue
      }
      const owner = ownerOf(registry, route.pattern)
      if (owner === undefined) {
        const where = host === registry.apiHost ? `no api app of the registry has the route key ${registry.apiHost}/<app>/*` : `${host} is not a host entry in edge/apps.yaml`
        report('route-unregistered', `${config.path} binds ${subject}, but ${where}. Add it to the registry first, then drop it from the config.`)
        continue
      }
      if (legacyKey === undefined) {
        report('route-in-config', `${config.path} binds ${subject}, which the registry owns (${owner.entry}). Remove the ${route.kind === 'custom_domain' ? 'custom_domain' : 'route'} from the config; edge/apps.yaml is the only place a hostname is bound.`)
      }
      if (owner.retired) {
        report('route-retired', `${config.path} binds ${subject}, but the registry marks ${owner.entry} retired`)
      }
      if (owner.host?.platform === 'pages') {
        report('route-platform-mismatch', `${config.path} binds ${subject} to a Worker, but the registry serves ${owner.entry} from the Pages project ${owner.host.target ?? '(undecided)'}`)
      }
      const configWorker = route.env === undefined ? parsed.name : undefined
      if (owner.worker !== undefined && owner.host?.platform !== 'pages' && configWorker !== undefined && configWorker !== owner.worker) {
        report('route-worker-mismatch', `${config.path} is the Worker ${configWorker}, but the registry maps ${owner.entry} to the Worker ${owner.worker}`)
      }
    }
  }

  for (const item of [...legacy].sort((left, right) => `${left.config} ${left.pattern}`.localeCompare(`${right.config} ${right.pattern}`))) {
    if (used.has(`${item.config} ${item.pattern}`)) continue
    findings.push({
      code: 'legacy-route-stale',
      file: item.config,
      subject: item.pattern,
      message: `legacy-routes lists ${item.pattern} in ${item.config}, but no such route is in the config any more. Delete the line: the list only shrinks.`,
    })
  }

  return findings
}

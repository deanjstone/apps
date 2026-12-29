import type {
  ApiAppEntry,
  Audience,
  Bypass,
  Exposure,
  HostEntry,
  ModuleEntry,
  Platform,
  Registry,
  RegistryInput,
  Status,
  ValidationCode,
  ValidationError,
  Verify,
} from './types'

type File = ValidationError['file']
type Report = (code: ValidationCode, file: File, subject: string, message: string) => void

const STATUSES: readonly string[] = ['live', 'alias', 'redirect', 'retired', 'planned']
const AUDIENCES: readonly string[] = ['owner', 'machine', 'public', 'app']
const PLATFORMS: readonly string[] = ['pages', 'worker', 'routes', 'tunnel']
const VERIFIES: readonly string[] = ['hmac', 'bearer']
const API_STATUSES: readonly string[] = ['live', 'retired', 'planned']

const LABEL = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/
const APP_NAME = /^[a-z][a-z0-9-]*$/
const ZONE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/
const MODULE_PATH = /^\/([a-z0-9-]+(\/[a-z0-9-]+)*)?$/
// The only two bypasses ADR-012 allows: an app's webhook tree and its MCP endpoint.
const BYPASS_PATH = /^\/[a-z][a-z0-9-]*\/(webhook\/\*|mcp)$/

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const isHostIn = (host: string, zone: string): boolean => {
  if (host === zone) return true
  if (!host.endsWith(`.${zone}`)) return false
  return LABEL.test(host.slice(0, -zone.length - 1))
}

export interface RegistryRead {
  registry?: Registry
  errors: ValidationError[]
}

export const readRegistry = (input: RegistryInput): RegistryRead => {
  const errors: ValidationError[] = []
  const report: Report = (code, file, subject, message) => {
    errors.push({ code, file, subject, message })
  }
  const registry = readApps(input.apps, report)
  if (registry === undefined) return { errors }
  readExposed(input.exposed, registry, report)
  readModules(input.modules, registry, report)
  return { registry, errors }
}

// Fields an entry may carry. An unknown key is an error, so a typo (`statuss`) cannot silently
// leave a field unset; a `bypass` key anywhere in apps.yaml is its own named error.
const checkKeys = (entry: Record<string, unknown>, allowed: readonly string[], subject: string, file: File, report: Report): void => {
  for (const key of Object.keys(entry)) {
    if (allowed.includes(key)) continue
    if (key.startsWith('bypass')) {
      report('bypass-outside-exposed', file, subject, `${subject} declares ${key}: bypasses are declared only in exposed.yaml`)
    } else {
      report('invalid-shape', file, subject, `${subject} has an unknown field ${key}`)
    }
  }
}

const readText = (entry: Record<string, unknown>, key: string, subject: string, file: File, report: Report, required: boolean): string | undefined => {
  const value = entry[key]
  if (value === undefined || value === null) {
    if (required) report('invalid-shape', file, subject, `${subject} needs ${key}`)
    return undefined
  }
  if (typeof value !== 'string' || value.trim() === '') {
    report('invalid-shape', file, subject, `${subject}: ${key} must be a non-empty string`)
    return undefined
  }
  return value
}

const readList = (value: unknown, subject: string, file: File, report: Report): unknown[] => {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) {
    report('invalid-shape', file, subject, `${subject} must be a list`)
    return []
  }
  return value
}

const readApps = (raw: unknown, report: Report): Registry | undefined => {
  if (!isRecord(raw)) {
    report('invalid-shape', 'apps', 'apps.yaml', 'apps.yaml must be a mapping with zone, access, hosts and api')
    return undefined
  }
  checkKeys(raw, ['zone', 'access', 'hosts', 'api'], 'apps.yaml', 'apps', report)
  const zone = readText(raw, 'zone', 'apps.yaml', 'apps', report, true)
  if (zone === undefined) return undefined
  if (!ZONE.test(zone)) report('bad-name', 'apps', zone, `${zone} is not a valid zone name`)

  readPresets(raw.access, report)
  const hosts = readHosts(readList(raw.hosts, 'hosts', 'apps', report), zone, report)
  const api = readApi(raw.api, zone, hosts, report)
  if (api === undefined) return undefined
  checkHosts(hosts, report)
  return { zone, hosts, apiHost: api.host, apiApps: api.apps, exposures: [], bypasses: [], modules: [] }
}

const readPresets = (raw: unknown, report: Report): void => {
  if (!isRecord(raw)) {
    report('invalid-shape', 'apps', 'access', 'access must be a mapping of presets')
    return
  }
  for (const name of ['owner', 'service']) {
    const preset = raw[name]
    if (preset === undefined) {
      report('missing-preset', 'apps', name, `access has no ${name} preset`)
    } else if (!isRecord(preset) || !Array.isArray(preset.identities) || !preset.identities.every((identity) => typeof identity === 'string')) {
      report('invalid-shape', 'apps', `access.${name}`, `access.${name} must be { identities: [names] }`)
    }
  }
}

const readHosts = (rawHosts: unknown[], zone: string, report: Report): HostEntry[] => {
  const hosts: HostEntry[] = []
  for (const [index, raw] of rawHosts.entries()) {
    const where = `hosts[${index}]`
    if (!isRecord(raw)) {
      report('invalid-shape', 'apps', where, `${where} must be a mapping`)
      continue
    }
    checkKeys(raw, ['host', 'platform', 'target', 'audience', 'status', 'canonical', 'callers'], where, 'apps', report)
    const host = readText(raw, 'host', where, 'apps', report, true)
    const audience = readText(raw, 'audience', where, 'apps', report, true)
    const status = readText(raw, 'status', where, 'apps', report, true)
    const platform = readText(raw, 'platform', where, 'apps', report, false)
    const target = readText(raw, 'target', where, 'apps', report, false)
    const canonical = readText(raw, 'canonical', where, 'apps', report, false)
    const callers = readList(raw.callers, `${where}.callers`, 'apps', report).filter((caller): caller is string => typeof caller === 'string')
    if (host === undefined || audience === undefined || status === undefined) continue

    let valid = true
    if (!isHostIn(host, zone)) {
      report('bad-name', 'apps', host, `${host} is not <label>.${zone} or ${zone} itself`)
      valid = false
    }
    if (!STATUSES.includes(status)) {
      report('bad-status', 'apps', host, `${host}: status ${status} is not live, alias, redirect, retired or planned`)
      valid = false
    }
    if (audience === 'guests') {
      report('audience-reserved', 'apps', host, `${host}: the guests audience is reserved and cannot be declared yet`)
      valid = false
    } else if (!AUDIENCES.includes(audience)) {
      report('bad-audience', 'apps', host, `${host}: audience ${audience} is not owner, machine, public or app`)
      valid = false
    }
    if (platform !== undefined && !PLATFORMS.includes(platform)) {
      report('bad-platform', 'apps', host, `${host}: platform ${platform} is not pages, worker or routes`)
      valid = false
    }
    if (target !== undefined && !LABEL.test(target)) {
      report('bad-name', 'apps', host, `${host}: target ${target} is not a Pages project or Worker name`)
      valid = false
    }
    if (!valid) continue
    hosts.push({
      host,
      platform: platform as Platform | undefined,
      target,
      audience: audience as Audience,
      status: status as Status,
      canonical,
      callers,
    })
  }
  return hosts
}

const checkHosts = (hosts: HostEntry[], report: Report): void => {
  const seen = new Set<string>()
  const duplicated = new Set<string>()
  for (const entry of hosts) {
    if (seen.has(entry.host)) duplicated.add(entry.host)
    seen.add(entry.host)
  }
  for (const host of duplicated) report('duplicate-host', 'apps', host, `${host} is listed more than once`)

  const byName = new Map(hosts.map((entry) => [entry.host, entry]))
  for (const entry of hosts) {
    const { host, status } = entry
    if (status !== 'planned' && (entry.platform === undefined || (entry.platform !== 'routes' && entry.platform !== 'tunnel' && entry.target === undefined))) {
      report('missing-target', 'apps', host, `${host} is ${status}, so it needs a platform and, unless it is routes or tunnel, a target`)
    }
    if (status === 'alias' || status === 'redirect') {
      const canonical = entry.canonical === undefined ? undefined : byName.get(entry.canonical)
      if (canonical === undefined || canonical.status !== 'live') {
        report('bad-canonical', 'apps', host, `${host} is ${status}: its canonical must be a live host (${entry.canonical ?? 'none given'})`)
      }
    } else if (entry.canonical !== undefined) {
      report('canonical-not-allowed', 'apps', host, `${host} is ${status}: only an alias or a redirect has a canonical`)
    }
    if (status === 'retired' && entry.callers.length > 0) {
      report('retire-has-callers', 'apps', host, `${host} is retired but still lists ${entry.callers.length} caller(s)`)
    }
  }
}

const readApi = (
  raw: unknown,
  zone: string,
  hosts: HostEntry[],
  report: Report,
): { host: string; apps: ApiAppEntry[] } | undefined => {
  if (!isRecord(raw)) {
    report('invalid-shape', 'apps', 'api', 'api must be a mapping with host and apps')
    return undefined
  }
  checkKeys(raw, ['host', 'apps'], 'api', 'apps', report)
  const host = readText(raw, 'host', 'api', 'apps', report, true)
  if (host === undefined) return undefined
  if (!isHostIn(host, zone) || host === zone) report('bad-name', 'apps', host, `${host} is not a host under ${zone}`)

  const apps: ApiAppEntry[] = []
  for (const [index, entry] of readList(raw.apps, 'api.apps', 'apps', report).entries()) {
    const where = `api.apps[${index}]`
    if (!isRecord(entry)) {
      report('invalid-shape', 'apps', where, `${where} must be a mapping`)
      continue
    }
    checkKeys(entry, ['app', 'path', 'worker', 'status'], where, 'apps', report)
    const app = readText(entry, 'app', where, 'apps', report, true)
    const path = readText(entry, 'path', where, 'apps', report, true)
    const status = readText(entry, 'status', where, 'apps', report, true)
    const worker = readText(entry, 'worker', where, 'apps', report, false)
    if (app === undefined || path === undefined || status === undefined) continue

    let valid = true
    if (!APP_NAME.test(app)) {
      report('bad-name', 'apps', `${host}${path}`, `${app} is not an app name`)
      valid = false
    }
    if (path !== `/${app}`) {
      report('bad-name', 'apps', `${host}${path}`, `${app}: its path must be /${app}`)
      valid = false
    }
    if (worker !== undefined && !LABEL.test(worker)) {
      report('bad-name', 'apps', `${host}${path}`, `${app}: worker ${worker} is not a Worker name`)
      valid = false
    }
    if (!STATUSES.includes(status) || !API_STATUSES.includes(status)) {
      report('bad-status', 'apps', `${host}${path}`, `${app}: an api app is live, retired or planned, not ${status}`)
      valid = false
    }
    if (!valid) continue
    if (status !== 'planned' && worker === undefined) {
      report('missing-target', 'apps', `${host}${path}`, `${app} is ${status}, so it needs a worker`)
    }
    apps.push({ app, path, worker, status: status as Status })
  }

  const seen = new Set<string>()
  const duplicated = new Set<string>()
  for (const entry of apps) {
    if (seen.has(entry.path)) duplicated.add(entry.path)
    seen.add(entry.path)
  }
  for (const path of duplicated) report('duplicate-path-key', 'apps', `${host}${path}`, `${host}${path} is listed more than once`)

  const apiHost = hosts.find((entry) => entry.host === host)
  if (apiHost === undefined) {
    report('api-host-missing', 'apps', host, `api.host ${host} has no entry in hosts`)
  } else if (apiHost.status !== 'live') {
    for (const entry of apps.filter((app) => app.status === 'live')) {
      report('api-host-not-live', 'apps', `${host}${entry.path}`, `${entry.app} is live but ${host} is ${apiHost.status}`)
    }
  }
  return { host, apps }
}

const readExposed = (raw: unknown, registry: Registry, report: Report): void => {
  const doc = raw === undefined || raw === null ? {} : raw
  if (!isRecord(doc)) {
    report('invalid-shape', 'exposed', 'exposed.yaml', 'exposed.yaml must be a mapping with exposed and bypasses')
    return
  }
  checkKeys(doc, ['exposed', 'bypasses'], 'exposed.yaml', 'exposed', report)
  const byName = new Map(registry.hosts.map((entry) => [entry.host, entry]))

  for (const [index, entry] of readList(doc.exposed, 'exposed', 'exposed', report).entries()) {
    const where = `exposed[${index}]`
    if (!isRecord(entry)) {
      report('invalid-shape', 'exposed', where, `${where} must be a mapping`)
      continue
    }
    checkKeys(entry, ['host', 'audience', 'signup', 'reason'], where, 'exposed', report)
    const host = readText(entry, 'host', where, 'exposed', report, true)
    const audience = readText(entry, 'audience', where, 'exposed', report, true)
    if (host === undefined || audience === undefined) continue
    if (audience !== 'public' && audience !== 'app') {
      report('bad-audience', 'exposed', host, `${host}: exposed.yaml holds public and app entries, not ${audience}`)
      continue
    }
    if (typeof entry.reason !== 'string' || entry.reason.trim() === '') {
      report('exposed-missing-reason', 'exposed', host, `${host} is exposed with no written reason`)
    }
    if (audience === 'app' && entry.signup !== 'invite') {
      report('app-missing-signup', 'exposed', host, `${host} is an app entry: it needs signup: invite`)
    }
    const declared = byName.get(host)
    if (declared === undefined) {
      report('exposed-unknown-host', 'exposed', host, `${host} has no entry in apps.yaml`)
    } else if (declared.audience !== audience) {
      report('exposed-audience-mismatch', 'exposed', host, `${host} is ${audience} here and ${declared.audience} in apps.yaml`)
    }
    const exposure: Exposure = { host, audience, signup: entry.signup === 'invite' ? 'invite' : undefined, reason: String(entry.reason ?? '') }
    if (registry.exposures.some((existing) => existing.host === host)) {
      report('duplicate-host', 'exposed', host, `${host} is exposed more than once`)
    } else {
      registry.exposures.push(exposure)
    }
  }

  for (const entry of registry.hosts) {
    if ((entry.audience === 'public' || entry.audience === 'app') && !registry.exposures.some((exposure) => exposure.host === entry.host)) {
      report('undeclared-exposure', 'apps', entry.host, `${entry.host} is ${entry.audience} but exposed.yaml has no entry for it`)
    }
  }

  const seen = new Set<string>()
  for (const [index, entry] of readList(doc.bypasses, 'bypasses', 'exposed', report).entries()) {
    const where = `bypasses[${index}]`
    if (!isRecord(entry)) {
      report('invalid-shape', 'exposed', where, `${where} must be a mapping`)
      continue
    }
    checkKeys(entry, ['host', 'path', 'verify', 'reason'], where, 'exposed', report)
    const host = readText(entry, 'host', where, 'exposed', report, true)
    const path = readText(entry, 'path', where, 'exposed', report, true)
    if (host === undefined || path === undefined) continue
    const subject = `${host}${path}`
    if (host !== registry.apiHost) {
      report('bypass-outside-api', 'exposed', subject, `${subject}: a bypass is legal only under ${registry.apiHost}`)
    }
    if (!BYPASS_PATH.test(path)) {
      report('bypass-bad-path', 'exposed', subject, `${subject}: a bypass is exactly /<app>/webhook/* or /<app>/mcp`)
    }
    if (entry.verify === undefined || entry.verify === null) {
      report('bypass-missing-verify', 'exposed', subject, `${subject} does not say how its code verifies callers (hmac or bearer)`)
    } else if (typeof entry.verify !== 'string' || !VERIFIES.includes(entry.verify)) {
      report('bypass-bad-verify', 'exposed', subject, `${subject}: verify must be hmac or bearer`)
    }
    if (typeof entry.reason !== 'string' || entry.reason.trim() === '') {
      report('exposed-missing-reason', 'exposed', subject, `${subject} is a bypass with no written reason`)
    }
    if (seen.has(subject)) {
      report('duplicate-path-key', 'exposed', subject, `${subject} is a bypass more than once`)
      continue
    }
    seen.add(subject)
    registry.bypasses.push({ host, path, verify: entry.verify as Verify, reason: String(entry.reason ?? '') } satisfies Bypass)
  }
}

const readModules = (raw: unknown, registry: Registry, report: Report): void => {
  const doc = raw === undefined || raw === null ? {} : raw
  if (!isRecord(doc)) {
    report('invalid-shape', 'modules', 'modules.yaml', 'modules.yaml must be a mapping with modules')
    return
  }
  checkKeys(doc, ['modules'], 'modules.yaml', 'modules', report)
  const known = new Set(registry.hosts.map((entry) => entry.host))
  const paths = new Set<string>()
  const ids = new Set<string>()
  for (const [index, entry] of readList(doc.modules, 'modules', 'modules', report).entries()) {
    const where = `modules[${index}]`
    if (!isRecord(entry)) {
      report('invalid-shape', 'modules', where, `${where} must be a mapping`)
      continue
    }
    checkKeys(entry, ['host', 'id', 'path', 'label'], where, 'modules', report)
    const host = readText(entry, 'host', where, 'modules', report, true)
    const id = readText(entry, 'id', where, 'modules', report, true)
    const path = readText(entry, 'path', where, 'modules', report, true)
    const label = readText(entry, 'label', where, 'modules', report, true)
    if (host === undefined || id === undefined || path === undefined || label === undefined) continue
    if (!known.has(host)) report('module-unknown-host', 'modules', `${host}${path}`, `${host} has no entry in apps.yaml`)
    if (!LABEL.test(id)) report('bad-name', 'modules', `${host}#${id}`, `${id} is not a module id`)
    if (!MODULE_PATH.test(path)) report('bad-name', 'modules', `${host}${path}`, `${path} is not a module path`)
    if (paths.has(`${host}${path}`)) report('duplicate-path-key', 'modules', `${host}${path}`, `${host}${path} is a module path more than once`)
    if (ids.has(`${host}#${id}`)) report('duplicate-path-key', 'modules', `${host}#${id}`, `${host} has module ${id} more than once`)
    paths.add(`${host}${path}`)
    ids.add(`${host}#${id}`)
    registry.modules.push({ host, id, path, label } satisfies ModuleEntry)
  }
}

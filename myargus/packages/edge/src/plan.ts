import type { ExternalTarget } from './complete'
import { readRegistry } from './registry'
import { readSnapshot } from './snapshot'
import type {
  AliasReport,
  Attributes,
  DriftItem,
  HostEntry,
  LiveSnapshot,
  Plan,
  Registry,
  RegistryInput,
  ResourceChange,
  ResourceKind,
  Status,
  ValidationError,
} from './types'

// An alias is safe to retire after this many days with no hit and no registered caller (ADR-012, decision 8).
export const QUIET_DAYS = 14
const DAY_MS = 86_400_000

const KIND_ORDER: readonly ResourceKind[] = ['dns', 'pagesDomain', 'workerDomain', 'workerRoute', 'access']

interface Resource {
  kind: ResourceKind
  key: string
  attributes: Attributes
}

interface Wanted extends Resource {
  entry: string
}

// Who the registry says a key belongs to, whether or not it asks for that resource now.
interface Owner {
  entry: string
  status: Status | 'structure'
}

const slot = (kind: ResourceKind, key: string): string => `${kind}\u0000${key}`
const serves = (status: Status): boolean => status === 'live' || status === 'alias' || status === 'redirect'
const byKey = (left: { kind: ResourceKind; key: string }, right: { kind: ResourceKind; key: string }): number =>
  KIND_ORDER.indexOf(left.kind) - KIND_ORDER.indexOf(right.kind) || (left.key < right.key ? -1 : left.key > right.key ? 1 : 0)

const liveResources = (snapshot: LiveSnapshot): Resource[] => [
  ...snapshot.dns.map((row): Resource => ({ kind: 'dns', key: row.name, attributes: { proxied: row.proxied } })),
  ...snapshot.pagesDomains.map((row): Resource => ({ kind: 'pagesDomain', key: row.hostname, attributes: { project: row.project } })),
  ...snapshot.workerDomains.map((row): Resource => ({ kind: 'workerDomain', key: row.hostname, attributes: { worker: row.worker } })),
  ...snapshot.workerRoutes.map((row): Resource => ({ kind: 'workerRoute', key: row.pattern, attributes: { worker: row.worker } })),
  ...snapshot.access.map((row): Resource => ({ kind: 'access', key: row.domain, attributes: { preset: row.preset } })),
]

const routeKey = (registry: Registry, path: string): string => `${registry.apiHost}${path}/*`
const externalKey = (platform: string, target: string): string => `${platform} ${target}`

// What the registry asks Cloudflare to hold. `planned` and `retired` entries ask for nothing.
const wantedResources = (registry: Registry): Wanted[] => {
  const wanted: Wanted[] = []
  const add = (kind: ResourceKind, key: string, entry: string, attributes: Attributes): void => {
    if (!wanted.some((item) => item.kind === kind && item.key === key)) wanted.push({ kind, key, entry, attributes })
  }
  for (const host of registry.hosts.filter((entry) => serves(entry.status))) {
    add('dns', host.host, host.host, { proxied: true })
    if (host.platform === 'pages' && host.target !== undefined) add('pagesDomain', host.host, host.host, { project: host.target })
    if (host.platform === 'worker' && host.target !== undefined) add('workerDomain', host.host, host.host, { worker: host.target })
    if (host.audience === 'machine') {
      add('access', host.host, host.host, { preset: 'service' })
    } else if (host.audience === 'public' || host.audience === 'app') {
      // The wildcard Access app is owner-only, so an exposed host gets its own, more specific, bypass app.
      add('access', host.host, host.host, { preset: 'bypass' })
    } else if (host.host === registry.zone) {
      add('access', registry.zone, host.host, { preset: 'owner' })
    } else {
      add('access', `*.${registry.zone}`, `*.${registry.zone}`, { preset: 'owner' })
    }
  }
  for (const app of registry.apiApps.filter((entry) => entry.status === 'live' && entry.worker !== undefined)) {
    add('workerRoute', routeKey(registry, app.path), `${registry.apiHost}${app.path}`, { worker: app.worker ?? '' })
  }
  const apiHost = registry.hosts.find((entry) => entry.host === registry.apiHost)
  if (apiHost !== undefined && serves(apiHost.status)) {
    for (const bypass of registry.bypasses) add('access', `${bypass.host}${bypass.path}`, `${bypass.host}${bypass.path}`, { preset: 'bypass' })
  }
  return wanted
}

const owners = (registry: Registry): Map<string, Owner> => {
  const map = new Map<string, Owner>()
  for (const host of registry.hosts) {
    for (const kind of ['dns', 'pagesDomain', 'workerDomain', 'access'] as const) map.set(slot(kind, host.host), { entry: host.host, status: host.status })
  }
  for (const app of registry.apiApps) {
    map.set(slot('workerRoute', routeKey(registry, app.path)), { entry: `${registry.apiHost}${app.path}`, status: app.status })
  }
  for (const key of [registry.zone, `*.${registry.zone}`]) {
    if (!map.has(slot('access', key))) map.set(slot('access', key), { entry: key, status: 'structure' })
  }
  for (const bypass of registry.bypasses) {
    map.set(slot('access', `${bypass.host}${bypass.path}`), { entry: `${bypass.host}${bypass.path}`, status: 'structure' })
  }
  return map
}

const quietDays = (snapshot: LiveSnapshot, host: string): { lastHit: string | null; daysQuiet: number | null } => {
  const seen = snapshot.analytics?.hosts[host]
  if (snapshot.analytics === undefined || seen === undefined) return { lastHit: null, daysQuiet: null }
  if (seen.lastHit === null) return { lastHit: null, daysQuiet: snapshot.analytics.windowDays }
  const elapsed = Date.parse(snapshot.capturedAt) - Date.parse(seen.lastHit)
  return { lastHit: seen.lastHit, daysQuiet: Math.max(0, Math.floor(elapsed / DAY_MS)) }
}

const aliasReport = (registry: Registry, snapshot: LiveSnapshot): AliasReport[] =>
  registry.hosts
    .filter((entry): entry is HostEntry & { canonical: string } => entry.status === 'alias' && entry.canonical !== undefined)
    .map((entry) => {
      const { lastHit, daysQuiet } = quietDays(snapshot, entry.host)
      return {
        host: entry.host,
        canonical: entry.canonical,
        lastHit,
        daysQuiet,
        callers: entry.callers,
        callersLeft: entry.callers.length,
        safeToRetire: daysQuiet !== null && daysQuiet >= QUIET_DAYS && entry.callers.length === 0,
      }
    })
    .sort((left, right) => (left.host < right.host ? -1 : 1))

// The checks that need the live snapshot as well as the registry.
const checkAgainstLive = (
  registry: Registry,
  snapshot: LiveSnapshot,
  live: Resource[],
  owned: Map<string, Owner>,
  external: ReadonlySet<string>,
): ValidationError[] => {
  const errors: ValidationError[] = []
  const fail = (code: ValidationError['code'], subject: string, message: string): void => {
    errors.push({ code, file: 'apps', subject, message })
  }
  for (const host of registry.hosts.filter((entry) => serves(entry.status))) {
    if (host.target === undefined) continue
    if (host.platform !== 'pages' && host.platform !== 'worker') continue
    if (external.has(externalKey(host.platform, host.target))) continue
    const deployed = host.platform === 'pages' ? snapshot.deployed.pages : snapshot.deployed.workers
    if (!deployed.includes(host.target)) {
      fail('target-not-deployed', host.host, `${host.host} is ${host.status} but ${host.platform} ${host.target} is not deployed`)
    }
  }
  for (const app of registry.apiApps.filter((entry) => entry.status === 'live' && entry.worker !== undefined)) {
    if (external.has(externalKey('worker', app.worker ?? ''))) continue
    if (!snapshot.deployed.workers.includes(app.worker ?? '')) {
      fail('target-not-deployed', `${registry.apiHost}${app.path}`, `${app.app} is live but Worker ${app.worker} is not deployed`)
    }
  }
  for (const resource of live) {
    const owner = owned.get(slot(resource.kind, resource.key))
    if (owner?.status === 'planned') {
      fail('bad-transition', owner.entry, `${owner.entry} is planned but ${resource.kind} ${resource.key} is already live: planned means nothing is applied`)
    }
  }
  for (const host of registry.hosts.filter((entry) => entry.status === 'retired')) {
    const { daysQuiet } = quietDays(snapshot, host.host)
    if (daysQuiet !== null && daysQuiet < QUIET_DAYS) {
      fail('retire-not-quiet', host.host, `${host.host} is retired but was hit ${daysQuiet} day(s) ago: it needs ${QUIET_DAYS} quiet days`)
    }
  }
  return errors
}

const sortErrors = (errors: ValidationError[]): ValidationError[] =>
  [...errors].sort(
    (left, right) =>
      left.file.localeCompare(right.file) || left.subject.localeCompare(right.subject) || left.code.localeCompare(right.code),
  )

const refused = (errors: ValidationError[]): Plan => ({
  creates: [],
  updates: [],
  deletes: [],
  drift: [],
  aliases: [],
  errors: sortErrors(errors),
})

const differs = (wanted: Attributes, live: Attributes): boolean => Object.entries(wanted).some(([field, value]) => live[field] !== value)

// The one tested seam: what applying this registry would do to this live state.
// With any validation error the result carries the errors and no changes, because no plan from
// an invalid registry or snapshot can be trusted.
export const plan = (registryInput: RegistryInput, liveSnapshot: unknown, external: readonly ExternalTarget[] = []): Plan => {
  const registryRead = readRegistry(registryInput)
  const snapshotRead = readSnapshot(liveSnapshot)
  const { registry, errors } = registryRead
  const { snapshot } = snapshotRead
  const problems = [...errors, ...snapshotRead.errors]
  if (registry === undefined || snapshot === undefined || problems.length > 0) return refused(problems)

  const live = liveResources(snapshot)
  const owned = owners(registry)
  const externalTargets = new Set(external.map((item) => externalKey(item.platform, item.target)))
  const liveErrors = checkAgainstLive(registry, snapshot, live, owned, externalTargets)
  if (liveErrors.length > 0) return refused(liveErrors)

  const wanted = wantedResources(registry)
  const liveBySlot = new Map(live.map((resource) => [slot(resource.kind, resource.key), resource]))
  const wantedSlots = new Set(wanted.map((item) => slot(item.kind, item.key)))

  const creates: ResourceChange[] = []
  const updates: ResourceChange[] = []
  for (const item of wanted) {
    const existing = liveBySlot.get(slot(item.kind, item.key))
    if (existing === undefined) {
      creates.push({ kind: item.kind, key: item.key, entry: item.entry, to: item.attributes })
    } else if (differs(item.attributes, existing.attributes)) {
      const from = Object.fromEntries(Object.keys(item.attributes).map((field) => [field, existing.attributes[field] ?? '']))
      updates.push({ kind: item.kind, key: item.key, entry: item.entry, from, to: item.attributes })
    }
  }

  const deletes: ResourceChange[] = []
  const drift: DriftItem[] = []
  for (const resource of live.filter((item) => !wantedSlots.has(slot(item.kind, item.key)))) {
    const owner = owned.get(slot(resource.kind, resource.key))
    if (owner?.status === 'retired') {
      deletes.push({ kind: resource.kind, key: resource.key, entry: owner.entry, from: resource.attributes })
    } else {
      drift.push({ kind: resource.kind, key: resource.key, reason: owner === undefined ? 'unowned' : 'unexpected', live: resource.attributes })
    }
  }

  return {
    creates: creates.sort(byKey),
    updates: updates.sort(byKey),
    deletes: deletes.sort(byKey),
    drift: drift.sort(byKey),
    aliases: aliasReport(registry, snapshot),
    errors: [],
  }
}

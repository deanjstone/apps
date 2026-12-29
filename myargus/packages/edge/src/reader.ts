import type { ReadOnlyClient } from './cloudflare'
import { QUIET_DAYS } from './plan'
import type { LiveSnapshot } from './types'

// Builds the recorded live snapshot (see README, "The recorded live snapshot") from Cloudflare with a
// read-only client. It is the only code in this slice that talks to Cloudflare, and it only lists.
// A registry-owned read that fails throws: a partial snapshot would hide drift. The Analytics read is
// the one exception, because without it the plan only loses the alias report (every alias reads as
// "unknown", never "safe to retire").

export interface ReaderOptions {
  accountId: string
  zone: string
  now: Date
  // How far back the Analytics read looks. Default QUIET_DAYS: the longest an alias must stay quiet.
  analyticsDays?: number
}

export interface SnapshotResult {
  snapshot: LiveSnapshot
  warnings: string[]
}

type Row = Record<string, unknown>

const DAY_MS = 86_400_000

const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value)
const text = (row: Row, field: string): string | undefined => (typeof row[field] === 'string' ? row[field] : undefined)
const rowsOf = (values: unknown[]): Row[] => values.filter(isRow)
const byText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0)

const HITS_QUERY = `query EdgeHits($zoneTag: string, $since: Time!, $until: Time!) {
  viewer {
    zones(filter: { zoneTag: $zoneTag }) {
      httpRequestsAdaptiveGroups(filter: { datetime_geq: $since, datetime_leq: $until }, limit: 10000, orderBy: [datetimeHour_DESC]) {
        dimensions { clientRequestHTTPHost datetimeHour }
      }
    }
  }
}`

// What an Access app is, from its policies' decisions. A bypass anywhere makes it a bypass app; a
// service-auth (non_identity) policy makes it the service app; an allow policy, the owner app.
// A policy that carries no decision (a reusable policy the list does not expand) leaves it `unknown`,
// which the plan reads as an update to the wanted preset, never as a match.
const presetOf = (app: Row): string => {
  const policies = Array.isArray(app.policies) ? rowsOf(app.policies) : []
  const decisions = policies.map((policy) => text(policy, 'decision'))
  if (decisions.includes('bypass')) return 'bypass'
  if (decisions.includes('non_identity')) return 'service'
  if (decisions.includes('allow')) return 'owner'
  return 'unknown'
}

const tidy = (domain: string): string => domain.replace(/^https?:\/\//, '').replace(/\/+$/, '')

// One app can cover several hosts: its destinations, else its self-hosted domains, else its one domain.
const domainsOf = (app: Row): string[] => {
  if (Array.isArray(app.destinations)) {
    const uris = rowsOf(app.destinations)
      .filter((destination) => text(destination, 'type') === undefined || text(destination, 'type') === 'public')
      .map((destination) => text(destination, 'uri'))
      .filter((uri): uri is string => uri !== undefined)
    if (uris.length > 0) return uris.map(tidy)
  }
  if (Array.isArray(app.self_hosted_domains)) {
    const hosts = app.self_hosted_domains.filter((domain): domain is string => typeof domain === 'string')
    if (hosts.length > 0) return hosts.map(tidy)
  }
  const domain = text(app, 'domain')
  return domain === undefined ? [] : [tidy(domain)]
}

const readHits = async (client: ReadOnlyClient, zoneId: string, since: Date, until: Date): Promise<Map<string, string>> => {
  const data = await client.graphql(HITS_QUERY, { zoneTag: zoneId, since: since.toISOString(), until: until.toISOString() })
  const viewer = isRow(data) ? data.viewer : undefined
  const zones = isRow(viewer) && Array.isArray(viewer.zones) ? viewer.zones : undefined
  const zone = zones?.[0]
  const groups = isRow(zone) && Array.isArray(zone.httpRequestsAdaptiveGroups) ? zone.httpRequestsAdaptiveGroups : undefined
  if (groups === undefined) throw new Error('the Analytics answer had no httpRequestsAdaptiveGroups for the zone')
  const latest = new Map<string, string>()
  for (const group of rowsOf(groups)) {
    const dimensions = group.dimensions
    const host = isRow(dimensions) ? text(dimensions, 'clientRequestHTTPHost') : undefined
    const hour = isRow(dimensions) ? text(dimensions, 'datetimeHour') : undefined
    if (host === undefined || hour === undefined) continue
    const seen = latest.get(host)
    if (seen === undefined || Date.parse(hour) > Date.parse(seen)) latest.set(host, hour)
  }
  return latest
}

export const readLiveSnapshot = async (client: ReadOnlyClient, options: ReaderOptions): Promise<SnapshotResult> => {
  const { accountId, zone, now } = options
  const windowDays = options.analyticsDays ?? QUIET_DAYS
  const account = `/accounts/${accountId}`

  const zoneRows = rowsOf(await client.list('/zones', { name: zone }))
  const zoneId = zoneRows.map((row) => (text(row, 'name') === zone ? text(row, 'id') : undefined)).find((id) => id !== undefined)
  if (zoneId === undefined) throw new Error(`zone ${zone} was not found for this token`)

  const dnsRows = rowsOf(await client.list(`/zones/${zoneId}/dns_records`))
  const routeRows = rowsOf(await client.list(`/zones/${zoneId}/workers/routes`))
  const workerDomainRows = rowsOf(await client.list(`${account}/workers/domains`))
  const scriptRows = rowsOf(await client.list(`${account}/workers/scripts`))
  const pagesRows = rowsOf(await client.list(`${account}/pages/projects`))
  const accessRows = rowsOf(await client.list(`${account}/access/apps`))

  const dns = dnsRows
    .flatMap((row) => {
      const name = text(row, 'name')
      return name === undefined ? [] : [{ name, type: text(row, 'type'), proxied: row.proxied === true }]
    })
    .sort((left, right) => byText(left.name, right.name))

  const pagesDomains = pagesRows
    .flatMap((project) => {
      const name = text(project, 'name')
      const domains = Array.isArray(project.domains) ? project.domains.filter((domain): domain is string => typeof domain === 'string') : []
      return name === undefined ? [] : domains.filter((domain) => !domain.endsWith('.pages.dev')).map((hostname) => ({ hostname, project: name }))
    })
    .sort((left, right) => byText(left.hostname, right.hostname))

  const workerDomains = workerDomainRows
    .flatMap((row) => {
      const hostname = text(row, 'hostname')
      return hostname === undefined ? [] : [{ hostname, worker: text(row, 'service') ?? '' }]
    })
    .sort((left, right) => byText(left.hostname, right.hostname))

  const workerRoutes = routeRows
    .flatMap((row) => {
      const pattern = text(row, 'pattern')
      return pattern === undefined ? [] : [{ pattern, worker: text(row, 'script') ?? '' }]
    })
    .sort((left, right) => byText(left.pattern, right.pattern))

  const access = accessRows
    .filter((app) => text(app, 'type') === undefined || text(app, 'type') === 'self_hosted')
    .flatMap((app) => domainsOf(app).map((domain) => ({ domain, preset: presetOf(app) })))
    .sort((left, right) => byText(left.domain, right.domain))

  const snapshot: LiveSnapshot = {
    capturedAt: now.toISOString(),
    deployed: {
      pages: pagesRows.flatMap((project) => text(project, 'name') ?? []).sort(byText),
      workers: scriptRows.flatMap((script) => text(script, 'id') ?? []).sort(byText),
    },
    dns,
    pagesDomains,
    workerDomains,
    workerRoutes,
    access,
  }

  const warnings: string[] = []
  try {
    const since = new Date(now.getTime() - windowDays * DAY_MS)
    const latest = await readHits(client, zoneId, since, now)
    const hosts: Record<string, { lastHit: string | null }> = {}
    for (const record of dns) hosts[record.name] = { lastHit: null }
    for (const [host, lastHit] of latest) hosts[host] = { lastHit }
    snapshot.analytics = { windowDays, hosts: Object.fromEntries(Object.entries(hosts).sort(([left], [right]) => byText(left, right))) }
  } catch (error) {
    warnings.push(`Analytics was not read, so alias quiet days are unknown: ${error instanceof Error ? error.message : 'unknown error'}`)
  }

  return { snapshot, warnings }
}

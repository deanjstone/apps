import { readRegistry } from './registry'
import type { HostEntry, Registry, RegistryInput, ValidationError } from './types'

// The privaterepo links file, generated from the edge registry (ADR-012, decision 6, spec
// issue slice 4). The registry is the source: every UI host and every api app becomes an entry
// in the links.json shape (frontend ADR-0004, links.schema.json), so nothing is typed twice and the
// links cannot drift from the registry. This is the edge half of that file: the tailnet host and the
// tailnet entries are not edge resources, are not in the registry, and stay in the vendored links.json.

export interface LinkEntry {
  id: string
  name: string
  description?: string
  bucket: 'internal' | 'external' | 'api' | 'mcp' | 'tailnet'
  status: 'live' | 'planned' | 'redirect' | 'retired'
  host?: string
  path?: string
  port?: number
  hosting: 'pages' | 'worker' | 'tunnel' | 'tailnet'
  access: boolean
  switcher: boolean
  redirect?: string
  moveTo?: { host: string; path: string }
  routes: string[]
  probe: { status: number } | null
  note?: string
}

export interface LinksFile {
  $comment: string
  revision: number
  domain: string
  cookieDomain: string
  entries: LinkEntry[]
}

export interface LinksResult {
  links?: LinksFile
  errors: ValidationError[]
}

const COMMENT =
  'link-check:vendored Generated from edge/*.yaml by `pnpm --filter @myargus/edge links`; edit the registry, never this file. ' +
  'It holds the edge entries only: the tailnet host and entries stay in the vendored links.json. The revision stays 1: the registry history is the revision. ' +
  'Not yet what apps read: links.json still is (frontend ADR-0004) until its tickets are revised for ADR-012.'

const capitalise = (word: string): string => `${word.charAt(0).toUpperCase()}${word.slice(1)}`

// A host's id is its first label; the apex, which has none, takes the zone's first label.
const hostId = (registry: Registry, host: string): string => (host === registry.zone ? registry.zone : host).split('.')[0] ?? host

const hostEntry = (registry: Registry, entry: HostEntry): LinkEntry => {
  const id = hostId(registry, entry.host)
  const apex = entry.host === registry.zone
  const status = entry.status === 'alias' ? 'live' : entry.status
  const canonical = entry.canonical === undefined ? undefined : hostId(registry, entry.canonical)
  const note =
    entry.status === 'alias'
      ? `Alias of ${entry.canonical ?? 'its canonical host'}: the old host keeps serving until it is retired.`
      : entry.platform === undefined && entry.status === 'planned'
        ? 'Pages or Worker not decided in the registry yet.'
        : undefined
  const link: LinkEntry = {
    id,
    name: capitalise(id),
    bucket: apex ? 'internal' : 'external',
    status,
    host: entry.host,
    path: '/',
    hosting: entry.platform === 'pages' ? 'pages' : entry.platform === 'tunnel' ? 'tunnel' : 'worker',
    access: entry.audience === 'owner' || entry.audience === 'machine',
    switcher: entry.status === 'live' && entry.audience !== 'machine',
    routes: entry.status === 'retired' ? [] : registry.modules.filter((module) => module.host === entry.host).map((module) => module.path),
    probe: null,
  }
  if (entry.status === 'redirect' && canonical !== undefined) link.redirect = canonical
  if (note !== undefined) link.note = note
  return link
}

export const generateLinks = (input: RegistryInput): LinksResult => {
  const read = readRegistry(input)
  if (read.registry === undefined || read.errors.length > 0) return { errors: read.errors }
  const registry = read.registry
  const apiHost = registry.hosts.find((entry) => entry.host === registry.apiHost)
  const apiAccess = apiHost === undefined || apiHost.audience === 'owner' || apiHost.audience === 'machine'

  const hosts = registry.hosts.filter((entry) => entry.host !== registry.apiHost).map((entry) => hostEntry(registry, entry))
  const apis = registry.apiApps.map(
    (app): LinkEntry => ({
      id: `${app.app}-api`,
      name: `${capitalise(app.app)} API`,
      bucket: 'api',
      status: app.status === 'alias' || app.status === 'redirect' ? 'live' : app.status,
      host: registry.apiHost,
      path: app.path,
      hosting: 'worker',
      access: apiAccess,
      switcher: false,
      routes: [],
      probe: null,
    }),
  )

  return {
    errors: [],
    links: {
      $comment: COMMENT,
      revision: 1,
      domain: registry.zone,
      cookieDomain: `.${registry.zone}`,
      entries: [...hosts, ...apis],
    },
  }
}

export const serialiseLinks = (links: LinksFile): string => `${JSON.stringify(links, null, 2)}\n`

// The registry is three YAML documents (edge/apps.yaml, exposed.yaml, modules.yaml). `plan()` takes
// them parsed but unchecked (RegistryInput), validates them into a Registry, and diffs that against a
// recorded LiveSnapshot. See packages/edge/README.md.

export type Status = 'live' | 'alias' | 'redirect' | 'retired' | 'planned'
export type Audience = 'owner' | 'machine' | 'public' | 'app'
export type Platform = 'pages' | 'worker' | 'routes' | 'tunnel'
export type Verify = 'hmac' | 'bearer'

// What `plan()` accepts: the parsed YAML of each file, not yet checked for shape.
export interface RegistryInput {
  apps: unknown
  exposed: unknown
  modules: unknown
}

export interface HostEntry {
  host: string
  platform?: Platform
  target?: string
  audience: Audience
  status: Status
  canonical?: string
  callers: string[]
}

export interface ApiAppEntry {
  app: string
  path: string
  worker?: string
  status: Status
}

export interface Exposure {
  host: string
  audience: 'public' | 'app'
  signup?: 'invite'
  reason: string
}

export interface Bypass {
  host: string
  path: string
  verify: Verify
  reason: string
}

export interface ModuleEntry {
  host: string
  id: string
  path: string
  label: string
}

export interface Registry {
  zone: string
  hosts: HostEntry[]
  apiHost: string
  apiApps: ApiAppEntry[]
  exposures: Exposure[]
  bypasses: Bypass[]
  modules: ModuleEntry[]
}

// The live state of the five resource kinds the registry owns, plus the deployed targets and the
// Analytics read, as the snapshot reader records them.
export interface LiveSnapshot {
  capturedAt: string
  deployed: { pages: string[]; workers: string[] }
  dns: { name: string; type?: string; proxied: boolean }[]
  pagesDomains: { hostname: string; project: string }[]
  workerDomains: { hostname: string; worker: string }[]
  workerRoutes: { pattern: string; worker: string }[]
  access: { domain: string; preset: string }[]
  analytics?: { windowDays: number; hosts: Record<string, { lastHit: string | null }> }
}

export type ResourceKind = 'dns' | 'pagesDomain' | 'workerDomain' | 'workerRoute' | 'access'
export type Attributes = Record<string, string | boolean>

export interface ResourceChange {
  kind: ResourceKind
  key: string
  // The registry entry that asks for it: a host, an `api.<zone>/<app>` path key, or an Access key.
  entry: string
  from?: Attributes
  to?: Attributes
}

export interface DriftItem {
  kind: ResourceKind
  key: string
  // `unowned`: the registry has no entry for this key. `unexpected`: it has, but not this resource.
  reason: 'unowned' | 'unexpected'
  live: Attributes
}

export interface AliasReport {
  host: string
  canonical: string
  lastHit: string | null
  daysQuiet: number | null
  callers: string[]
  callersLeft: number
  safeToRetire: boolean
}

export type ValidationCode =
  | 'invalid-shape'
  | 'invalid-snapshot'
  | 'missing-preset'
  | 'duplicate-host'
  | 'duplicate-path-key'
  | 'bad-name'
  | 'bad-status'
  | 'bad-audience'
  | 'audience-reserved'
  | 'bad-platform'
  | 'missing-target'
  | 'bad-canonical'
  | 'canonical-not-allowed'
  | 'bad-transition'
  | 'retire-has-callers'
  | 'retire-not-quiet'
  | 'bypass-outside-api'
  | 'bypass-outside-exposed'
  | 'bypass-bad-path'
  | 'bypass-missing-verify'
  | 'bypass-bad-verify'
  | 'exposed-missing-reason'
  | 'exposed-unknown-host'
  | 'exposed-audience-mismatch'
  | 'app-missing-signup'
  | 'undeclared-exposure'
  | 'api-host-missing'
  | 'api-host-not-live'
  | 'module-unknown-host'
  | 'target-not-deployed'

export interface ValidationError {
  code: ValidationCode
  file: 'apps' | 'exposed' | 'modules' | 'snapshot'
  subject: string
  message: string
}

export interface Plan {
  creates: ResourceChange[]
  updates: ResourceChange[]
  deletes: ResourceChange[]
  drift: DriftItem[]
  aliases: AliasReport[]
  errors: ValidationError[]
}

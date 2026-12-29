import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseRegistry, type LiveSnapshot, type Plan, type RegistryInput } from '../src/index'

// A registry is three YAML documents. Tests build one from lists of YAML flow-mapping
// entries, so a rule test changes one entry and leaves the rest of a valid registry alone.
export interface Parts {
  hosts: string[]
  apiApps: string[]
  exposed: string[]
  bypasses: string[]
  modules: string[]
  presets: string
}

export const BASE_HOSTS = [
  '{ host: example.invalid, platform: pages, target: myargus, audience: owner, status: live }',
  '{ host: reader.example.invalid, platform: pages, target: reader, audience: owner, status: live }',
  '{ host: api.example.invalid, platform: routes, audience: machine, status: live }',
]
export const BASE_API_APPS = ['{ app: reader, path: /reader, worker: reader-api, status: live }']
export const BASE_BYPASSES = [
  '{ host: api.example.invalid, path: /reader/mcp, verify: bearer, reason: claude.ai connectors cannot do Access }',
]
export const BASE_PRESETS = '{ owner: { identities: [owner] }, service: { identities: [service-token] } }'

const list = (entries: string[]): string => (entries.length === 0 ? ' []' : `\n${entries.map((entry) => `  - ${entry}`).join('\n')}`)

export const registryYaml = (overrides: Partial<Parts> = {}): { apps: string; exposed: string; modules: string } => {
  const parts: Parts = {
    hosts: BASE_HOSTS,
    apiApps: BASE_API_APPS,
    exposed: [],
    bypasses: BASE_BYPASSES,
    modules: [],
    presets: BASE_PRESETS,
    ...overrides,
  }
  return {
    apps: [
      'zone: example.invalid',
      `access: ${parts.presets}`,
      `hosts:${list(parts.hosts)}`,
      'api:',
      '  host: api.example.invalid',
      `  apps:${list(parts.apiApps).replaceAll('\n  ', '\n    ')}`,
    ].join('\n'),
    exposed: [`exposed:${list(parts.exposed)}`, `bypasses:${list(parts.bypasses)}`].join('\n'),
    modules: `modules:${list(parts.modules)}`,
  }
}

export const registryWith = (overrides: Partial<Parts> = {}): RegistryInput => parseRegistry(registryYaml(overrides))

export const baseRegistry = (): RegistryInput => registryWith()

const fixtureUrl = (name: string): URL => new URL(`./fixtures/${name}.json`, import.meta.url)

export const snapshot = (name: string): LiveSnapshot => JSON.parse(readFileSync(fileURLToPath(fixtureUrl(name)), 'utf8')) as LiveSnapshot

export const withAnalytics = (base: LiveSnapshot, host: string, lastHit: string | null): LiveSnapshot => ({
  ...base,
  analytics: { windowDays: base.analytics?.windowDays ?? 30, hosts: { ...base.analytics?.hosts, [host]: { lastHit } } },
})

export const keys = (changes: { kind: string; key: string }[]): string[] => changes.map((change) => `${change.kind}:${change.key}`)

export const codes = (result: Plan): string[] => result.errors.map((error) => error.code)

export const isEmptyPlan = (result: Plan): boolean =>
  result.creates.length === 0 && result.updates.length === 0 && result.deletes.length === 0 && result.drift.length === 0 && result.errors.length === 0

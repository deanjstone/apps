import type { LiveSnapshot, ValidationError } from './types'

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === 'string')

const isRows = <Key extends string>(value: unknown, fields: Record<Key, 'string' | 'boolean'>): boolean =>
  Array.isArray(value) &&
  value.every((row) => isRecord(row) && Object.entries<'string' | 'boolean'>(fields).every(([field, type]) => typeof row[field] === type))

const isAnalytics = (value: unknown): boolean =>
  isRecord(value) &&
  typeof value.windowDays === 'number' &&
  isRecord(value.hosts) &&
  Object.values(value.hosts).every((host) => isRecord(host) && (host.lastHit === null || typeof host.lastHit === 'string'))

export interface SnapshotRead {
  snapshot?: LiveSnapshot
  errors: ValidationError[]
}

const snapshotProblems = (raw: unknown): string[] => {
  const problems: string[] = []
  if (!isRecord(raw)) {
    problems.push('the snapshot must be a JSON object')
  } else {
    if (typeof raw.capturedAt !== 'string' || Number.isNaN(Date.parse(raw.capturedAt))) problems.push('capturedAt must be an ISO date-time')
    if (!isRecord(raw.deployed) || !isStrings(raw.deployed.pages) || !isStrings(raw.deployed.workers)) {
      problems.push('deployed must be { pages: [names], workers: [names] }')
    }
    if (!isRows(raw.dns, { name: 'string', proxied: 'boolean' })) problems.push('dns must be rows of { name, proxied }')
    if (!isRows(raw.pagesDomains, { hostname: 'string', project: 'string' })) problems.push('pagesDomains must be rows of { hostname, project }')
    if (!isRows(raw.workerDomains, { hostname: 'string', worker: 'string' })) problems.push('workerDomains must be rows of { hostname, worker }')
    if (!isRows(raw.workerRoutes, { pattern: 'string', worker: 'string' })) problems.push('workerRoutes must be rows of { pattern, worker }')
    if (!isRows(raw.access, { domain: 'string', preset: 'string' })) problems.push('access must be rows of { domain, preset }')
    if (raw.analytics !== undefined && !isAnalytics(raw.analytics)) problems.push('analytics must be { windowDays, hosts: { <host>: { lastHit } } }')
  }
  return problems
}

const isLiveSnapshot = (raw: unknown): raw is LiveSnapshot => snapshotProblems(raw).length === 0

// A snapshot is data a reader recorded, so a bad one is one named error listing every problem,
// never a crash inside the diff.
export const readSnapshot = (raw: unknown): SnapshotRead => {
  if (isLiveSnapshot(raw)) return { snapshot: raw, errors: [] }
  const message = snapshotProblems(raw).join('; ')
  return { errors: [{ code: 'invalid-snapshot', file: 'snapshot', subject: 'snapshot', message }] }
}

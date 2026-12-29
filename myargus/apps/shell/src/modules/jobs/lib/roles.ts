// Client for the jobs-api Worker (workers/jobs-api). The
// Worker verifies the Supabase JWT sent as a bearer token and proxies the self-hosted roles server.
// Field names are the server's: camelCase, as in the Roles API contract.

import { apiUrl } from '@/lib/links'

export interface Role {
  id: string
  title: string
  agency: string
  /** The grade, e.g. "G6" or "G7". */
  classification: string
  positionNumber: string
  /** YYYY-MM-DD, the last day to apply. */
  closingDate: string
  officeArrangement: string
  locations: string
  salary: string
  /** 1 to 5, or null when the role has not been scored. */
  fitScore: number | null
  status: string
  /** The APSJobs listing URL. */
  source: string
  discoveredOn: string
}

export interface RoleDetail extends Role {
  /** The full markdown note, frontmatter included. */
  body: string
  /** ISO 8601 UTC time of the last write to the roles database. */
  syncedAt: string
}

export interface RoleList {
  /** The Example City calendar day the server listed open roles for. */
  asOf: string
  roles: Role[]
}

export type JobsErrorKind = 'unreachable' | 'unauthorised' | 'not-found' | 'server' | 'invalid'
export interface JobsError {
  kind: JobsErrorKind
  message: string
}
export type JobsResult<T> = { ok: true; data: T } | { ok: false; error: JobsError }

type FetchImpl = typeof fetch

// The Worker base from the links registry. `origin` replaces only the scheme, host and port,
// for a local or preview run (VITE_JOBS_API_ORIGIN); the path stays the registry's.
export function readJobsApiUrl(origin: string | undefined): string {
  const trimmed = origin?.trim()
  return apiUrl('jobs-api', trimmed ? { origin: trimmed } : undefined)
}

const fail = (kind: JobsErrorKind, message: string): { ok: false; error: JobsError } => ({ ok: false, error: { kind, message } })

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isString = (value: unknown): value is string => typeof value === 'string'

function isRole(value: unknown): value is Role {
  return (
    isRecord(value) &&
    isString(value.id) &&
    isString(value.title) &&
    isString(value.agency) &&
    isString(value.classification) &&
    isString(value.positionNumber) &&
    isString(value.closingDate) &&
    /^\d{4}-\d{2}-\d{2}$/.test(value.closingDate) &&
    isString(value.officeArrangement) &&
    isString(value.locations) &&
    isString(value.salary) &&
    (value.fitScore === null || typeof value.fitScore === 'number') &&
    isString(value.status) &&
    isString(value.source) &&
    isString(value.discoveredOn)
  )
}

function isRoleList(value: unknown): value is RoleList {
  return isRecord(value) && isString(value.asOf) && Array.isArray(value.roles) && value.roles.every(isRole)
}

function isRoleDetail(value: unknown): value is RoleDetail {
  return isRole(value) && isRecord(value) && isString(value.body) && isString(value.syncedAt)
}

async function request<T>(
  url: string,
  token: string,
  guard: (value: unknown) => value is T,
  fetchImpl: FetchImpl
): Promise<JobsResult<T>> {
  let response: Response
  try {
    response = await fetchImpl(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } })
  } catch {
    return fail('unreachable', 'The jobs service could not be reached. Check your connection and try again.')
  }

  if (response.status === 401) return fail('unauthorised', 'Your session was not accepted. Sign in again.')
  if (response.status === 404) return fail('not-found', 'That role is not in the database.')
  if (!response.ok) return fail('server', `The jobs service answered ${response.status}. It may be offline; try again shortly.`)

  let body: unknown
  try {
    body = await response.json()
  } catch {
    return fail('invalid', 'The jobs service sent a reply this page could not read.')
  }
  return guard(body) ? { ok: true, data: body } : fail('invalid', 'The jobs service sent a reply in an unexpected shape.')
}

export function listRoles(apiUrl: string, token: string, fetchImpl: FetchImpl = fetch): Promise<JobsResult<RoleList>> {
  return request(`${apiUrl}/roles`, token, isRoleList, fetchImpl)
}

export function getRole(apiUrl: string, token: string, id: string, fetchImpl: FetchImpl = fetch): Promise<JobsResult<RoleDetail>> {
  return request(`${apiUrl}/roles/${encodeURIComponent(id)}`, token, isRoleDetail, fetchImpl)
}

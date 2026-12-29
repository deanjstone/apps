import { describe, expect, it, vi } from 'vitest'
import { getRole, listRoles, readJobsApiUrl } from './roles'
import { detail, role } from '../fixtures'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('readJobsApiUrl', () => {
  it('builds the production Worker route from the links registry', () => {
    expect(readJobsApiUrl(undefined)).toBe('https://api.example.invalid/jobs')
    expect(readJobsApiUrl('  ')).toBe('https://api.example.invalid/jobs')
  })

  it('takes an origin override and keeps the registry path', () => {
    expect(readJobsApiUrl('http://127.0.0.1:4190')).toBe('http://127.0.0.1:4190/jobs')
    expect(readJobsApiUrl('http://127.0.0.1:4190/')).toBe('http://127.0.0.1:4190/jobs')
  })

  it('rejects an override that carries a path', () => {
    expect(() => readJobsApiUrl('http://127.0.0.1:4190/jobs')).toThrow(/no path/)
  })
})

describe('listRoles', () => {
  it('sends the bearer token and returns the list', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ asOf: '2026-10-31', roles: [role()] }))
    const result = await listRoles('https://api.test/jobs', 'tok', fetchImpl)
    expect(result).toEqual({ ok: true, data: { asOf: '2026-10-31', roles: [role()] } })
    expect(fetchImpl).toHaveBeenCalledWith('https://api.test/jobs/roles', { headers: { Authorization: 'Bearer tok', Accept: 'application/json' } })
  })

  it('accepts an unscored role', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ asOf: '2026-10-31', roles: [role({ fitScore: null })] }))
    expect((await listRoles('https://api.test/jobs', 'tok', fetchImpl)).ok).toBe(true)
  })

  it.each([
    [401, 'unauthorised'],
    [502, 'server'],
    [503, 'server'],
  ] as const)('maps a %i answer to %s', async (status, kind) => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ error: 'x' }, status))
    const result = await listRoles('https://api.test/jobs', 'tok', fetchImpl)
    expect(result.ok === false && result.error.kind).toBe(kind)
  })

  it('reports an unreachable service when fetch throws', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    const result = await listRoles('https://api.test/jobs', 'tok', fetchImpl)
    expect(result.ok === false && result.error.kind).toBe('unreachable')
  })

  it.each([
    ['not json', new Response('<html>', { status: 200 })],
    ['no roles array', json({ asOf: '2026-10-31' })],
    ['a role missing its closing date', json({ asOf: '2026-10-31', roles: [{ ...role(), closingDate: undefined }] })],
    ['a closing date that is not a calendar day', json({ asOf: '2026-10-31', roles: [role({ closingDate: 'soon' })] })],
  ])('rejects a reply with %s', async (_label, response) => {
    const fetchImpl = vi.fn().mockResolvedValue(response)
    const result = await listRoles('https://api.test/jobs', 'tok', fetchImpl)
    expect(result.ok === false && result.error.kind).toBe('invalid')
  })
})

describe('getRole', () => {
  it('fetches one role by encoded id', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(detail()))
    const result = await getRole('https://api.test/jobs', 'tok', 'a b/c', fetchImpl)
    expect(result).toEqual({ ok: true, data: detail() })
    expect(fetchImpl.mock.calls[0][0]).toBe('https://api.test/jobs/roles/a%20b%2Fc')
  })

  it('maps 404 to not-found', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ error: 'not_found' }, 404))
    const result = await getRole('https://api.test/jobs', 'tok', 'x', fetchImpl)
    expect(result.ok === false && result.error.kind).toBe('not-found')
  })

  it('rejects a detail without a body', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json(role()))
    const result = await getRole('https://api.test/jobs', 'tok', 'x', fetchImpl)
    expect(result.ok === false && result.error.kind).toBe('invalid')
  })
})

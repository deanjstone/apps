import { describe, expect, it } from 'vitest'
import { createReadOnlyClient } from '../src/cloudflare'
import { plan } from '../src/index'
import { readLiveSnapshot } from '../src/reader'
import { ACCOUNT_ID, TOKEN, ZONE_ID, fakeFetch, recordedWorld, type Router } from './cloudflare-fake'
import { baseRegistry } from './helpers'

const NOW = new Date('2026-11-21T00:00:00Z')

const read = async (router: Router = recordedWorld(), options: { analyticsDays?: number } = {}) => {
  const stub = fakeFetch(router)
  const client = createReadOnlyClient({ token: TOKEN, fetch: stub.fetch })
  const result = await readLiveSnapshot(client, { accountId: ACCOUNT_ID, zone: 'example.invalid', now: NOW, ...options })
  return { ...result, calls: stub.calls }
}

describe('readLiveSnapshot over recorded Cloudflare responses', () => {
  it('records when the read happened, so the engine needs no clock', async () => {
    const { snapshot } = await read()

    expect(snapshot.capturedAt).toBe('2026-11-21T00:00:00.000Z')
  })

  it('looks the zone up by name, then reads its DNS and routes by id', async () => {
    const { calls } = await read()

    const zoneLookup = calls.find((call) => call.pathname === '/client/v4/zones')
    expect(zoneLookup?.search.get('name')).toBe('example.invalid')
    expect(calls.some((call) => call.pathname === `/client/v4/zones/${ZONE_ID}/dns_records`)).toBe(true)
    expect(calls.some((call) => call.pathname === `/client/v4/zones/${ZONE_ID}/workers/routes`)).toBe(true)
  })

  it('records every DNS record, all pages, with its type and proxied flag', async () => {
    const { snapshot } = await read()

    expect(snapshot.dns).toEqual([
      { name: 'api.example.invalid', type: 'AAAA', proxied: true },
      { name: 'example.invalid', type: 'CNAME', proxied: true },
      { name: 'mail.example.invalid', type: 'MX', proxied: false },
      { name: 'reader.example.invalid', type: 'CNAME', proxied: true },
    ])
  })

  it('records the deployed Pages projects and Workers by name', async () => {
    const { snapshot } = await read()

    expect(snapshot.deployed).toEqual({ pages: ['myargus', 'reader', 'stockade'], workers: ['jobs-api', 'ops-ui', 'reader-api'] })
  })

  it('records Pages custom domains and leaves out the pages.dev address', async () => {
    const { snapshot } = await read()

    expect(snapshot.pagesDomains).toEqual([
      { hostname: 'example.invalid', project: 'myargus' },
      { hostname: 'reader.example.invalid', project: 'reader' },
    ])
  })

  it('records Worker custom domains and Worker routes, a route with no Worker as an empty name', async () => {
    const { snapshot } = await read()

    expect(snapshot.workerDomains).toEqual([{ hostname: 'ops.example.invalid', worker: 'ops-ui' }])
    expect(snapshot.workerRoutes).toEqual([
      { pattern: 'api.example.invalid/jobs/*', worker: 'jobs-api' },
      { pattern: 'api.example.invalid/reader/*', worker: 'reader-api' },
      { pattern: 'legacy.example.invalid/*', worker: '' },
    ])
  })

  it('maps each Access app to a domain and a preset from its policy decision', async () => {
    const { snapshot } = await read()

    expect(snapshot.access).toEqual([
      { domain: '*.example.invalid', preset: 'owner' },
      { domain: 'api.example.invalid', preset: 'service' },
      { domain: 'api.example.invalid/reader/mcp', preset: 'bypass' },
      { domain: 'budget.example.invalid', preset: 'bypass' },
      { domain: 'example.invalid', preset: 'owner' },
      { domain: 'mystery.example.invalid', preset: 'unknown' },
      { domain: 'stockade.example.invalid', preset: 'bypass' },
    ])
  })

  it('records each host\'s latest hit from Analytics, and null for a DNS host with no hit in the window', async () => {
    const { snapshot } = await read()

    expect(snapshot.analytics).toEqual({
      windowDays: 14,
      hosts: {
        'api.example.invalid': { lastHit: null },
        'mail.example.invalid': { lastHit: null },
        'example.invalid': { lastHit: null },
        'old-reader.example.invalid': { lastHit: '2026-11-17T08:00:00Z' },
        'reader.example.invalid': { lastHit: '2026-11-20T23:00:00Z' },
      },
    })
  })

  it('asks Analytics for the zone and the window ending now', async () => {
    const { calls } = await read(recordedWorld(), { analyticsDays: 7 })

    const query = calls.find((call) => call.pathname === '/client/v4/graphql')
    const variables = (JSON.parse(query?.body ?? '{}') as { variables: Record<string, string> }).variables
    expect(variables).toEqual({ zoneTag: ZONE_ID, since: '2026-11-14T00:00:00.000Z', until: '2026-11-21T00:00:00.000Z' })
  })

  it('leaves Analytics out and warns when that read fails, so the alias report says unknown', async () => {
    const { snapshot, warnings } = await read(
      recordedWorld((call) => (call.pathname === '/client/v4/graphql' ? { data: null, errors: [{ message: 'not authorized for that zone' }] } : undefined)),
    )

    expect(snapshot.analytics).toBeUndefined()
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('not authorized for that zone')
    expect(warnings[0]).not.toContain(TOKEN)
  })

  it('fails outright when a registry-owned read fails, because a partial snapshot would hide drift', async () => {
    const router = recordedWorld((call) =>
      call.pathname.endsWith('/access/apps') ? { status: 403, body: { success: false, errors: [{ code: 10000, message: 'Authentication error' }] } } : undefined,
    )

    await expect(read(router)).rejects.toThrow(/access\/apps.*403/)
  })

  it('fails when the zone does not exist for this token', async () => {
    const router = recordedWorld((call) =>
      call.pathname === '/client/v4/zones' ? { success: true, errors: [], result: [], result_info: { page: 1, total_pages: 1 } } : undefined,
    )

    await expect(read(router)).rejects.toThrow(/zone example\.invalid/)
  })

  it('feeds plan(): the snapshot is valid, and what the registry does not own is drift', async () => {
    const { snapshot } = await read()

    const result = plan(baseRegistry(), snapshot)

    expect(result.errors).toEqual([])
    expect(result.drift.map((item) => `${item.kind}:${item.key}`)).toContain('workerRoute:legacy.example.invalid/*')
  })
})

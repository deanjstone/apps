import { beforeEach, describe, expect, it } from 'vitest'
import { clearAccessKeyCache } from './access.ts'
import { handle, type Env } from './index.ts'
import { AUDIENCE, NOW_SECONDS, TEAM_DOMAIN, createSigningKey, requestWith, signToken, type SigningKey } from './test-support/access-tokens.ts'
import { createMemoryBucket, createMemoryDatabase, type MemoryBucket, type MemoryDatabase } from './test-support/store.ts'

const HOST = 'https://sparky.example.invalid'

let key: SigningKey
let database: MemoryDatabase & { raw: import('node:sqlite').DatabaseSync }
let bucket: MemoryBucket

const env = (): Env => ({
  ACCESS_TEAM_DOMAIN: TEAM_DOMAIN,
  ACCESS_AUD: AUDIENCE,
  ASSETS: { fetch: async () => new Response('asset') },
  DATA: bucket,
  DB: database,
})
const deps = () => ({ fetchKeys: async () => [key.publicJwk], now: () => NOW_SECONDS * 1000 })
const signedIn = async (url: string, init?: RequestInit) => requestWith(await signToken(key), url, init)
const callSignedIn = async (url: string, init?: RequestInit) => handle(await signedIn(`${HOST}${url}`, init), env(), deps())
const jsonBody = (value: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(value),
})

beforeEach(async () => {
  clearAccessKeyCache()
  key ??= await createSigningKey()
  database = createMemoryDatabase()
  bucket = createMemoryBucket()
})

describe('the API refuses without a verified Access identity', () => {
  it.each([
    ['POST', '/api/readings', jsonBody({ channel: 'rest', at: '2026-12-27T10:00:00+11:00', kwh: 1 })],
    ['GET', '/api/readings?channel=rest&from=2026-12-01T00:00:00%2B11:00&to=2027-01-01T00:00:00%2B11:00', undefined],
    ['PUT', '/api/files/bill.pdf', { method: 'PUT', body: 'bytes' }],
    ['GET', '/api/files/bill.pdf', undefined],
  ] as const)('%s %s is a 401 with nothing stored or read', async (method, path, init) => {
    const response = await handle(
      requestWith(null, `${HOST}${path}`, { ...(init ?? {}), method }),
      env(),
      deps(),
    )
    expect(response.status).toBe(401)
    expect(database.raw.prepare('select count(*) as n from readings').get()).toEqual({ n: 0 })
    expect(bucket.keys.size).toBe(0)
  })
})

describe('readings', () => {
  it('stores a reading for a signed-in request and reads it back', async () => {
    const stored = await callSignedIn('/api/readings', jsonBody({ channel: 'c1', at: '2026-12-27T10:00:00+11:00', kwh: 0.42 }))
    expect(stored.status).toBe(201)

    const read = await callSignedIn('/api/readings?channel=c1&from=2026-12-27T00:00:00%2B11:00&to=2026-12-28T00:00:00%2B11:00')
    expect(read.status).toBe(200)
    expect(read.headers.get('cache-control')).toBe('private, no-store')
    expect(await read.json()).toEqual({ readings: [{ channel: 'c1', at: '2026-12-26T23:00:00.000Z', kwh: 0.42 }] })
  })

  it('stores a second reading for the same channel and time once', async () => {
    const body = { channel: 'rest', at: '2026-12-27T10:00:00+11:00', kwh: 0.1 }
    expect((await callSignedIn('/api/readings', jsonBody(body))).status).toBe(201)
    expect((await callSignedIn('/api/readings', jsonBody({ ...body, kwh: 0.2 }))).status).toBe(201)
    const read = await (await callSignedIn('/api/readings?channel=rest&from=2026-12-27T00:00:00%2B11:00&to=2026-12-28T00:00:00%2B11:00')).json()
    expect(read).toEqual({ readings: [{ channel: 'rest', at: '2026-12-26T23:00:00.000Z', kwh: 0.2 }] })
  })

  it.each([
    ['a negative kWh', { channel: 'rest', at: '2026-12-27T10:00:00+11:00', kwh: -1 }],
    ['a missing time', { channel: 'rest', kwh: 1 }],
    ['a time with no offset', { channel: 'rest', at: '2026-12-27T10:00:00', kwh: 1 }],
    ['an empty channel', { channel: '', at: '2026-12-27T10:00:00+11:00', kwh: 1 }],
  ])('refuses %s with 400', async (_label, body) => {
    expect((await callSignedIn('/api/readings', jsonBody(body))).status).toBe(400)
  })

  it('refuses a read with no usable window', async () => {
    expect((await callSignedIn('/api/readings?channel=rest')).status).toBe(400)
  })

  it('refuses a POST from another site origin and stores nothing', async () => {
    const response = await callSignedIn('/api/readings', {
      ...jsonBody({ channel: 'rest', at: '2026-12-27T10:00:00+11:00', kwh: 1 }),
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
    })
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ error: 'cross_origin' })
    expect(database.raw.prepare('select count(*) as n from readings').get()).toEqual({ n: 0 })
  })

  it('accepts a POST from its own origin', async () => {
    const response = await callSignedIn('/api/readings', {
      ...jsonBody({ channel: 'rest', at: '2026-12-27T10:00:00+11:00', kwh: 1 }),
      headers: { 'content-type': 'application/json', origin: HOST },
    })
    expect(response.status).toBe(201)
  })
})

describe('files', () => {
  it('stores an uploaded file under the private prefix and reads the same bytes back', async () => {
    const stored = await callSignedIn('/api/files/bill-2026-12.pdf', { method: 'PUT', body: '%PDF-invented' })
    expect(stored.status).toBe(201)
    expect(await stored.json()).toEqual({ name: 'bill-2026-12.pdf', bytes: 13 })
    expect(bucket.keys.has('files/bill-2026-12.pdf')).toBe(true)

    const read = await callSignedIn('/api/files/bill-2026-12.pdf')
    expect(read.status).toBe(200)
    expect(read.headers.get('cache-control')).toBe('private, no-store')
    expect(await read.text()).toBe('%PDF-invented')
  })

  it('answers 404 for a file that was never stored', async () => {
    expect((await callSignedIn('/api/files/missing.pdf')).status).toBe(404)
  })

  it.each(['../secrets.txt', 'a/b.pdf', '.hidden', ''])('refuses the name %j', async (name) => {
    const response = await callSignedIn(`/api/files/${encodeURIComponent(name)}`, { method: 'PUT', body: 'x' })
    expect([400, 404]).toContain(response.status)
    expect(bucket.keys.size).toBe(0)
  })

  it('refuses an upload over the size cap with 413', async () => {
    const response = await callSignedIn('/api/files/big.bin', {
      method: 'PUT',
      headers: { 'content-length': String(26 * 1024 * 1024) },
      body: 'x',
    })
    expect(response.status).toBe(413)
    expect(bucket.keys.size).toBe(0)
  })

  it('refuses a file path with a malformed percent escape with 400, not a crash', async () => {
    const response = await callSignedIn('/api/files/%')
    expect(response.status).toBe(400)
    expect((await response.json()).detail).toBeTruthy()
  })

  it('refuses a PUT from another site origin', async () => {
    const response = await callSignedIn('/api/files/bill.pdf', {
      method: 'PUT',
      headers: { origin: 'https://evil.example' },
      body: '%PDF-x',
    })
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ error: 'cross_origin' })
    expect(bucket.keys.size).toBe(0)
  })
})

describe('routing', () => {
  it('answers 503 with a plain sentence when the database binding is not configured', async () => {
    const response = await handle(
      await signedIn(`${HOST}/api/readings?channel=rest&from=2026-12-27T00:00:00%2B11:00&to=2026-12-28T00:00:00%2B11:00`),
      { ...env(), DB: undefined },
      deps(),
    )
    expect(response.status).toBe(503)
    const body = await response.json()
    expect(body.error).toBe('data_store_not_configured')
    expect(body.detail).toContain('database is set up')
    expect(body.detail).not.toContain('data_store_not_configured')
  })

  it('answers 404 for an unknown API path and 405 for a wrong method', async () => {
    expect((await callSignedIn('/api/nope')).status).toBe(404)
    expect((await callSignedIn('/api/readings', { method: 'DELETE' })).status).toBe(405)
  })
})

// Regression tests: the faults a review found once the database is on.
import { beforeEach, describe, expect, it } from 'vitest'
import { clearAccessKeyCache } from './access.ts'
import { handle, type Env } from './index.ts'
import { AUDIENCE, NOW_SECONDS, TEAM_DOMAIN, createSigningKey, requestWith, signToken, type SigningKey } from './test-support/access-tokens.ts'
import { createMemoryBucket, createMemoryDatabase, type MemoryBucket, type MemoryDatabase } from './test-support/store.ts'
import { zipWithCsvs } from './test-support/zip.ts'

const HOST = 'https://sparky.example.invalid'
const header = (unit: 'kWatts' | 'kWhs') =>
  `Time Bucket (Etc/GMT-10),Emporia-Mains_A (${unit}),Emporia-Circuit_1 (${unit}),Emporia-Circuit_2 (${unit}),Emporia-Circuit_3 (${unit})`
// Emporia times are UTC+10: 10:00 local is 00:00 UTC.
const FIRST_INSTANT_SECONDS = Date.parse('2026-12-27T00:00:00Z') / 1000
const pad = (value: number): string => String(value).padStart(2, '0')
const exportTime = (epochSeconds: number): string => {
  const local = new Date((epochSeconds + 10 * 3600) * 1000)
  return `${pad(local.getUTCMonth() + 1)}/${pad(local.getUTCDate())}/${local.getUTCFullYear()} ${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}:${pad(local.getUTCSeconds())}`
}
const exportCsv = (count: number, start: number, step: number, values: string, unit: 'kWatts' | 'kWhs' = 'kWatts'): string => {
  const lines = [header(unit)]
  for (let index = 0; index < count; index += 1) lines.push(`${exportTime(start + index * step)},${values}`)
  return lines.join('\n')
}

let key: SigningKey
let database: MemoryDatabase
let bucket: MemoryBucket

const env = (): Env => ({
  ACCESS_TEAM_DOMAIN: TEAM_DOMAIN,
  ACCESS_AUD: AUDIENCE,
  ASSETS: { fetch: async () => new Response('asset') },
  DATA: bucket,
  DB: database,
})
const deps = () => ({ fetchKeys: async () => [key.publicJwk], now: () => NOW_SECONDS * 1000 })
const callSignedIn = async (url: string, init?: RequestInit) => handle(requestWith(await signToken(key), `${HOST}${url}`, init), env(), deps())
const upload = (query: string, body: BodyInit) => callSignedIn(`/api/uploads?${query}`, { method: 'POST', body })
const ingested = async () => (await (await callSignedIn('/api/ingested')).json()) as { readings: { t: number[]; dur: number[]; kwh: Record<'rest' | 'c1' | 'c2' | 'c3', (number | null)[]> }; bills: { id: string }[] }

beforeEach(async () => {
  clearAccessKeyCache()
  key ??= await createSigningKey()
  database = createMemoryDatabase()
  bucket = createMemoryBucket()
})

describe('an export at the row cap', () => {
  it('accepts exactly 20,000 rows with a trailing newline', async () => {
    const csv = `${exportCsv(20_000, FIRST_INSTANT_SECONDS, 900, '1,1,1,1')}\n`
    const response = await upload('kind=emporia&name=full.csv&resolution=15MIN', csv)
    expect(response.status).toBe(201)
  })

  it('refuses 20,001 rows', async () => {
    const response = await upload('kind=emporia&name=over.csv&resolution=15MIN', exportCsv(20_001, FIRST_INSTANT_SECONDS, 900, '1,1,1,1'))
    expect(response.status).toBe(413)
    expect(await response.json()).toMatchObject({ error: 'too_many_rows' })
  })

  it('does not refuse a zip because of a CSV that was not picked', async () => {
    const oversizeHourly = [header('kWhs'), ...Array.from({ length: 20_001 }, () => '12/27/2026 10:00:00,4,4,4,4')].join('\n')
    const quarters = exportCsv(4, FIRST_INSTANT_SECONDS, 900, '1,1,1,1')
    const archive = await zipWithCsvs([
      { name: 'hourly-big.csv', text: oversizeHourly },
      { name: 'quarters.csv', text: quarters },
    ])
    const response = await upload('kind=emporia&name=both.zip&resolution=15MIN', archive)
    expect(response.status).toBe(201)
    expect((await ingested()).readings.dur).toEqual([900, 900, 900, 900])
  })
})

describe('a later export wins by its own end time', () => {
  it('does not let an earlier-ending export overwrite the rows of a later one', async () => {
    // A covers 00:00 to 02:00 UTC with 1 kWh a quarter; B covers 00:00 to 01:00 UTC with 9 kWh a quarter.
    expect((await upload('kind=emporia&name=long.csv&resolution=15MIN', exportCsv(8, FIRST_INSTANT_SECONDS, 900, '1,1,1,1', 'kWhs'))).status).toBe(201)
    expect((await upload('kind=emporia&name=short.csv&resolution=15MIN', exportCsv(4, FIRST_INSTANT_SECONDS, 900, '9,9,9,9', 'kWhs'))).status).toBe(201)
    expect((await ingested()).readings.kwh.rest.slice(0, 4)).toEqual([1, 1, 1, 1])
  })

  it('lets a later-ending export replace an earlier one, and keeps it when the earlier one is sent again', async () => {
    expect((await upload('kind=emporia&name=short.csv&resolution=15MIN', exportCsv(4, FIRST_INSTANT_SECONDS, 900, '9,9,9,9', 'kWhs'))).status).toBe(201)
    expect((await upload('kind=emporia&name=long.csv&resolution=15MIN', exportCsv(8, FIRST_INSTANT_SECONDS, 900, '1,1,1,1', 'kWhs'))).status).toBe(201)
    expect((await upload('kind=emporia&name=short.csv&resolution=15MIN', exportCsv(4, FIRST_INSTANT_SECONDS, 900, '9,9,9,9', 'kWhs'))).status).toBe(200)
    expect((await ingested()).readings.kwh.rest.slice(0, 4)).toEqual([1, 1, 1, 1])
  })
})

describe('the readings endpoint', () => {
  it('counts an hour once when it holds both an hourly row and its quarter rows', async () => {
    const hourly = [header('kWhs'), '12/27/2026 10:00:00,4,4,4,4', '12/27/2026 11:00:00,4,4,4,4'].join('\n')
    expect((await upload('kind=emporia&name=hour.csv&resolution=1H', hourly)).status).toBe(201)
    expect((await upload('kind=emporia&name=quarters.csv&resolution=15MIN', exportCsv(4, FIRST_INSTANT_SECONDS, 900, '1,1,1,1', 'kWhs'))).status).toBe(201)
    const response = await callSignedIn(
      `/api/readings?channel=rest&from=${encodeURIComponent('2026-12-27T10:00:00+10:00')}&to=${encodeURIComponent('2026-12-27T11:00:00+10:00')}`,
    )
    const { readings } = (await response.json()) as { readings: { at: string; kwh: number }[] }
    expect(readings).toHaveLength(4)
    expect(readings.reduce((sum, row) => sum + row.kwh, 0)).toBe(4)
  })

  it('refuses a reading for a channel the app does not show, with an error rather than a 201', async () => {
    const response = await callSignedIn('/api/readings', {
      method: 'POST',
      body: JSON.stringify({ channel: 'kitchen', at: '2026-12-27T10:15:00+10:00', kwh: 1 }),
      headers: { 'content-type': 'application/json' },
    })
    expect(response.status).toBe(400)
    expect(database.raw.prepare('select count(*) as n from readings').get()).toEqual({ n: 0 })
  })
})

describe('bills', () => {
  const pdf = new TextEncoder().encode('%PDF-1.4 invented bill').buffer as ArrayBuffer
  const billQuery = 'kind=bill&name=bill.pdf&start=2026-11-01&end=2026-11-30&amount_cents=12345'

  it('come back from /api/ingested with the first page', async () => {
    expect((await upload(billQuery, pdf)).status).toBe(201)
    const { bills } = await ingested()
    expect(bills).toHaveLength(1)
    expect(bills[0]!.id).toMatch(/^upload-[0-9a-f]{16}$/)
  })

  it('delete their file from the bucket with the bill', async () => {
    expect((await upload(billQuery, pdf)).status).toBe(201)
    expect(bucket.keys.size).toBe(1)
    const { bills } = await ingested()
    const response = await callSignedIn(`/api/bills/${bills[0]!.id}`, { method: 'DELETE' })
    expect(response.status).toBe(200)
    expect(bucket.keys.size).toBe(0)
  })
})

// The review's rules for which figure wins, run through the real Worker and the merge the app does.
import { beforeEach, describe, expect, it } from 'vitest'
import { mergeReadings } from '../src/domain/ingest.ts'
import type { Readings } from '../src/domain/types.ts'
import { clearAccessKeyCache } from './access.ts'
import { handle, type Env } from './index.ts'
import { AUDIENCE, NOW_SECONDS, TEAM_DOMAIN, createSigningKey, requestWith, signToken, type SigningKey } from './test-support/access-tokens.ts'
import { createMemoryBucket, createMemoryDatabase, type MemoryBucket, type MemoryDatabase } from './test-support/store.ts'

const HOST = 'https://sparky.example.invalid'
const HEADER = 'Time Bucket (Etc/GMT-10),Emporia-Mains_A (kWhs),Emporia-Circuit_1 (kWhs),Emporia-Circuit_2 (kWhs),Emporia-Circuit_3 (kWhs)'
// 10:00 at UTC+10 is 00:00 UTC.
const HOUR = Date.parse('2026-12-27T00:00:00Z') / 1000
const EMPTY: Readings = { t: [], dur: [], kwh: { rest: [], c1: [], c2: [], c3: [] } }

const time = (epoch: number): string => {
  const local = new Date((epoch + 36_000) * 1000).toISOString()
  return `${local.slice(5, 7)}/${local.slice(8, 10)}/${local.slice(0, 4)} ${local.slice(11, 19)}`
}
/** A CSV with the same value on every channel, one row per entry from `start`. */
const csv = (start: number, step: number, values: number[]): string =>
  [HEADER, ...values.map((value, index) => `${time(start + index * step)},${value},${value},${value},${value}`)].join('\n')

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
const call = async (url: string, init?: RequestInit) =>
  handle(requestWith(await signToken(key), `${HOST}${url}`, init), env(), { fetchKeys: async () => [key.publicJwk], now: () => NOW_SECONDS * 1000 })
const send = async (resolution: '15MIN' | '1H', body: string) => {
  const response = await call(`/api/uploads?kind=emporia&name=export.csv&resolution=${resolution}`, { method: 'POST', body })
  expect(response.status).toBeLessThan(300)
}
const post = (at: number, kwh: number) =>
  call('/api/readings', { method: 'POST', body: JSON.stringify({ channel: 'rest', at: new Date(at * 1000).toISOString(), kwh }) })
const shown = async (seed: Readings = EMPTY): Promise<Readings> =>
  mergeReadings(seed, (await (await call('/api/ingested')).json()).readings)
const hourTotal = (data: Readings, hour = HOUR, channel: 'rest' | 'c1' = 'rest'): number =>
  data.t.reduce((sum, at, index) => (at >= hour && at < hour + 3600 ? sum + data.kwh[channel][index]! : sum), 0)

beforeEach(async () => {
  clearAccessKeyCache()
  key ??= await createSigningKey()
  database = createMemoryDatabase()
  bucket = createMemoryBucket()
})

describe('two exports that end at the same time', () => {
  it('lets the higher figure win on a part-finished last hour, in either order', async () => {
    await send('1H', csv(HOUR, 3600, [4, 1]))
    await send('1H', csv(HOUR, 3600, [4, 4]))
    expect(hourTotal(await shown(), HOUR + 3600)).toBeCloseTo(4)
    await send('1H', csv(HOUR, 3600, [4, 1]))
    expect(hourTotal(await shown(), HOUR + 3600)).toBeCloseTo(4)
  })

  it('lets the later upload correct a complete hour, and a file sent again counts as later', async () => {
    await send('1H', csv(HOUR, 3600, [1, 1]))
    await send('1H', csv(HOUR, 3600, [2, 2]))
    expect(hourTotal(await shown())).toBeCloseTo(2)
    await send('1H', csv(HOUR, 3600, [1, 1]))
    expect(hourTotal(await shown())).toBeCloseTo(1)
  })
})

describe('a complete hour is not lowered by a part-finished quarter', () => {
  const quarters = csv(HOUR, 900, [1, 1, 1, 0.3])

  it('keeps a seed hour of 4 under an export that stops part way', async () => {
    const seed: Readings = { t: [HOUR, HOUR + 3600], dur: [3600, 3600], kwh: { rest: [4, 4], c1: [4, 4], c2: [4, 4], c3: [4, 4] } }
    await send('15MIN', quarters)
    expect(hourTotal(await shown(seed))).toBeCloseTo(4)
  })

  it('keeps a stored hour of 4', async () => {
    await send('1H', csv(HOUR - 3600, 3600, [4, 4]))
    await send('15MIN', quarters)
    expect(hourTotal(await shown())).toBeCloseTo(4)
  })
})

describe('every order of three exports and a post on one hour', () => {
  const steps: Record<string, () => Promise<unknown>> = {
    complete: () => send('15MIN', csv(HOUR, 900, [1, 1, 1, 1, 1])),
    partFinished: () => send('15MIN', csv(HOUR, 900, [1, 1, 1, 0.3])),
    corrected: () => send('15MIN', csv(HOUR, 900, [2, 2, 2, 2, 2, 2])),
    post: () => post(HOUR + 900, 9),
  }
  const orders = (names: string[]): string[][] =>
    names.length <= 1 ? [names] : names.flatMap((name) => orders(names.filter((other) => other !== name)).map((rest) => [name, ...rest]))

  it.each(orders(Object.keys(steps)).map((order) => [order.join(', '), order] as const))('%s', async (_label, order) => {
    for (const name of order) await steps[name]!()
    const data = await shown()
    // The corrected export ends last, so its complete quarters beat the earlier files and the earlier post.
    expect(hourTotal(data, HOUR, 'rest')).toBeCloseTo(8)
    expect(hourTotal(data, HOUR, 'c1')).toBeCloseTo(8)
  })
})

describe('posted readings', () => {
  it('can be corrected by a later export', async () => {
    expect((await post(HOUR, 9)).status).toBe(201)
    await send('15MIN', csv(HOUR, 900, [1, 1, 1, 1, 1]))
    expect(hourTotal(await shown())).toBeCloseTo(4)
  })

  it('says so when a later export already holds the instant', async () => {
    await send('15MIN', csv(HOUR, 900, [1, 1, 1, 1, 1]))
    const response = await post(HOUR, 9)
    expect(response.status).toBe(409)
    expect((await response.json()).detail).toMatch(/newer/)
  })

  it('does not make GET count an hour short when one quarter is posted into it', async () => {
    await send('1H', csv(HOUR - 3600, 3600, [4, 4, 4]))
    await post(HOUR, 1)
    const read = await (await call('/api/readings?channel=rest&from=2026-12-27T00:00:00Z&to=2026-12-27T01:00:00Z')).json()
    expect((read.readings as Array<{ kwh: number }>).reduce((sum, row) => sum + row.kwh, 0)).toBeCloseTo(4)
  })
})

describe('bills', () => {
  const query = (extra = '', amount = 100) => `/api/uploads?kind=bill&name=bill.pdf&start=2026-11-01&end=2026-11-30&amount_cents=${amount}${extra}`
  const sendBill = (extra = '', amount = 100) => call(query(extra, amount), { method: 'POST', body: '%PDF-invented' })
  const bills = async () => (await (await call('/api/ingested')).json()).bills as Array<Record<string, unknown>>

  it('stores the billed kWh and its lines when they are typed in', async () => {
    expect((await sendBill('&kwh=300&peak_kwh=200&off_peak_kwh=60&general_kwh=40')).status).toBe(201)
    expect(await bills()).toEqual([expect.objectContaining({ kwh: 300, peak_kwh: 200, off_peak_kwh: 60, general_kwh: 40 })])
  })

  it('leaves the billed kWh empty when none is typed in', async () => {
    expect((await sendBill()).status).toBe(201)
    expect(await bills()).toEqual([expect.objectContaining({ kwh: null, peak_kwh: null })])
  })

  it('refuses lines that do not add up to the total, and a kWh that is not a number', async () => {
    const mismatch = await sendBill('&kwh=300&peak_kwh=200')
    expect(mismatch.status).toBe(400)
    expect((await mismatch.json()).detail).toMatch(/add up/)
    expect((await sendBill('&kwh=lots')).status).toBe(400)
    expect(await bills()).toEqual([])
  })

  it('replaces the bill already held for the same period, and its file', async () => {
    await sendBill()
    expect((await sendBill('&kwh=300', 200)).status).toBe(201)
    expect(await bills()).toEqual([expect.objectContaining({ amount_cents: 200, kwh: 300 })])
    expect(bucket.keys.size).toBe(1)
    // The first one sent again is a later upload, so it takes the period back.
    expect((await sendBill()).status).toBeLessThan(300)
    expect(await bills()).toEqual([expect.objectContaining({ amount_cents: 100 })])
    expect(bucket.keys.size).toBe(1)
  })

  it('answers in plain words when the file cannot be deleted, and keeps the bill', async () => {
    await sendBill()
    bucket.delete = async () => {
      throw new Error('forced')
    }
    const [bill] = await bills()
    const response = await call(`/api/bills/${bill!.id as string}`, { method: 'DELETE' })
    expect(response.status).toBe(502)
    expect((await response.json()).detail).toMatch(/try again/i)
    expect(await bills()).toHaveLength(1)
  })
})

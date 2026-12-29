// Re-sent bills, stored-bill overlaps and part-finished hours, through the real Worker.
import { beforeEach, describe, expect, it } from 'vitest'
import { clearAccessKeyCache } from './access.ts'
import { handle, type Env } from './index.ts'
import { AUDIENCE, NOW_SECONDS, TEAM_DOMAIN, createSigningKey, requestWith, signToken, type SigningKey } from './test-support/access-tokens.ts'
import { createMemoryBucket, createMemoryDatabase, type MemoryBucket, type MemoryDatabase } from './test-support/store.ts'

const HOST = 'https://sparky.example.invalid'
const PDF = '%PDF-1.4 invented'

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

const sendBill = (extra = '', { start = '2026-10-01', end = '2026-10-29', file = PDF, amount = 100 } = {}) =>
  call(`/api/uploads?kind=bill&name=bill.pdf&start=${start}&end=${end}&amount_cents=${amount}${extra}`, { method: 'POST', body: file })

const bills = () =>
  database.raw.prepare('select id, period_start, period_end, kwh, peak_kwh, off_peak_kwh, general_kwh from bills order by period_start').all() as Array<
    Record<string, unknown>
  >
const files = () => [...bucket.keys.keys()].filter((name) => name.startsWith('uploads/'))

const storeDataset = (periods: Array<[string, string]>) =>
  bucket.put('seed/dataset.json', new TextEncoder().encode(JSON.stringify({ bills: periods.map(([start, end]) => ({ start, end })) })).buffer as ArrayBuffer)

beforeEach(async () => {
  clearAccessKeyCache()
  key ??= await createSigningKey()
  database = createMemoryDatabase()
  bucket = createMemoryBucket()
})

describe('1: a re-sent form keeps the held figures', () => {
  it('keeps the total when the blank form is sent twice', async () => {
    await sendBill('&kwh=1000')
    await sendBill()
    const again = await sendBill()
    expect(await again.json()).toMatchObject({ duplicate: true })
    expect(bills()).toEqual([expect.objectContaining({ kwh: 1000 })])
  })

  it('keeps the total when a lines-only form is sent twice', async () => {
    await sendBill('&kwh=1000')
    await sendBill('&peak_kwh=600&off_peak_kwh=400')
    await sendBill('&peak_kwh=600&off_peak_kwh=400')
    expect(bills()).toEqual([expect.objectContaining({ kwh: 1000, peak_kwh: 600, off_peak_kwh: 400 })])
  })

  const versions = {
    total: '&kwh=1000',
    lines: '&peak_kwh=600&off_peak_kwh=400',
    both: '&kwh=1000&peak_kwh=600&off_peak_kwh=400',
    blank: '',
    peak: '&peak_kwh=600',
    offPeak: '&off_peak_kwh=400',
  }
  type Name = keyof typeof versions
  const sequences = (length: number, from: Name[]): Name[][] =>
    length === 0 ? [[]] : from.flatMap((name) => sequences(length - 1, from.filter((other) => other !== name)).map((rest) => [name, ...rest]))
  const orders = (names: Name[]) => [...sequences(2, names), ...sequences(3, names)]
  // One line alone does not add up to the total, so single lines mix only with each other and the blank form.
  const all = [...orders(['total', 'lines', 'both', 'blank']), ...orders(['peak', 'offPeak', 'lines', 'blank'])]

  it.each(all.map((order) => [order.join(', '), order] as const))('%s, twice each', async (_label, order) => {
    const carried = new URLSearchParams(order.map((name) => versions[name]).join('').slice(1))
    for (const round of [[...order, ...order], order.flatMap((name) => [name, name])]) {
      database = createMemoryDatabase()
      bucket = createMemoryBucket()
      for (const name of round) expect((await sendBill(versions[name])).status).toBeLessThan(300)
      expect(bills()).toHaveLength(1)
      for (const [field, value] of carried) expect(bills()[0]![field]).toBe(Number(value))
      expect(files()).toHaveLength(1)
    }
  })
})

describe('2: the stored bills count in the overlap check', () => {
  beforeEach(() => storeDataset([['2026-08-01', '2026-09-30'], ['2026-10-01', '2026-10-29']]))

  it('refuses a wrong start year on the latest bill, and stores nothing', async () => {
    const response = await sendBill('', { start: '2025-10-01' })
    expect(response.status).toBe(409)
    const { detail } = await response.json()
    expect(detail).toMatch(/Check the start and end dates/)
    expect(detail).not.toMatch(/remove that bill/i)
    expect(bills()).toEqual([])
    expect(files()).toEqual([])
  })

  it('takes a bill for exactly a stored period, and one that shares no day', async () => {
    expect((await sendBill()).status).toBe(201)
    expect((await sendBill('', { start: '2026-11-01', end: '2026-11-30' })).status).toBe(201)
  })

  it('refuses the bill when the stored bills cannot be read', async () => {
    bucket.get = async () => {
      throw new Error('forced')
    }
    const response = await sendBill()
    expect(response.status).toBe(500)
    expect(bills()).toEqual([])
  })
})

describe('3: sending a bill again restores its file', () => {
  it('writes the file on the duplicate path', async () => {
    await sendBill()
    bucket.keys.clear()
    const again = await sendBill()
    expect(again.status).toBe(200)
    expect(files()).toHaveLength(1)
  })
})

describe('4: a part-finished hour is only a lower bound', () => {
  const post = (kwh: number) =>
    call('/api/readings', { method: 'POST', body: JSON.stringify({ channel: 'rest', at: '2026-12-27T00:15:00Z', kwh }) })
  const hour = (partial: number) =>
    database.raw
      .prepare(
        "INSERT INTO readings (channel, at, kwh, seconds, source_sha, source_end, source_partial, source_total) VALUES ('rest', '2026-12-27T00:00:00.000Z', 0.2, 3600, 'x', '2026-12-27T01:00:00.000Z', ?, 0.2)",
      )
      .run(partial)

  it('takes a reading above a part-finished hour', async () => {
    hour(1)
    expect((await post(0.5)).status).toBe(201)
  })

  it('still refuses one above a complete hour', async () => {
    hour(0)
    expect((await post(0.5)).status).toBe(409)
  })
})

describe('5: the insert itself refuses an overlap', () => {
  it('refuses a bill that an overlapping one beat to the database after the check', async () => {
    const batch = database.batch
    database.batch = async (statements) => {
      database.batch = batch
      database.raw.exec("insert into bills (id, period_start, period_end, amount_cents) values ('upload-winner', '2026-10-15', '2026-11-13', 1)")
      return batch(statements)
    }
    const response = await sendBill()
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ error: 'bill_overlaps' })
    expect(bills().map((bill) => bill.id)).toEqual(['upload-winner'])
    expect(database.raw.prepare('select * from uploads').all()).toEqual([])
    expect(files()).toEqual([])
  })

  it('keeps the figures of a version that landed after the check', async () => {
    const batch = database.batch
    database.batch = async (statements) => {
      database.batch = batch
      database.raw.exec("insert into bills (id, period_start, period_end, amount_cents, kwh) values ('upload-winner', '2026-10-01', '2026-10-29', 1, 1000)")
      return batch(statements)
    }
    expect((await sendBill()).status).toBe(201)
    expect(bills()).toEqual([expect.objectContaining({ kwh: 1000 })])
  })
})

describe('smaller faults', () => {
  it('says what to type when a single line is refused against a held total, and typing it all works', async () => {
    await sendBill('&kwh=1000')
    const single = await sendBill('&peak_kwh=600')
    expect(single.status).toBe(400)
    expect((await single.json()).detail).toMatch(/Type every figure/)
    expect((await sendBill('&kwh=1000&peak_kwh=600&off_peak_kwh=400')).status).toBe(201)
  })

  it('says to check the dates before removing the held bill', async () => {
    await sendBill()
    const { detail } = await (await sendBill('', { end: '2026-11-13' })).json()
    expect(detail).toMatch(/Check the start and end dates.*remove/s)
  })

  it('refuses a general line added to held peak and off-peak with no total, and takes it with one', async () => {
    await sendBill('&peak_kwh=600&off_peak_kwh=400')
    const doubled = await sendBill('&general_kwh=1000')
    expect(doubled.status).toBe(400)
    expect((await doubled.json()).detail).toMatch(/total kWh together with every line/)
    expect(bills()).toEqual([expect.objectContaining({ general_kwh: null })])
    expect((await sendBill('&kwh=2000&peak_kwh=600&off_peak_kwh=400&general_kwh=1000')).status).toBe(201)
  })

  it('refuses peak added to a held general line with no total', async () => {
    await sendBill('&general_kwh=1000')
    expect((await sendBill('&peak_kwh=600')).status).toBe(400)
  })

  it('refuses lines that are all 0', async () => {
    const response = await sendBill('&peak_kwh=0&off_peak_kwh=0')
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: 'bad_bill_kwh' })
    expect(bills()).toEqual([])
  })
})

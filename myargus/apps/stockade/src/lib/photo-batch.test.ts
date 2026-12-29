import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { calledWith, queriesFor, resetSupabase, respond, storage, type Query } from '../test/supabaseFake'

vi.mock('./supabase', async () => (await import('../test/supabaseFake')).supabaseModule)

import { getPrimaryAttachment } from './shared'

// Remembered URLs outlive a test, so every test gets its own storage paths.
let run = 0
const pathOf = (type: string, id: string) => `${run}/${type}s/${id}.jpg`
let paths: (type: string, id: string) => string
let signings: number

function rows(query: Query) {
  const type = query.calls.find(c => c.method === 'eq' && c.args[0] === 'entity_type')!.args[1] as string
  const ids = calledWith(query, 'in')![1] as string[]
  return { data: ids.map(id => ({ entity_id: id, storage_path: paths(type, id) })), error: null }
}

function sign(signed: string[]) {
  signings += 1
  return Promise.resolve({
    data: signed.map(path => ({ path, signedUrl: `https://signed/${signings}/${path}`, error: null })),
    error: null,
  })
}

const ids = (count: number) => Array.from({ length: count }, (_, i) => `i-${i}`)
const loadAll = (wanted: string[]) => Promise.all(wanted.map(id => getPrimaryAttachment('item', id)))

beforeEach(() => {
  run += 1
  signings = 0
  paths = pathOf
  resetSupabase()
  respond('attachments', rows)
  storage.createSignedUrls.mockImplementation(sign)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('getPrimaryAttachment batching', () => {
  it('makes one query and one signing request for 50 photos asked for in one tick', async () => {
    const urls = await loadAll(ids(50))

    expect(queriesFor('attachments')).toHaveLength(1)
    expect(storage.createSignedUrls).toHaveBeenCalledTimes(1)
    expect(storage.createSignedUrls.mock.calls[0][1]).toBe(3600)
    expect(urls).toEqual(ids(50).map(id => `https://signed/1/${pathOf('item', id)}`))
  })

  it('splits 150 ids into two queries of at most 100', async () => {
    const urls = await loadAll(ids(150))

    expect(queriesFor('attachments').map(q => (calledWith(q, 'in')![1] as string[]).length)).toEqual([100, 50])
    expect(storage.createSignedUrls).toHaveBeenCalledTimes(2)
    expect(urls.every(Boolean)).toBe(true)
  })

  it('asks for a repeated id once and answers every caller', async () => {
    const [first, second] = await loadAll(['i-1', 'i-1'])

    expect(calledWith(queriesFor('attachments')[0], 'in')).toEqual(['entity_id', ['i-1']])
    expect(second).toBe(first)
  })

  it('does not mix items and products', async () => {
    const [item, product] = await Promise.all([
      getPrimaryAttachment('item', 'same'),
      getPrimaryAttachment('product', 'same'),
    ])

    expect(queriesFor('attachments')).toHaveLength(2)
    expect(item).toContain('/items/same.jpg')
    expect(product).toContain('/products/same.jpg')
  })

  it('reuses a signed URL for 50 minutes, then signs again', async () => {
    vi.useFakeTimers()
    const first = await loadAll(ids(3))
    vi.advanceTimersByTime(50 * 60_000 - 1)

    expect(await loadAll(ids(3))).toEqual(first)
    expect(storage.createSignedUrls).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(1)
    expect((await loadAll(ids(3)))[0]).toBe(`https://signed/2/${pathOf('item', 'i-0')}`)
  })

  it('signs only the paths it does not remember', async () => {
    await loadAll(['a'])
    await loadAll(['a', 'b'])

    expect(storage.createSignedUrls.mock.calls[1][0]).toEqual([pathOf('item', 'b')])
  })

  it('shows a replaced photo', async () => {
    await loadAll(['i-1'])
    paths = (type, id) => `${pathOf(type, id)}.new`

    expect(await getPrimaryAttachment('item', 'i-1')).toBe(`https://signed/2/${pathOf('item', 'i-1')}.new`)
  })

  it('answers null for an id with no row', async () => {
    respond('attachments', { data: [], error: null })

    expect(await loadAll(['a', 'b'])).toEqual([null, null])
    expect(storage.createSignedUrls).not.toHaveBeenCalled()
  })

  it('answers null when the query fails', async () => {
    respond('attachments', { data: null, error: { message: 'JWT expired' } })

    expect(await loadAll(['a', 'b'])).toEqual([null, null])
  })

  it('answers null for a path that failed to sign, and tries it again next time', async () => {
    storage.createSignedUrls.mockImplementationOnce(async (signed: string[]) => ({
      data: signed.map((path, i) => ({ path, signedUrl: i ? `https://signed/${path}` : null, error: i ? null : 'Object not found' })),
      error: null,
    }))
    expect(await loadAll(['a', 'b'])).toEqual([null, `https://signed/${pathOf('item', 'b')}`])

    expect(await getPrimaryAttachment('item', 'a')).toBe(`https://signed/1/${pathOf('item', 'a')}`)
  })

  it('answers null when the signing request fails, and tries again next time', async () => {
    storage.createSignedUrls.mockResolvedValueOnce({ data: null, error: { message: 'Gateway timeout' } })

    expect(await loadAll(['a'])).toEqual([null])
    expect(await getPrimaryAttachment('item', 'a')).toBe(`https://signed/1/${pathOf('item', 'a')}`)
  })

  it('rejects every caller when a request throws', async () => {
    storage.createSignedUrls.mockRejectedValueOnce(new Error('offline'))

    const results = await Promise.allSettled([getPrimaryAttachment('item', 'a'), getPrimaryAttachment('item', 'b')])

    expect(results.map(r => r.status)).toEqual(['rejected', 'rejected'])
  })
})

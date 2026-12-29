import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Category, Location } from './types'

// Characterization tests: pin how photos reach the `attachments` bucket
// and table, and the location/category helpers the forms build on.

interface Call {
  method: string
  args: unknown[]
}

// A chainable query-builder fake: every call is recorded, and awaiting the
// chain resolves to whatever the test queued for that table.
function createQuery(result: unknown) {
  const calls: Call[] = []
  const query: Record<string, unknown> = {}
  for (const method of ['select', 'order', 'eq', 'in']) {
    query[method] = (...args: unknown[]) => {
      calls.push({ method, args })
      return query
    }
  }
  query.then = (resolve: (value: unknown) => void) => resolve(result)
  return { query, calls }
}

let tableResults: Record<string, unknown>
let tableCalls: Record<string, Call[]>
const upload = vi.fn()
const createSignedUrls = vi.fn()
const rpc = vi.fn()
const getUser = vi.fn()
const storageFrom = vi.fn((_bucket: string) => ({ upload, createSignedUrls }))

vi.mock('./supabase', () => ({
  supabase: {
    from: (table: string) => {
      const { query, calls } = createQuery(tableResults[table] ?? { data: null, error: null })
      tableCalls[table] = calls
      return query
    },
    rpc: (...args: unknown[]) => rpc(...args),
    auth: { getUser: () => getUser() },
    storage: { from: (bucket: string) => storageFrom(bucket) },
  },
}))

import {
  buildLocationTree,
  categoriesFor,
  currentUserId,
  fetchCategories,
  fetchLocations,
  getPrimaryAttachment,
  indentLabel,
  locationSubtreeIds,
  saveAttachment,
  uploadPhoto,
} from './shared'

function location(id: string, name: string, parentId: string | null = null): Location {
  return { id, user_id: 'user-1', name, parent_id: parentId, icon: null, created_at: '2026-01-01' }
}

function category(id: string, type: Category['type']): Category {
  return { id, user_id: 'user-1', name: id, type, created_at: '2026-01-01' }
}

beforeEach(() => {
  tableResults = {}
  tableCalls = {}
  upload.mockReset()
  rpc.mockReset().mockResolvedValue({ data: null, error: null })
  createSignedUrls.mockReset()
  storageFrom.mockClear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('uploadPhoto', () => {
  it('uploads under <user>/<entity>s/<id>/<timestamp>.<ext> in the attachments bucket, without upserting, so no storage UPDATE policy is needed', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_700_000_000_000)
    upload.mockResolvedValue({ data: {}, error: null })
    const file = new File(['x'], 'receipt.scan.png', { type: 'image/png' })

    const path = await uploadPhoto(file, 'user-1', 'item', 'item-9')

    expect(path).toBe('user-1/items/item-9/1700000000000.png')
    expect(storageFrom).toHaveBeenCalledWith('attachments')
    expect(upload).toHaveBeenCalledWith('user-1/items/item-9/1700000000000.png', file, { upsert: false })
  })

  it('uses the whole name as the extension when the file has no dot', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(5)
    upload.mockResolvedValue({ data: {}, error: null })

    const path = await uploadPhoto(new File(['x'], 'photo'), 'user-1', 'product', 'p-1')

    expect(path).toBe('user-1/products/p-1/5.photo')
  })

  it('throws the storage error message so the caller can report it', async () => {
    upload.mockResolvedValue({ data: null, error: { message: 'Payload too large' } })

    await expect(uploadPhoto(new File(['x'], 'a.jpg'), 'user-1', 'item', 'item-1'))
      .rejects.toThrow('Payload too large')
  })

  it('throws without touching storage when there is no user id', async () => {
    await expect(uploadPhoto(new File(['x'], 'a.jpg'), '', 'item', 'item-1'))
      .rejects.toThrow('Not signed in')
    expect(upload).not.toHaveBeenCalled()
  })
})

describe('currentUserId', () => {
  it('returns the signed-in user id, sent as user_id on inserts', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'user-1' } } })
    expect(await currentUserId()).toBe('user-1')
  })

  it('returns null when signed out', async () => {
    getUser.mockResolvedValue({ data: { user: null } })
    expect(await currentUserId()).toBeNull()
  })
})

describe('saveAttachment', () => {
  it('sets the primary attachment through the RPC: a partial index cannot be an onConflict target', async () => {
    await saveAttachment('product', 'p-1', 'user-1/products/p-1/1.jpg')

    expect(rpc).toHaveBeenCalledWith('set_primary_attachment', {
      p_entity_type: 'product',
      p_entity_id: 'p-1',
      p_storage_path: 'user-1/products/p-1/1.jpg',
    })
    expect(tableCalls.attachments).toBeUndefined()
  })

  it('throws the database error message instead of dropping it', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'new row violates row-level security policy' } })

    await expect(saveAttachment('item', 'i-1', 'user-1/items/i-1/1.jpg'))
      .rejects.toThrow('new row violates row-level security policy')
  })
})

describe('getPrimaryAttachment', () => {
  it('looks up the primary row for the entity and returns its signed URL', async () => {
    const path = 'user-1/items/i-1/1.jpg'
    tableResults.attachments = { data: [{ entity_id: 'i-1', storage_path: path }], error: null }
    createSignedUrls.mockResolvedValue({ data: [{ path, signedUrl: 'https://signed/i-1', error: null }], error: null })

    expect(await getPrimaryAttachment('item', 'i-1')).toBe('https://signed/i-1')
    expect(tableCalls.attachments).toEqual([
      { method: 'select', args: ['entity_id, storage_path'] },
      { method: 'eq', args: ['entity_type', 'item'] },
      { method: 'eq', args: ['is_primary', true] },
      { method: 'in', args: ['entity_id', ['i-1']] },
    ])
    expect(storageFrom).toHaveBeenCalledWith('attachments')
    expect(createSignedUrls).toHaveBeenCalledWith([path], 3600)
  })

  it('returns null without signing when the entity has no photo', async () => {
    tableResults.attachments = { data: [], error: null }

    expect(await getPrimaryAttachment('item', 'i-1')).toBeNull()
    expect(createSignedUrls).not.toHaveBeenCalled()
  })
})

describe('fetchLocations and fetchCategories', () => {
  it('select every row ordered by name', async () => {
    const locations = [location('l1', 'Garage')]
    const categories = [category('c1', 'item')]
    tableResults.locations = { data: locations, error: null }
    tableResults.categories = { data: categories, error: null }

    expect(await fetchLocations()).toBe(locations)
    expect(await fetchCategories()).toBe(categories)
    for (const table of ['locations', 'categories']) {
      expect(tableCalls[table]).toEqual([
        { method: 'select', args: ['*'] },
        { method: 'order', args: ['name'] },
      ])
    }
  })

  it('return an empty list when the query yields no data', async () => {
    expect(await fetchLocations()).toEqual([])
    expect(await fetchCategories()).toEqual([])
  })
})

describe('categoriesFor', () => {
  it('keeps categories of the requested type and those marked both', () => {
    const all = [category('tools', 'item'), category('food', 'product'), category('misc', 'both')]

    expect(categoriesFor(all, 'item').map(c => c.id)).toEqual(['tools', 'misc'])
    expect(categoriesFor(all, 'product').map(c => c.id)).toEqual(['food', 'misc'])
  })
})

describe('buildLocationTree', () => {
  it('flattens depth-first with each node under its parent, keeping same-named rows distinct', () => {
    const tree = buildLocationTree([
      location('house', 'House'),
      location('shed', 'Shed'),
      location('kitchen', 'Kitchen', 'house'),
      location('drawer-k', 'Drawer', 'kitchen'),
      location('drawer-s', 'Drawer', 'shed'),
    ])

    expect(tree.map(n => [n.id, n.depth])).toEqual([
      ['house', 0],
      ['kitchen', 1],
      ['drawer-k', 2],
      ['shed', 0],
      ['drawer-s', 1],
    ])
  })

  it('lists a parent cycle from its first row, with everything hanging off it', () => {
    const tree = buildLocationTree([
      location('house', 'House', 'kitchen'),
      location('shed', 'Shed'),
      location('kitchen', 'Kitchen', 'house'),
      location('drawer', 'Drawer', 'kitchen'),
      location('loop', 'Loop', 'loop'),
    ])

    expect(tree.map(n => [n.id, n.depth])).toEqual([
      ['house', 0],
      ['kitchen', 1],
      ['drawer', 2],
      ['shed', 0],
      ['loop', 0],
    ])
  })

  it('drops rows whose parent is not in the list', () => {
    expect(buildLocationTree([location('orphan', 'Orphan', 'gone')])).toEqual([])
  })
})

describe('locationSubtreeIds', () => {
  const locations = [
    location('house', 'House'),
    location('kitchen', 'Kitchen', 'house'),
    location('drawer', 'Drawer', 'kitchen'),
    location('shed', 'Shed'),
  ]

  it('returns the location and every descendant', () => {
    expect(locationSubtreeIds(locations, 'house')).toEqual(new Set(['house', 'kitchen', 'drawer']))
    expect(locationSubtreeIds(locations, 'drawer')).toEqual(new Set(['drawer']))
  })

  it('stops at a cycle instead of looping', () => {
    const looped = [location('a', 'A', 'b'), location('b', 'B', 'a'), location('c', 'C')]

    expect(locationSubtreeIds(looped, 'a')).toEqual(new Set(['a', 'b']))
  })
})

describe('indentLabel', () => {
  it('leaves top-level names alone', () => {
    expect(indentLabel('House', 0)).toBe('House')
  })

  it('indents nested names with four non-breaking spaces per level', () => {
    expect(indentLabel('Drawer', 2)).toBe(' '.repeat(8) + '└ Drawer')
  })
})

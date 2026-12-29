import { beforeEach, describe, expect, it } from 'vitest'
import {
  QUICK_LINKS_KEY,
  QUICK_LINK_REMOVALS_KEY,
  addPendingRemoval,
  classifyQuickLinksError,
  dedupeQuickLinks,
  mergeQuickLinks,
  readLocalQuickLinks,
  readPendingRemovals,
  syncQuickLinks,
  writeLocalQuickLinks,
  type QuickLink,
} from './quick-links'
import { createFakeQuickLinksServer } from '../test/quick-links-server'

const USER = 'user-1'

beforeEach(() => {
  localStorage.clear()
})

function link(overrides: Partial<QuickLink> & Pick<QuickLink, 'id' | 'label' | 'href'>): QuickLink {
  return { ...overrides }
}

describe('local quick links cache', () => {
  it('reads an empty list when nothing is stored or the stored value is malformed', () => {
    localStorage.setItem(QUICK_LINKS_KEY, 'not json')
    expect(readLocalQuickLinks()).toEqual([])
    localStorage.setItem(QUICK_LINKS_KEY, JSON.stringify({ nope: true }))
    expect(readLocalQuickLinks()).toEqual([])
  })

  it('drops malformed entries and duplicates by href', () => {
    localStorage.setItem(
      QUICK_LINKS_KEY,
      JSON.stringify([
        { id: 'a', label: 'Grafana', href: 'https://grafana.example' },
        { id: 'b', label: 'Grafana copy', href: 'https://grafana.example' },
        { id: 'c', label: '  ', href: 'https://blank-label.example' },
        { id: 'd', label: 'Missing href' },
      ]),
    )
    expect(readLocalQuickLinks()).toEqual([{ id: 'a', label: 'Grafana', href: 'https://grafana.example' }])
  })

  it('writes and reads the same list', () => {
    const links = [link({ id: 'a', label: 'Docs', href: 'https://docs.example' })]
    writeLocalQuickLinks(links)
    expect(JSON.parse(localStorage.getItem(QUICK_LINKS_KEY)!)).toEqual(links)
    expect(readLocalQuickLinks()).toEqual(links)
  })

  it('keeps pending removals as ids', () => {
    addPendingRemoval('a')
    addPendingRemoval('a')
    addPendingRemoval('b')
    expect(readPendingRemovals()).toEqual(['a', 'b'])
    expect(JSON.parse(localStorage.getItem(QUICK_LINK_REMOVALS_KEY)!)).toEqual(['a', 'b'])
  })
})

describe('dedupeQuickLinks and mergeQuickLinks', () => {
  it('keeps the first link for a repeated href', () => {
    expect(
      dedupeQuickLinks([
        link({ id: 'a', label: 'Docs', href: 'https://docs.example' }),
        link({ id: 'b', label: 'Docs again', href: 'https://docs.example' }),
      ]),
    ).toEqual([{ id: 'a', label: 'Docs', href: 'https://docs.example' }])
  })

  it('keeps stored links first and appends only local links whose href is new', () => {
    const stored = [link({ id: 'server-1', label: 'Docs', href: 'https://docs.example' })]
    const local = [
      link({ id: 'local-1', label: 'Grafana', href: 'https://grafana.example' }),
      link({ id: 'local-2', label: 'Docs on this device', href: 'https://docs.example' }),
    ]
    expect(mergeQuickLinks(stored, local)).toEqual([
      { id: 'server-1', label: 'Docs', href: 'https://docs.example' },
      { id: 'local-1', label: 'Grafana', href: 'https://grafana.example' },
    ])
  })
})

describe('classifyQuickLinksError', () => {
  it('treats an unexposed schema or missing table as unavailable', () => {
    expect(classifyQuickLinksError({ code: 'PGRST106', message: 'Invalid schema: shell' }).kind).toBe('unavailable')
    expect(
      classifyQuickLinksError({ message: 'The schema must be one of the following: public, graphql_public' }).kind,
    ).toBe('unavailable')
    expect(
      classifyQuickLinksError({ code: 'PGRST205', message: "Could not find the table 'shell.quick_links'" }).kind,
    ).toBe('unavailable')
  })

  it('keeps every other failure as failed with its message', () => {
    expect(classifyQuickLinksError({ code: '42501', message: 'permission denied for table quick_links' })).toEqual({
      kind: 'failed',
      message: 'permission denied for table quick_links',
    })
  })
})

describe('syncQuickLinks', () => {
  it('pushes local links into an empty server list and caches the merged result', async () => {
    const server = createFakeQuickLinksServer(USER)
    const local = [
      link({ id: 'local-1', label: 'Grafana', href: 'https://grafana.example' }),
      link({ id: 'local-2', label: 'Docs', href: 'https://docs.example' }),
    ]
    writeLocalQuickLinks(local)

    const result = await syncQuickLinks(server.client, USER)

    expect(result).toEqual({ links: local, synced: true })
    expect(server.rows).toEqual([
      { ...local[0], user_id: USER, created_at: expect.any(String) },
      { ...local[1], user_id: USER, created_at: expect.any(String) },
    ])
    expect(readLocalQuickLinks()).toEqual(local)
  })

  it('merges a stored server list with a local list and drops duplicate hrefs', async () => {
    const server = createFakeQuickLinksServer(USER)
    server.rows.push(
      { id: 'server-1', user_id: USER, label: 'Docs', href: 'https://docs.example', created_at: '2026-11-01T00:00:00Z' },
      { id: 'server-2', user_id: USER, label: 'Plans', href: 'https://plans.example', created_at: '2026-11-01T00:01:00Z' },
    )
    writeLocalQuickLinks([
      link({ id: 'local-1', label: 'Docs copy', href: 'https://docs.example' }),
      link({ id: 'local-2', label: 'Grafana', href: 'https://grafana.example' }),
    ])

    const result = await syncQuickLinks(server.client, USER)

    expect(result).toEqual({
      links: [
        { id: 'server-1', label: 'Docs', href: 'https://docs.example' },
        { id: 'server-2', label: 'Plans', href: 'https://plans.example' },
        { id: 'local-2', label: 'Grafana', href: 'https://grafana.example' },
      ],
      synced: true,
    })
    expect(server.calls.upsert).toHaveLength(1)
    expect(server.calls.upsert[0]).toEqual([
      { id: 'local-2', user_id: USER, label: 'Grafana', href: 'https://grafana.example' },
    ])
    expect(readLocalQuickLinks()).toEqual(result.links)
  })

  it('syncs a link added on one device to a second device signed in as the same user', async () => {
    const server = createFakeQuickLinksServer(USER)

    // Device A adds Docs to its local cache, then syncs.
    const deviceA = new Map<string, string>()
    const storageA = memoryStorage(deviceA)
    writeLocalQuickLinks([link({ id: 'a-1', label: 'Docs', href: 'https://docs.example' })], storageA)
    await syncQuickLinks(server.client, USER, { storage: storageA })

    // Device B has nothing saved yet.
    const deviceB = new Map<string, string>()
    const storageB = memoryStorage(deviceB)
    const onB = await syncQuickLinks(server.client, USER, { storage: storageB })
    expect(onB.links).toEqual([{ id: 'a-1', label: 'Docs', href: 'https://docs.example' }])
    expect(readLocalQuickLinks(storageB)).toEqual(onB.links)

    // Device B adds Grafana; device A picks it up on its next sync.
    writeLocalQuickLinks([...onB.links, link({ id: 'b-1', label: 'Grafana', href: 'https://grafana.example' })], storageB)
    await syncQuickLinks(server.client, USER, { storage: storageB })
    const backOnA = await syncQuickLinks(server.client, USER, { storage: storageA })
    expect(backOnA.links).toEqual([
      { id: 'a-1', label: 'Docs', href: 'https://docs.example' },
      { id: 'b-1', label: 'Grafana', href: 'https://grafana.example' },
    ])
  })

  it('leaves the local list alone and skips the network when offline', async () => {
    const server = createFakeQuickLinksServer(USER)
    const local = [link({ id: 'local-1', label: 'Grafana', href: 'https://grafana.example' })]
    writeLocalQuickLinks(local)

    const result = await syncQuickLinks(server.client, USER, { online: false })

    expect(result).toEqual({ links: local, synced: false })
    expect(server.calls.select).toBe(0)
    expect(readLocalQuickLinks()).toEqual(local)
  })

  it('keeps local links and reports unavailable when the schema is not exposed yet', async () => {
    const server = createFakeQuickLinksServer(USER, {
      error: { code: 'PGRST106', message: 'Invalid schema: shell' },
    })
    const local = [link({ id: 'local-1', label: 'Grafana', href: 'https://grafana.example' })]
    writeLocalQuickLinks(local)

    const result = await syncQuickLinks(server.client, USER)

    expect(result).toEqual({
      links: local,
      synced: false,
      error: { kind: 'unavailable', message: 'Invalid schema: shell' },
    })
    expect(readLocalQuickLinks()).toEqual(local)
  })

  it('keeps local links and caches them when the insert fails', async () => {
    const server = createFakeQuickLinksServer(USER, {
      upsertError: { code: '42501', message: 'permission denied for table quick_links' },
    })
    const local = [link({ id: 'local-1', label: 'Grafana', href: 'https://grafana.example' })]
    writeLocalQuickLinks(local)

    const result = await syncQuickLinks(server.client, USER)

    expect(result).toEqual({
      links: local,
      synced: false,
      error: { kind: 'failed', message: 'permission denied for table quick_links' },
    })
    expect(readLocalQuickLinks()).toEqual(local)
  })

  it('deletes a pending removal from the server and clears the tombstone', async () => {
    const server = createFakeQuickLinksServer(USER)
    server.rows.push({
      id: 'server-1',
      user_id: USER,
      label: 'Grafana',
      href: 'https://grafana.example',
      created_at: '2026-11-01T00:00:00Z',
    })
    addPendingRemoval('server-1')

    const result = await syncQuickLinks(server.client, USER)

    expect(result).toEqual({ links: [], synced: true })
    expect(server.calls.delete).toEqual(['server-1'])
    expect(server.rows).toEqual([])
    expect(readPendingRemovals()).toEqual([])
  })

  it('keeps the tombstone when deleting fails', async () => {
    const server = createFakeQuickLinksServer(USER, {
      deleteError: { code: '500', message: 'connection timed out' },
    })
    addPendingRemoval('server-1')

    const result = await syncQuickLinks(server.client, USER)

    expect(result).toEqual({
      links: [],
      synced: false,
      error: { kind: 'failed', message: 'connection timed out' },
    })
    expect(readPendingRemovals()).toEqual(['server-1'])
  })
})

function memoryStorage(map: Map<string, string>) {
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value)
    },
    removeItem: (key: string) => {
      map.delete(key)
    },
  }
}

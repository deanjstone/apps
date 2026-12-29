import { describe, expect, it, vi } from 'vitest'
import {
  correctMemory,
  getBriefing,
  getLatestBriefing,
  listBriefings,
  readBriefingsApiUrl,
  readDigest,
  type Briefing,
} from './briefings'

const BASE = 'https://ops.example/api'

const briefing: Briefing = {
  date: '2026-10-22',
  ops: [{ section: 'prs', title: 'issue open', url: 'https://github.com/example-owner/private-repo/pull/1', detail: null }],
  news: '## AI news\n\n- something',
  memories: [{ memory_id: 'mem-1', title: 'Prefer pnpm', file: 'MEMORY/prefer-pnpm.md', state: 'pending' }],
  created_at: '2026-10-21T19:30:00.000Z',
  updated_at: '2026-10-21T19:30:00.000Z',
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

describe('readBriefingsApiUrl', () => {
  it('returns null when unset or blank', () => {
    expect(readBriefingsApiUrl(undefined)).toBeNull()
    expect(readBriefingsApiUrl('  ')).toBeNull()
  })

  it('returns null for a value that is not an http(s) URL', () => {
    expect(readBriefingsApiUrl('ops.example.invalid/api')).toBeNull()
    expect(readBriefingsApiUrl('ftp://ops.example.invalid')).toBeNull()
  })

  it('trims whitespace and trailing slashes', () => {
    expect(readBriefingsApiUrl(' https://ops.example.invalid/api/ ')).toBe('https://ops.example.invalid/api')
  })
})

describe('listBriefings', () => {
  it('GETs /briefings with the Access cookie and returns the summaries', async () => {
    const summaries = [
      { date: '2026-10-22', ops: 4, memories: 2, pending_reviews: 2, created_at: 'a', updated_at: 'b' },
    ]
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(200, { briefings: summaries }))

    const result = await listBriefings(BASE, fetchImpl)

    expect(result).toEqual({ ok: true, data: summaries })
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe(`${BASE}/briefings`)
    expect(init).toMatchObject({ credentials: 'include', redirect: 'manual' })
  })

  it('reports a body without a briefings array as invalid', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(200, { nope: true }))

    const result = await listBriefings(BASE, fetchImpl)

    expect(result).toMatchObject({ ok: false, error: { kind: 'invalid' } })
  })
})

describe('getBriefing and getLatestBriefing', () => {
  it('GETs a day by date', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(200, briefing))

    expect(await getBriefing(BASE, '2026-10-22', fetchImpl)).toEqual({ ok: true, data: briefing })
    expect(fetchImpl.mock.calls[0][0]).toBe(`${BASE}/briefings/2026-10-22`)
  })

  it('GETs /briefings/latest', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(200, briefing))

    expect(await getLatestBriefing(BASE, fetchImpl)).toEqual({ ok: true, data: briefing })
    expect(fetchImpl.mock.calls[0][0]).toBe(`${BASE}/briefings/latest`)
  })

  it('maps a 404 to not-found', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(404, { error: 'not found' }))

    expect(await getBriefing(BASE, '2026-10-01', fetchImpl)).toMatchObject({ ok: false, error: { kind: 'not-found' } })
  })

  it('reports a briefing missing its arrays as invalid', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(200, { date: '2026-10-22', news: 'x' }))

    expect(await getBriefing(BASE, '2026-10-22', fetchImpl)).toMatchObject({ ok: false, error: { kind: 'invalid' } })
  })
})

describe('correctMemory', () => {
  const correction = {
    id: '01M5G6T0DT23QP0Z71P37KEGWH',
    briefing_date: '2026-10-22',
    memory_id: 'mem-1',
    title: 'Prefer pnpm',
    file: 'MEMORY/prefer-pnpm.md',
    action: 'delete',
    text: null,
    device: 'pwa',
    created_at: '2026-10-22T00:00:00.000Z',
    applied_at: null,
  }

  it('POSTs the decision to the briefing day as JSON', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(201, correction))

    const result = await correctMemory(BASE, '2026-10-22', { memory_id: 'mem-1', action: 'delete' }, fetchImpl)

    expect(result).toEqual({ ok: true, data: correction })
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe(`${BASE}/briefings/2026-10-22/corrections`)
    expect(init).toMatchObject({ method: 'POST', credentials: 'include', redirect: 'manual' })
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(JSON.parse(init.body as string)).toEqual({ memory_id: 'mem-1', action: 'delete' })
  })

  it('sends the replacement text with an edit', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(201, { ...correction, action: 'edit', text: 'new' }))

    await correctMemory(BASE, '2026-10-22', { memory_id: 'mem-1', action: 'edit', text: 'new' }, fetchImpl)

    expect(JSON.parse(fetchImpl.mock.calls[0][1].body as string)).toEqual({ memory_id: 'mem-1', action: 'edit', text: 'new' })
  })

  it('surfaces the hub error text on a 400', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(400, { error: 'text is required' }))

    const result = await correctMemory(BASE, '2026-10-22', { memory_id: 'mem-1', action: 'edit', text: '' }, fetchImpl)

    expect(result).toEqual({ ok: false, error: { kind: 'rejected', message: 'text is required' } })
  })
})

describe('error mapping', () => {
  it('maps an Access redirect (opaque with redirect: manual) to unauthorised', async () => {
    const opaque = Object.defineProperty(new Response(null, { status: 200 }), 'type', { value: 'opaqueredirect' })
    const fetchImpl = vi.fn().mockResolvedValue(opaque)

    expect(await listBriefings(BASE, fetchImpl)).toMatchObject({ ok: false, error: { kind: 'unauthorised' } })
  })

  it.each([401, 403])('maps HTTP %i to unauthorised', async (status) => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(status, { error: 'access denied' }))

    expect(await listBriefings(BASE, fetchImpl)).toMatchObject({ ok: false, error: { kind: 'unauthorised' } })
  })

  it('maps a network failure to unreachable and names the API origin', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))

    const result = await listBriefings(BASE, fetchImpl)

    expect(result).toMatchObject({ ok: false, error: { kind: 'unreachable' } })
    expect(!result.ok && result.error.message).toContain('https://ops.example')
  })

  it('maps a 5xx to server', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(500, { error: 'internal error' }))

    expect(await listBriefings(BASE, fetchImpl)).toEqual({ ok: false, error: { kind: 'server', message: 'internal error' } })
  })

  it('maps a non-JSON error body to a generic server message', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('<html>', { status: 502 }))

    const result = await listBriefings(BASE, fetchImpl)

    expect(result).toMatchObject({ ok: false, error: { kind: 'server' } })
    expect(!result.ok && result.error.message).toContain('502')
  })
})

describe('the digest folded into a briefing', () => {
  const digest = {
    built_at: '2026-11-24T20:07:00Z',
    sections: [
      {
        kind: 'needs-you',
        items: [
          { title: 'Answer the BWS question', detail: 'Blocks 3 repos', url: null, group: 'BWS migration', done: false, action: { label: 'Reply', url: 'https://github.com/example-owner/private-repo/issues/1' } },
          { title: 42 },
        ],
      },
      { kind: 'something-new', items: [] },
      { nope: true },
    ],
  }

  it('reads the digest of a day, dropping what it cannot read', () => {
    expect(readDigest(digest)).toEqual({
      built_at: '2026-11-24T20:07:00Z',
      sections: [
        {
          kind: 'needs-you',
          items: [{ title: 'Answer the BWS question', detail: 'Blocks 3 repos', url: null, group: 'BWS migration', done: false, action: { label: 'Reply', url: 'https://github.com/example-owner/private-repo/issues/1' } }],
        },
        { kind: 'something-new', items: [] },
      ],
    })
  })

  it('has no digest when the field is missing, null or not a digest', () => {
    expect(readDigest(undefined)).toBeNull()
    expect(readDigest(null)).toBeNull()
    expect(readDigest({ built_at: 'x' })).toBeNull()
    expect(readDigest({ sections: [] })).toBeNull()
  })

  it('serves the digest with the latest briefing and none for a day without one', async () => {
    const withDigest = vi.fn().mockResolvedValue(jsonResponse(200, { ...briefing, digest }))
    const first = await getLatestBriefing(BASE, withDigest)
    expect(first.ok && first.data.digest?.sections.map((section) => section.kind)).toEqual(['needs-you', 'something-new'])

    const without = vi.fn().mockResolvedValue(jsonResponse(200, briefing))
    const second = await getBriefing(BASE, '2026-10-22', without)
    expect(second.ok && second.data.digest).toBeUndefined()
  })
})

// Pins the request/response contract of the cortex-export Edge Function from its
// consumers' side. The function lives in myargus (supabase/functions/cortex-export)
// and stays there when stockade moves to its own repo, so this test imports none of
// it: the fixtures below are written out by hand from the function's source
// (index.ts and snapshot.ts as of issue 484) and from the one consumer,
// scripts/cortex-export-pull.sh. If the function's contract changes on purpose,
// change these fixtures in the same push.
import { describe, expect, it } from 'vitest'

// supabase/functions/cortex-export/index.ts:21, 29 and 67-73; pull script lines 33-37.
const REQUEST = {
  method: 'GET',
  path: '/functions/v1/cortex-export',
  headers: {
    // Platform JWT for the functions gateway (the public anon key).
    authorization: 'Bearer <SUPABASE_ANON_KEY>',
    // index.ts:29. The inventory itself is gated on this separate secret.
    'x-cortex-export-token': '<CORTEX_EXPORT_TOKEN>',
  },
  body: null,
} as const

// index.ts:13-18 (jsonError) and the status branches at 21, 25-27, 29-31, 52-56.
const ERROR_RESPONSES = [
  { when: 'any method but GET', status: 405, body: { error: 'Method not allowed' } },
  {
    when: 'CORTEX_EXPORT_TOKEN or CORTEX_EXPORT_USER_ID unset',
    status: 500,
    body: { error: 'Missing CORTEX_EXPORT_TOKEN or CORTEX_EXPORT_USER_ID' },
  },
  { when: 'x-cortex-export-token missing or wrong', status: 401, body: { error: 'Unauthorized' } },
  { when: 'any of the four Supabase queries fails', status: 500, body: { error: 'Query failed' } },
] as const

// index.ts:67-73: 200, markdown body, the note's filename in Content-Disposition.
const SUCCESS_RESPONSE = {
  status: 200,
  headers: {
    'content-type': 'text/markdown; charset=utf-8',
    'content-disposition': 'attachment; filename="inventory-2026-W41.md"',
  },
  // The shape snapshot.ts:124-200 (renderInventorySnapshot) emits, for an inventory with one
  // low-stock product, one expiring product and one item. Section order is part of the contract.
  body: [
    '---',
    'type: inventory-snapshot',
    'source: stockade',
    'week: 2026-W41',
    'generated: 2026-10-07T09:30:00.000Z',
    'tags: [stockade, inventory]',
    '---',
    '',
    '# Stockade inventory — 2026-W41',
    '',
    '2 products · 1 items · 1 low stock',
    '',
    '## Low stock',
    '',
    '- Rice — 1 kg (min 2 kg) · Pantry',
    '',
    '## Expiring soon',
    '',
    '- Yoghurt — 2026-10-12',
    '',
    '## By location',
    '',
    '### Pantry',
    '',
    '| Product | Qty | Min | Expires | Category |',
    '| --- | --- | --- | --- | --- |',
    '| Rice | 1 kg | 2 kg |  |  |',
    '',
    '### Unassigned',
    '',
    '| Product | Qty | Min | Expires | Category |',
    '| --- | --- | --- | --- | --- |',
    '| Yoghurt | 1 |  | 2026-10-12 |  |',
    '',
    '| Item | Category | Serial | Warranty |',
    '| --- | --- | --- | --- |',
    '| Drill |  | SN-1 |  |',
    '',
  ].join('\n'),
} as const

// scripts/cortex-export-pull.sh:44-48 turns the header into a path inside the vault, so the
// function must emit exactly this shape.
const FILENAME_PATTERN = /^inventory-[0-9]{4}-W[0-9]{2}\.md$/

// The pull script's own extraction: `sed -E 's/.*filename="([^"]+)".*/\1/'`.
function filenameFromDisposition(disposition: string): string | null {
  const match = /filename="([^"]+)"/.exec(disposition)
  return match ? match[1] : null
}

describe('cortex-export request contract', () => {
  it('is a bodyless GET', () => {
    expect(REQUEST.method).toBe('GET')
    expect(REQUEST.body).toBeNull()
  })

  it('carries the gateway JWT as Authorization and the export secret as x-cortex-export-token', () => {
    expect(Object.keys(REQUEST.headers).sort()).toEqual(['authorization', 'x-cortex-export-token'])
    expect(REQUEST.headers.authorization).toMatch(/^Bearer /)
  })

  it('targets the cortex-export function path under /functions/v1', () => {
    expect(REQUEST.path).toBe('/functions/v1/cortex-export')
  })
})

describe('cortex-export error contract', () => {
  it('answers failures with a JSON { error } body and a 4xx or 5xx status', () => {
    for (const response of ERROR_RESPONSES) {
      expect(Object.keys(response.body)).toEqual(['error'])
      expect(response.body.error).not.toBe('')
      expect([401, 405, 500]).toContain(response.status)
    }
  })

  it('uses 405 for the wrong method, 401 for a bad token and 500 for server-side faults', () => {
    const statusByCause = Object.fromEntries(ERROR_RESPONSES.map(response => [response.when, response.status]))
    expect(statusByCause['any method but GET']).toBe(405)
    expect(statusByCause['x-cortex-export-token missing or wrong']).toBe(401)
    expect(statusByCause['any of the four Supabase queries fails']).toBe(500)
    expect(statusByCause['CORTEX_EXPORT_TOKEN or CORTEX_EXPORT_USER_ID unset']).toBe(500)
  })
})

describe('cortex-export success response contract', () => {
  it('is a 200 with a markdown content type', () => {
    expect(SUCCESS_RESPONSE.status).toBe(200)
    expect(SUCCESS_RESPONSE.headers['content-type']).toBe('text/markdown; charset=utf-8')
  })

  it('names the note by ISO week in Content-Disposition, in the shape the pull script accepts', () => {
    const filename = filenameFromDisposition(SUCCESS_RESPONSE.headers['content-disposition'])
    expect(filename).toMatch(FILENAME_PATTERN)
    expect(SUCCESS_RESPONSE.headers['content-disposition']).toMatch(/^attachment; /)
  })

  it('rejects filenames the pull script would refuse (path traversal, wrong week shape)', () => {
    for (const bad of ['../inventory-2026-W41.md', 'inventory-2026-W1.md', 'inventory-2026-W41.txt', 'x/inventory-2026-W41.md']) {
      expect(bad).not.toMatch(FILENAME_PATTERN)
    }
  })

  it('opens with frontmatter naming the note type, source, week, generation time and tags', () => {
    const lines = SUCCESS_RESPONSE.body.split('\n')
    expect(lines[0]).toBe('---')
    const closing = lines.indexOf('---', 1)
    expect(lines.slice(1, closing)).toEqual([
      'type: inventory-snapshot',
      'source: stockade',
      'week: 2026-W41',
      'generated: 2026-10-07T09:30:00.000Z',
      'tags: [stockade, inventory]',
    ])
  })

  it('agrees on the week between the filename, the frontmatter and the title', () => {
    const week = /inventory-(\d{4}-W\d{2})\.md/.exec(SUCCESS_RESPONSE.headers['content-disposition'])?.[1]
    expect(week).toBe('2026-W41')
    expect(SUCCESS_RESPONSE.body).toContain(`week: ${week}`)
    expect(SUCCESS_RESPONSE.body).toContain(`# Stockade inventory — ${week}`)
  })

  it('has the summary line, then Low stock, Expiring soon and By location sections in that order', () => {
    const body = SUCCESS_RESPONSE.body
    expect(body).toMatch(/^\d+ products · \d+ items · \d+ low stock$/m)
    const order = ['## Low stock', '## Expiring soon', '## By location'].map(heading => body.indexOf(heading))
    expect(order.every(index => index >= 0)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it('groups under per-location headings with Unassigned last, using the product and item table headers', () => {
    const body = SUCCESS_RESPONSE.body
    expect(body.indexOf('### Pantry')).toBeLessThan(body.indexOf('### Unassigned'))
    expect(body).toContain('| Product | Qty | Min | Expires | Category |')
    expect(body).toContain('| Item | Category | Serial | Warranty |')
  })

  it('ends with exactly one trailing newline', () => {
    expect(SUCCESS_RESPONSE.body.endsWith('\n')).toBe(true)
    expect(SUCCESS_RESPONSE.body.endsWith('\n\n')).toBe(false)
  })
})

import type { Briefing, BriefingSummary, Correction } from '../lib/briefings'

// An in-memory stand-in for the privaterepo briefings routes, for component tests. It keeps the
// real contract: GET /briefings, GET /briefings/<date>, POST
// /briefings/<date>/corrections answering 201 with the queued correction.

export interface FakeHub {
  fetch: typeof fetch
  corrections: Correction[]
  calls: Array<{ method: string; path: string; body: unknown }>
  failCorrections: boolean
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

export function summarise(briefing: Briefing): BriefingSummary {
  return {
    date: briefing.date,
    ops: briefing.ops.length,
    memories: briefing.memories.length,
    pending_reviews: briefing.memories.filter((memory) => memory.state === 'pending').length,
    created_at: briefing.created_at,
    updated_at: briefing.updated_at,
  }
}

export function createFakeHub(briefings: Briefing[], base = 'https://ops.example/api'): FakeHub {
  const days = [...briefings].sort((a, b) => b.date.localeCompare(a.date))
  const hub: FakeHub = {
    corrections: [],
    calls: [],
    failCorrections: false,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input).replace(base, '')
      const method = init?.method ?? 'GET'
      const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined
      hub.calls.push({ method, path, body })

      if (method === 'GET' && path === '/briefings') return json(200, { briefings: days.map(summarise) })
      if (method === 'GET' && path === '/briefings/latest') {
        return days[0] ? json(200, days[0]) : json(404, { error: 'not found' })
      }
      const day = /^\/briefings\/(\d{4}-\d{2}-\d{2})$/.exec(path)
      if (method === 'GET' && day) {
        const found = days.find((briefing) => briefing.date === day[1])
        return found ? json(200, found) : json(404, { error: 'not found' })
      }
      const correction = /^\/briefings\/(\d{4}-\d{2}-\d{2})\/corrections$/.exec(path)
      if (method === 'POST' && correction) {
        if (hub.failCorrections) return json(500, { error: 'internal error' })
        const found = days.find((briefing) => briefing.date === correction[1])
        const request = body as { memory_id: string; action: Correction['action']; text?: string }
        const memory = found?.memories.find((candidate) => candidate.memory_id === request.memory_id)
        if (!found || !memory) return json(404, { error: 'not found' })
        memory.state = request.action
        const queued: Correction = {
          id: `corr-${hub.corrections.length + 1}`,
          briefing_date: found.date,
          memory_id: memory.memory_id,
          title: memory.title,
          file: memory.file,
          action: request.action,
          text: request.text ?? null,
          device: 'pwa',
          created_at: '2026-10-22T00:00:00.000Z',
          applied_at: null,
        }
        hub.corrections.push(queued)
        return json(201, queued)
      }
      return json(404, { error: 'not found' })
    }) as typeof fetch,
  }
  return hub
}

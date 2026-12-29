import { createServer, type IncomingHttpHeaders, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

import { afterEach, describe, expect, it } from 'vitest'

import { buildHeaders, formatVerdict, parseArgs, runSseCheck } from '../../../scripts/edge-sse-check.mjs'

// The check that gates migration phase 4: it reads a hub event stream for a long time
// and fails when the stream goes quiet, closes or never carries an event. These tests run it against
// a fake stream on a local port with the durations scaled from minutes to milliseconds. The fake
// credentials are recognisable strings so a test can prove they never reach the verdict.

const FAKE_ID = 'fake-client-id-0000.access'
const FAKE_SECRET = 'fake-client-secret-SCRUBBED-7f3a'
const FAKE_JWT = 'fake.jwt-SCRUBBED.payload'

type Script = (response: ServerResponse, request: { headers: IncomingHttpHeaders }) => void

let server: Server | undefined
const timers: NodeJS.Timeout[] = []

const every = (response: ServerResponse, ms: number, chunk: string): void => {
  timers.push(setInterval(() => response.write(chunk), ms))
}

const serve = async (script: Script, status = 200): Promise<{ url: string; seen: IncomingHttpHeaders[] }> => {
  const seen: IncomingHttpHeaders[] = []
  server = createServer((request, response) => {
    seen.push(request.headers)
    response.writeHead(status, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
    script(response, request)
  })
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  return { url: `http://127.0.0.1:${port}/api/board/events`, seen }
}

afterEach(async () => {
  timers.splice(0).forEach(clearInterval)
  server?.closeAllConnections()
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()))
  server = undefined
})

const options = { durationMs: 400, maxGapMs: 150, minEvents: 1 }

describe('runSseCheck', () => {
  it('passes a stream that keeps talking for the whole duration, and counts what it saw', async () => {
    const { url } = await serve((response) => {
      response.write(': connected\n\n')
      every(response, 30, ': ping\n\n')
      timers.push(setTimeout(() => response.write('id: 1\nevent: message\ndata: {"hint":1}\n\n'), 100))
      timers.push(setTimeout(() => response.write('id: 2\nevent: message\ndata: {"hint":2}\n\n'), 250))
    })

    const result = await runSseCheck({ url, ...options })

    expect(result.ok).toBe(true)
    expect(result.events).toBe(2)
    expect(result.heartbeats).toBeGreaterThan(3)
    expect(result.bytes).toBeGreaterThan(0)
    expect(result.elapsedMs).toBeGreaterThanOrEqual(options.durationMs)
    expect(result.longestGapMs).toBeLessThan(options.maxGapMs)
  })

  it('fails when the stream goes quiet for longer than the allowed gap', async () => {
    const { url } = await serve((response) => {
      response.write('data: {"hint":1}\n\n')
      // Silent for the rest of the run: no heartbeat, no event.
    })

    const result = await runSseCheck({ url, ...options })

    expect(result.ok).toBe(false)
    expect(result.reason).toBe('gap')
    expect(result.elapsedMs).toBeLessThan(options.durationMs)
    expect(result.events).toBe(1)
  })

  it('fails when the server closes the stream before the duration is up', async () => {
    const { url } = await serve((response) => {
      response.write('data: {"hint":1}\n\n')
      timers.push(setTimeout(() => response.end(), 80))
    })

    const result = await runSseCheck({ url, ...options })

    expect(result.ok).toBe(false)
    expect(result.reason).toBe('closed')
    expect(result.events).toBe(1)
  })

  it('fails a stream that stays alive on heartbeats but never carries an event', async () => {
    const { url } = await serve((response) => {
      response.write(': connected\n\n')
      every(response, 30, ': ping\n\n')
    })

    const result = await runSseCheck({ url, ...options })

    expect(result.ok).toBe(false)
    expect(result.reason).toBe('no-events')
    expect(result.events).toBe(0)
    expect(result.heartbeats).toBeGreaterThan(3)
  })

  it('accepts a quiet stream when no event is required', async () => {
    const { url } = await serve((response) => {
      every(response, 30, ': ping\n\n')
    })

    const result = await runSseCheck({ url, ...options, minEvents: 0 })

    expect(result.ok).toBe(true)
  })

  it('counts an event and a heartbeat that arrive split across chunks', async () => {
    // The pieces go out one after another in a fixed order. No independent heartbeat timer writes
    // between them: a ping landing inside a half-written line is not a stream the hub can produce,
    // and made this test count a second event whenever the timers fired in the wrong order.
    const pieces = ['da', 'ta: {"hint":1}\n', '\n', ': pi', 'ng\n\n']
    const { url } = await serve((response) => {
      const writeNext = (index: number): void => {
        if (index >= pieces.length) return
        response.write(pieces[index])
        timers.push(setTimeout(() => writeNext(index + 1), 10))
      }
      writeNext(0)
    })

    const result = await runSseCheck({ url, durationMs: 300, maxGapMs: 1000, minEvents: 1 })

    expect(result.events).toBe(1)
    expect(result.heartbeats).toBe(1)
  })

  it('fails on a response that is not 200', async () => {
    const { url } = await serve((response) => response.end('nope'), 401)

    const result = await runSseCheck({ url, ...options })

    expect(result.ok).toBe(false)
    expect(result.reason).toBe('status')
    expect(result.status).toBe(401)
  })

  it('fails when nothing answers', async () => {
    const result = await runSseCheck({ url: 'http://127.0.0.1:9/api/board/events', ...options })

    expect(result.ok).toBe(false)
    expect(result.reason).toBe('connect')
  })

  it('sends the Access service token and the Access JWT it was given, and keeps them out of the verdict', async () => {
    const { url, seen } = await serve((response) => {
      response.write('data: {"hint":1}\n\n')
      every(response, 30, ': ping\n\n')
    })
    const headers = buildHeaders({
      CF_ACCESS_CLIENT_ID: FAKE_ID,
      CF_ACCESS_CLIENT_SECRET: FAKE_SECRET,
      EDGE_SSE_ACCESS_JWT: FAKE_JWT,
    })

    const result = await runSseCheck({ url: `${url}?token=${FAKE_SECRET}`, ...options, headers })

    expect(seen[0]?.['cf-access-client-id']).toBe(FAKE_ID)
    expect(seen[0]?.['cf-access-client-secret']).toBe(FAKE_SECRET)
    expect(seen[0]?.['cf-access-jwt-assertion']).toBe(FAKE_JWT)
    expect(seen[0]?.accept).toBe('text/event-stream')
    const verdict = formatVerdict(result)
    for (const secret of [FAKE_ID, FAKE_SECRET, FAKE_JWT]) expect(verdict).not.toContain(secret)
    expect(JSON.stringify(result)).not.toContain(FAKE_SECRET)
  })
})

describe('formatVerdict', () => {
  it('is one line that carries the verdict and the counts', () => {
    const line = formatVerdict({
      ok: true,
      reason: 'ok',
      url: 'http://127.0.0.1:1/api/board/events',
      elapsedMs: 1_800_012,
      bytes: 4096,
      events: 3,
      heartbeats: 72,
      longestGapMs: 25_104,
    })

    expect(line).not.toContain('\n')
    expect(line).toMatch(/^edge-sse-check: PASS /)
    expect(line).toContain('elapsed=1800s')
    expect(line).toContain('events=3')
    expect(line).toContain('heartbeats=72')
    expect(line).toContain('bytes=4096')
    expect(line).toContain('longest-gap=25.1s')
  })

  it('names the reason on a failure', () => {
    const line = formatVerdict({
      ok: false,
      reason: 'gap',
      url: 'http://127.0.0.1:1/api/board/events',
      elapsedMs: 61_000,
      bytes: 10,
      events: 1,
      heartbeats: 2,
      longestGapMs: 60_001,
    })

    expect(line).toMatch(/^edge-sse-check: FAIL gap /)
    expect(line).not.toContain('\n')
  })
})

describe('buildHeaders', () => {
  it('asks for an event stream and adds only the credentials that are set', () => {
    expect(buildHeaders({})).toEqual({ Accept: 'text/event-stream', 'Cache-Control': 'no-store' })
    expect(buildHeaders({ CF_ACCESS_CLIENT_ID: FAKE_ID })).toEqual({
      Accept: 'text/event-stream',
      'Cache-Control': 'no-store',
    })
  })
})

describe('parseArgs', () => {
  it('defaults to the 30-minute run with a 60-second gap limit', () => {
    const parsed = parseArgs(['https://example.test/api/board/events'])

    expect(parsed).toEqual({
      ok: true,
      url: 'https://example.test/api/board/events',
      durationMs: 1_800_000,
      maxGapMs: 60_000,
      minEvents: 1,
    })
  })

  it('takes the durations in seconds and the event floor as flags', () => {
    const parsed = parseArgs(['http://x.test/e', '--duration', '2.5', '--max-gap', '0.5', '--min-events', '0'])

    expect(parsed).toMatchObject({ ok: true, durationMs: 2500, maxGapMs: 500, minEvents: 0 })
  })

  it('refuses a missing URL, an unknown flag and a bad number', () => {
    expect(parseArgs([])).toMatchObject({ ok: false })
    expect(parseArgs(['http://x.test/e', '--bogus'])).toMatchObject({ ok: false })
    expect(parseArgs(['http://x.test/e', '--duration', 'soon'])).toMatchObject({ ok: false })
    expect(parseArgs(['not a url'])).toMatchObject({ ok: false })
  })

  it('refuses a token on the command line', () => {
    expect(parseArgs(['http://x.test/e', '--client-secret', 'x'])).toMatchObject({ ok: false })
  })
})

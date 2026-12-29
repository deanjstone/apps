#!/usr/bin/env node
// The phase 4 gate of the edge migration: read one of the ops hub's SSE
// streams for 30 minutes through a Workers VPC Worker and prove it stays alive. The spike
// saw SSE silently lose its end event after 900 s and 1800 s idle gaps through VPC; the hub sends a
// `: ping` comment every 25 s, and this check is what shows that is enough.
//
//   node scripts/edge-sse-check.mjs <url> [--duration <seconds>] [--max-gap <seconds>] [--min-events <n>]
//
//   --duration    how long to read (default 1800, 30 minutes)
//   --max-gap     the longest silence allowed between any two bytes, heartbeat or event (default 60)
//   --min-events  the fewest real events (`data:` or `event:` blocks) the run must carry; heartbeat
//                 comments do not count (default 1, 0 turns the check off)
//
// Credentials come from the environment, never from an argument (a command line is visible to every
// process of this user), and are never printed:
//   CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET   an Access service token, for a URL behind Access
//   EDGE_SSE_ACCESS_JWT                            an Access JWT, sent as Cf-Access-Jwt-Assertion, for a
//                                                   Worker run locally (no Access in the path) that
//                                                   forwards it to the hub
//
// The run ends with one line: `edge-sse-check: PASS|FAIL <reason> elapsed=… events=… heartbeats=… …`.
// Exit status: 0 pass, 1 fail, 2 usage error.
//
// It fails on: a gap over --max-gap between any bytes (`gap`), a stream that closes before --duration
// (`closed`), fewer than --min-events events (`no-events`), a response that is not 200 (`status`), and a
// request that never connects (`connect`).
import { fileURLToPath } from 'node:url'

const DEFAULT_DURATION_MS = 1_800_000
const DEFAULT_MAX_GAP_MS = 60_000
const DEFAULT_MIN_EVENTS = 1

// A connection that fails, or the clock that ends the run, aborts the read with one of these.
const END = Symbol('end of run')
const GAP = Symbol('gap')

// The request headers: an event stream, never cached, plus whichever credentials the environment holds.
// A service token needs both halves; one alone is not sent.
export const buildHeaders = (env) => {
  const headers = { Accept: 'text/event-stream', 'Cache-Control': 'no-store' }
  if (env.CF_ACCESS_CLIENT_ID && env.CF_ACCESS_CLIENT_SECRET) {
    headers['CF-Access-Client-Id'] = env.CF_ACCESS_CLIENT_ID
    headers['CF-Access-Client-Secret'] = env.CF_ACCESS_CLIENT_SECRET
  }
  if (env.EDGE_SSE_ACCESS_JWT) headers['Cf-Access-Jwt-Assertion'] = env.EDGE_SSE_ACCESS_JWT
  return headers
}

// What the verdict may say about the URL: where it went, never a query string or userinfo.
const describeUrl = (url) => {
  try {
    const parsed = new URL(url)
    return `${parsed.origin}${parsed.pathname}`
  } catch {
    return 'invalid-url'
  }
}

// Incremental SSE framing: feed it text as it arrives, it counts complete blocks (ended by a blank
// line). A block of comment lines only is a heartbeat; a block with any field line is an event.
const createFramer = () => {
  let pending = ''
  const counts = { events: 0, heartbeats: 0 }
  const classify = (block) => {
    const lines = block.split('\n').filter((line) => line !== '')
    if (lines.length === 0) return
    if (lines.every((line) => line.startsWith(':'))) counts.heartbeats += 1
    else counts.events += 1
  }
  return {
    counts,
    push(text) {
      pending = (pending + text).replace(/\r\n?/g, '\n')
      let end = pending.indexOf('\n\n')
      while (end !== -1) {
        classify(pending.slice(0, end))
        pending = pending.slice(end + 2)
        end = pending.indexOf('\n\n')
      }
    },
  }
}

export const runSseCheck = async ({ url, durationMs, maxGapMs, minEvents, headers = buildHeaders({}) }) => {
  const started = performance.now()
  const framer = createFramer()
  const decoder = new TextDecoder()
  const state = { bytes: 0, longestGapMs: 0, status: undefined }
  const controller = new AbortController()
  const elapsed = () => performance.now() - started

  const finish = (ok, reason) => {
    controller.abort()
    const result = {
      ok,
      reason,
      url: describeUrl(url),
      elapsedMs: elapsed(),
      bytes: state.bytes,
      events: framer.counts.events,
      heartbeats: framer.counts.heartbeats,
      longestGapMs: state.longestGapMs,
    }
    if (state.status !== undefined) result.status = state.status
    return result
  }

  // Resolves with `signal` when the run's time is up or the stream has been silent for too long, so a
  // pending read can be raced against both clocks without leaking timers.
  const clocks = (lastByteAt) => {
    let endTimer
    let gapTimer
    const promise = new Promise((resolve) => {
      endTimer = setTimeout(() => resolve(END), Math.max(0, durationMs - elapsed()))
      gapTimer = setTimeout(() => resolve(GAP), Math.max(0, maxGapMs - (performance.now() - lastByteAt)))
    })
    return {
      promise,
      clear: () => {
        clearTimeout(endTimer)
        clearTimeout(gapTimer)
      },
    }
  }

  let response
  try {
    response = await fetch(url, { headers, signal: controller.signal, redirect: 'manual' })
  } catch {
    return finish(false, 'connect')
  }
  state.status = response.status
  if (response.status !== 200 || !response.body) {
    return finish(false, 'status')
  }

  const reader = response.body.getReader()
  let lastByteAt = performance.now()
  // The first bytes may be the headers' own flush; the gap clock starts at the response, not before.
  for (;;) {
    const read = reader.read().then(
      (chunk) => ({ chunk }),
      () => ({ failed: true }),
    )
    const clock = clocks(lastByteAt)
    const outcome = await Promise.race([read, clock.promise])
    clock.clear()

    if (outcome === END) {
      const result = finish(true, 'ok')
      return framer.counts.events >= minEvents ? result : { ...result, ok: false, reason: 'no-events' }
    }
    if (outcome === GAP) return finish(false, 'gap')
    if (outcome.failed || outcome.chunk.done) return finish(false, 'closed')

    const now = performance.now()
    state.longestGapMs = Math.max(state.longestGapMs, now - lastByteAt)
    lastByteAt = now
    state.bytes += outcome.chunk.value.byteLength
    framer.push(decoder.decode(outcome.chunk.value, { stream: true }))
  }
}

const seconds = (ms) => `${Math.round(ms / 1000)}s`

export const formatVerdict = (result) => {
  const gap = `${(result.longestGapMs / 1000).toFixed(1)}s`
  const status = result.status === undefined ? '' : ` status=${result.status}`
  return (
    `edge-sse-check: ${result.ok ? 'PASS' : 'FAIL'} ${result.reason} url=${result.url}${status}` +
    ` elapsed=${seconds(result.elapsedMs)} events=${result.events} heartbeats=${result.heartbeats}` +
    ` bytes=${result.bytes} longest-gap=${gap}`
  )
}

const FLAGS = new Map([
  ['--duration', 'durationMs'],
  ['--max-gap', 'maxGapMs'],
  ['--min-events', 'minEvents'],
])

export const parseArgs = (argv) => {
  const parsed = {
    url: undefined,
    durationMs: DEFAULT_DURATION_MS,
    maxGapMs: DEFAULT_MAX_GAP_MS,
    minEvents: DEFAULT_MIN_EVENTS,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const key = FLAGS.get(arg)
    if (key) {
      const value = Number(argv[index + 1])
      if (argv[index + 1] === undefined || !Number.isFinite(value) || value < 0) {
        return { ok: false, message: `${arg} needs a number of ${key === 'minEvents' ? 'events' : 'seconds'}` }
      }
      parsed[key] = key === 'minEvents' ? value : Math.round(value * 1000)
      index += 1
    } else if (arg.startsWith('--')) {
      return { ok: false, message: `unknown option ${arg} (credentials come from the environment, not arguments)` }
    } else if (parsed.url === undefined) {
      parsed.url = arg
    } else {
      return { ok: false, message: `unexpected argument ${arg}` }
    }
  }
  if (parsed.url === undefined) return { ok: false, message: 'a URL is required' }
  try {
    new URL(parsed.url)
  } catch {
    return { ok: false, message: 'the URL is not valid' }
  }
  if (parsed.durationMs <= 0 || parsed.maxGapMs <= 0) return { ok: false, message: '--duration and --max-gap must be above 0' }
  return { ok: true, ...parsed }
}

const main = async () => {
  const parsed = parseArgs(process.argv.slice(2))
  if (!parsed.ok) {
    console.error(`edge-sse-check: ${parsed.message}`)
    console.error('usage: node scripts/edge-sse-check.mjs <url> [--duration <s>] [--max-gap <s>] [--min-events <n>]')
    process.exit(2)
  }
  const { url, durationMs, maxGapMs, minEvents } = parsed
  const result = await runSseCheck({ url, durationMs, maxGapMs, minEvents, headers: buildHeaders(process.env) })
  console.log(formatVerdict(result))
  process.exit(result.ok ? 0 : 1)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main()

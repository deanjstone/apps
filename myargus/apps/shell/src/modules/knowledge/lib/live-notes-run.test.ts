// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({
  session: { access_token: 'tok-1' } as { access_token: string } | null,
  error: null as { message: string } | null,
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getSession: () => Promise.resolve({ data: { session: auth.session }, error: auth.error }) },
  },
}))

import { runLiveNoteNow } from './live-notes-run'

const ENGINE = 'https://tailnet-host.example-tailnet.invalid'

function reply(status: number, body: unknown) {
  return vi.fn<typeof fetch>(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
}

beforeEach(() => {
  auth.session = { access_token: 'tok-1' }
  auth.error = null
})

// The build's VITE_AGENT_ENGINE_URL is read when the module loads, and CI sets it, so each case sets its own.
describe('run now availability', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  async function loadWith(url: string) {
    vi.stubEnv('VITE_AGENT_ENGINE_URL', url)
    vi.resetModules()
    return import('./live-notes-run')
  }

  it('is off in a build with no VITE_AGENT_ENGINE_URL, and says why', async () => {
    const mod = await loadWith('')
    expect(mod.RUN_NOW_AVAILABLE).toBe(false)
    expect(mod.RUN_NOW_UNAVAILABLE_REASON).toMatch(/VITE_AGENT_ENGINE_URL/)
  })

  it('refuses with the reason when there is no agent-engine to call', async () => {
    const mod = await loadWith('')
    await expect(mod.runLiveNoteNow('n1')).rejects.toThrow(mod.RUN_NOW_UNAVAILABLE_REASON)
  })

  it('is on once the build has an agent-engine URL', async () => {
    const mod = await loadWith('https://tailnet-host.example-tailnet.invalid/')
    expect(mod.RUN_NOW_AVAILABLE).toBe(true)
  })

  it('calls the build URL when no base is passed', async () => {
    const mod = await loadWith('https://tailnet-host.example-tailnet.invalid/')
    const fetchImpl = reply(200, { noteId: 'n1', outcome: 'refreshed' })
    await mod.runLiveNoteNow('n1', { fetchImpl })
    expect(fetchImpl.mock.calls[0]![0]).toBe('https://tailnet-host.example-tailnet.invalid/task/live-notes/n1/run')
  })
})

describe('runLiveNoteNow', () => {
  it('POSTs the run route for the note with the session token as a bearer', async () => {
    const fetchImpl = reply(200, { noteId: 'n1', outcome: 'refreshed' })

    await runLiveNoteNow('n1', { baseUrl: ENGINE, fetchImpl })

    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, init] = fetchImpl.mock.calls[0]!
    expect(url).toBe(`${ENGINE}/task/live-notes/n1/run`)
    expect(init?.method).toBe('POST')
    expect((init?.headers as Record<string, string>)['Authorization']).toBe('Bearer tok-1')
  })

  it('encodes the id in the path', async () => {
    const fetchImpl = reply(200, { noteId: 'a/b', outcome: 'refreshed' })
    await runLiveNoteNow('a/b', { baseUrl: ENGINE, fetchImpl })
    expect(fetchImpl.mock.calls[0]![0]).toBe(`${ENGINE}/task/live-notes/a%2Fb/run`)
  })

  it('throws the recorded error when the run failed, since the note now shows it', async () => {
    const fetchImpl = reply(200, { noteId: 'n1', outcome: 'failed', error: 'ClaudeAdapter timeout', autoPaused: false })
    await expect(runLiveNoteNow('n1', { baseUrl: ENGINE, fetchImpl })).rejects.toThrow('The run failed: ClaudeAdapter timeout')
  })

  it('says so when that failure paused the note', async () => {
    const fetchImpl = reply(200, { noteId: 'n1', outcome: 'failed', error: 'boom', autoPaused: true })
    await expect(runLiveNoteNow('n1', { baseUrl: ENGINE, fetchImpl })).rejects.toThrow(/auto-paused/i)
  })

  it('reports the engine error for a non-2xx reply', async () => {
    await expect(runLiveNoteNow('n1', { baseUrl: ENGINE, fetchImpl: reply(409, { error: 'note is already running' }) })).rejects.toThrow(
      'note is already running',
    )
    await expect(runLiveNoteNow('n1', { baseUrl: ENGINE, fetchImpl: reply(404, { error: 'note not found' }) })).rejects.toThrow('note not found')
  })

  it('tells the owner to sign in again on a 401', async () => {
    const fetchImpl = reply(401, { error: 'unauthorized: expired' })
    await expect(runLiveNoteNow('n1', { baseUrl: ENGINE, fetchImpl })).rejects.toThrow(/sign out and back in/i)
  })

  it('names the engine when it cannot be reached', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new TypeError('Failed to fetch')
    })
    await expect(runLiveNoteNow('n1', { baseUrl: ENGINE, fetchImpl })).rejects.toThrow(new RegExp(`reach agent-engine at ${ENGINE}`))
  })

  it('falls back to the status when the body is not the expected JSON', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response('<html>bad gateway</html>', { status: 502 }))
    await expect(runLiveNoteNow('n1', { baseUrl: ENGINE, fetchImpl })).rejects.toThrow(/HTTP 502/)
  })

  it('refuses without a session instead of sending an unauthenticated request', async () => {
    auth.session = null
    const fetchImpl = reply(200, {})
    await expect(runLiveNoteNow('n1', { baseUrl: ENGINE, fetchImpl })).rejects.toThrow(/sign in/i)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('surfaces a session read error', async () => {
    auth.error = { message: 'storage unavailable' }
    await expect(runLiveNoteNow('n1', { baseUrl: ENGINE, fetchImpl: reply(200, {}) })).rejects.toThrow('storage unavailable')
  })
})

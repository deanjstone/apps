// The one client function behind every "Run now" control.
//
// It calls agent-engine's POST /task/live-notes/:id/run (example-owner/private-repo,
// apps/agent-engine/src/server/liveNotes.ts), which refreshes that one note
// whether or not it is due. The base URL is the build-time
// VITE_AGENT_ENGINE_URL the live-note Run controls use; unset, the controls
// render disabled with RUN_NOW_UNAVAILABLE_REASON as their tooltip.
// agent-engine is tailnet-only, so a browser request carries the owner's
// Supabase access token as a bearer and the origin must be in ARGUS_CORS_ORIGINS.

import { AGENT_ENGINE_URL } from '@/lib/agent-engine'

// The shell's own reading of VITE_AGENT_ENGINE_URL (lib/agent-engine.ts), the one the live-note Run controls use.
export const RUN_NOW_AVAILABLE: boolean = AGENT_ENGINE_URL !== null

export const RUN_NOW_UNAVAILABLE_REASON =
  'Run now needs agent-engine, and VITE_AGENT_ENGINE_URL is not set for this build. Notes still run on their cadence.'

export interface RunNowDeps {
  baseUrl?: string
  fetchImpl?: typeof fetch
}

// Imported on use: the client throws at load when the Supabase env is missing,
// and the Run now controls render (disabled) without ever needing it.
async function readAccessToken(): Promise<string> {
  const { supabase } = await import('@/lib/supabase')
  const { data, error } = await supabase.auth.getSession()
  if (error) throw new Error(error.message)
  if (!data.session) throw new Error('Sign in to run a note.')
  return data.session.access_token
}

function asRecord(body: unknown): Record<string, unknown> {
  return body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : {}
}

/**
 * Resolves once the note was refreshed. A run that failed rejects with the
 * recorded error: the engine has already written it to the note, so the caller
 * reloads the note either way.
 */
export async function runLiveNoteNow(noteId: string, deps: RunNowDeps = {}): Promise<void> {
  const baseUrl = deps.baseUrl ?? AGENT_ENGINE_URL
  if (baseUrl === null) throw new Error(RUN_NOW_UNAVAILABLE_REASON)
  const fetchImpl = deps.fetchImpl ?? fetch

  const token = await readAccessToken()

  let response: Response
  try {
    response = await fetchImpl(`${baseUrl}/task/live-notes/${encodeURIComponent(noteId)}/run`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    })
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err)
    throw new Error(
      `Couldn't reach agent-engine at ${baseUrl} (${reason}). Check it is running, reachable from this device, and allows CORS from this origin.`,
    )
  }

  let body: Record<string, unknown> = {}
  try {
    body = asRecord(await response.json())
  } catch {
    body = {}
  }

  if (response.status === 401) {
    const detail = typeof body['error'] === 'string' ? ` (${body['error']})` : ''
    throw new Error(`agent-engine rejected the session token${detail}. Sign out and back in, then run again.`)
  }
  if (!response.ok) {
    throw new Error(typeof body['error'] === 'string' ? body['error'] : `agent-engine returned HTTP ${response.status}.`)
  }
  if (body['outcome'] === 'failed') {
    const paused = body['autoPaused'] === true ? ' The note was auto-paused after 3 failed runs.' : ''
    throw new Error(`The run failed: ${typeof body['error'] === 'string' ? body['error'] : 'unknown error'}.${paused}`)
  }
}

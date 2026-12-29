// The agent-engine base URL from the build-time VITE_AGENT_ENGINE_URL. Live notes
// (modules/knowledge/lib/live-notes-run.ts) use it for their Run now action; when
// it is unset that action stays disabled. agent-engine is tailnet-only, so the URL
// is expected to be an HTTPS `tailscale serve` address that allows CORS from the shell origin.

export function readAgentEngineUrl(raw: string | undefined): string | null {
  const trimmed = raw?.trim()
  if (!trimmed) {
    return null
  }
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return null
  }
  return trimmed.replace(/\/+$/, '')
}

export const AGENT_ENGINE_URL = readAgentEngineUrl(import.meta.env.VITE_AGENT_ENGINE_URL as string | undefined)

// Types for scripts/edge-sse-check.mjs, so the vitest suite in packages/edge can import it.

export interface SseCheckOptions {
  url: string
  durationMs: number
  maxGapMs: number
  minEvents: number
  headers?: Record<string, string>
}

export type SseCheckReason = 'ok' | 'gap' | 'closed' | 'no-events' | 'status' | 'connect'

export interface SseCheckResult {
  ok: boolean
  reason: SseCheckReason
  url: string
  status?: number
  elapsedMs: number
  bytes: number
  events: number
  heartbeats: number
  longestGapMs: number
}

export type ParsedArgs =
  | { ok: true; url: string; durationMs: number; maxGapMs: number; minEvents: number }
  | { ok: false; message: string }

export function runSseCheck(options: SseCheckOptions): Promise<SseCheckResult>
export function formatVerdict(result: SseCheckResult): string
export function buildHeaders(env: Record<string, string | undefined>): Record<string, string>
export function parseArgs(argv: string[]): ParsedArgs

import type { MemoryMcpConfig } from '../ingest/memory-source'

const K = {
  embedModel: 'knowledge:embedModel',
  similarityThreshold: 'knowledge:similarityThreshold',
  memoryMcpUrl: 'knowledge:memoryMcpUrl',
  memoryMcpToken: 'knowledge:memoryMcpToken',
  excludedSources: 'knowledge:excludedSources',
}

export const EMBED_MODELS = [
  { value: 'Xenova/nomic-embed-text-v1', label: 'nomic-embed-text-v1 (768d, recommended)' },
  { value: 'Xenova/all-MiniLM-L6-v2',   label: 'all-MiniLM-L6-v2 (384d, faster)' },
]

export function getEmbedModel(): string {
  return localStorage.getItem(K.embedModel) ?? 'Xenova/nomic-embed-text-v1'
}

export function setEmbedModel(model: string): void {
  localStorage.setItem(K.embedModel, model)
}

export function getSimilarityThreshold(): number {
  const val = localStorage.getItem(K.similarityThreshold)
  return val !== null ? parseFloat(val) : 0.5
}

export function setSimilarityThreshold(threshold: number): void {
  localStorage.setItem(K.similarityThreshold, String(threshold))
}

function setOrClear(key: string, value: string): void {
  const trimmed = value.trim()
  if (trimmed) localStorage.setItem(key, trimmed)
  else localStorage.removeItem(key)
}

export function getMemoryMcpUrl(): string {
  return localStorage.getItem(K.memoryMcpUrl) ?? import.meta.env.VITE_MEMORY_MCP_URL ?? ''
}

export function setMemoryMcpUrl(url: string): void {
  setOrClear(K.memoryMcpUrl, url)
}

export function hasMemoryMcpToken(): boolean {
  return localStorage.getItem(K.memoryMcpToken) !== null
}

// The token is agent-memory's MCP_AUTH_TOKEN, which can also write and delete
// memories. It is entered per device and kept in localStorage — never a VITE_
// variable, which would bake it into the public bundle.
export function setMemoryMcpToken(token: string): void {
  setOrClear(K.memoryMcpToken, token)
}

// null means the memory source is disabled: both a URL and a token are needed.
export function getMemoryMcpConfig(): MemoryMcpConfig | null {
  const baseUrl = getMemoryMcpUrl().trim()
  const token = localStorage.getItem(K.memoryMcpToken) ?? ''
  return baseUrl && token ? { baseUrl, token } : null
}

// Sources hidden from SearchView.
export function getExcludedSources(): Set<string> {
  const raw = localStorage.getItem(K.excludedSources)
  if (!raw) return new Set()
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? new Set(parsed.filter((s): s is string => typeof s === 'string')) : new Set()
  } catch {
    // A corrupt value means "no filter" rather than a broken view; the next save overwrites it.
    return new Set()
  }
}

export function setExcludedSources(excluded: ReadonlySet<string>): void {
  if (excluded.size === 0) localStorage.removeItem(K.excludedSources)
  else localStorage.setItem(K.excludedSources, JSON.stringify([...excluded]))
}

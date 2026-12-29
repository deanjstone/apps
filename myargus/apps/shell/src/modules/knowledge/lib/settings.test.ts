// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getMemoryMcpConfig, setMemoryMcpToken, setMemoryMcpUrl } from './settings'

function memoryStorage(): Storage {
  const data = new Map<string, string>()
  return {
    get length() { return data.size },
    clear: () => data.clear(),
    getItem: key => data.get(key) ?? null,
    key: index => [...data.keys()][index] ?? null,
    removeItem: key => { data.delete(key) },
    setItem: (key, value) => { data.set(key, value) },
  }
}

describe('getMemoryMcpConfig', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage())
    vi.stubEnv('VITE_MEMORY_MCP_URL', '')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('is disabled (null) when nothing is configured', () => {
    expect(getMemoryMcpConfig()).toBeNull()
  })

  it('is disabled while the token is unset, even with a URL', () => {
    setMemoryMcpUrl('https://memory.example.test')
    expect(getMemoryMcpConfig()).toBeNull()
  })

  it('uses the per-device URL and token once both are set', () => {
    setMemoryMcpUrl(' https://memory.example.test ')
    setMemoryMcpToken(' test-token ')
    expect(getMemoryMcpConfig()).toEqual({ baseUrl: 'https://memory.example.test', token: 'test-token' })
  })

  it('falls back to VITE_MEMORY_MCP_URL for the URL but never for the token', () => {
    vi.stubEnv('VITE_MEMORY_MCP_URL', 'https://memory.from-env.test')
    expect(getMemoryMcpConfig()).toBeNull()
    setMemoryMcpToken('test-token')
    expect(getMemoryMcpConfig()).toEqual({ baseUrl: 'https://memory.from-env.test', token: 'test-token' })
  })

  it('clears a value when set to blank', () => {
    setMemoryMcpUrl('https://memory.example.test')
    setMemoryMcpToken('test-token')
    setMemoryMcpToken('')
    expect(getMemoryMcpConfig()).toBeNull()
  })
})

// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { filterBySource, isSourceIncluded, listSources, toggleSource } from './source-filter'
import { getExcludedSources, setExcludedSources } from './settings'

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

const items = [
  { id: 'claude:a', source: 'claude' },
  { id: 'memory:fact_x', source: 'memory' },
  { id: 'chatgpt:b', source: 'chatgpt' },
  { id: 'memory:fact_y', source: 'memory' },
]

describe('filterBySource', () => {
  it('keeps everything when nothing is excluded', () => {
    expect(filterBySource(items, new Set())).toEqual(items)
  })

  it('drops memory entries when memory is excluded', () => {
    expect(filterBySource(items, new Set(['memory'])).map(i => i.id)).toEqual(['claude:a', 'chatgpt:b'])
  })

  it('filters any source, not just memory', () => {
    expect(filterBySource(items, new Set(['claude', 'chatgpt'])).map(i => i.id)).toEqual(['memory:fact_x', 'memory:fact_y'])
  })
})

describe('isSourceIncluded / toggleSource', () => {
  it('toggles a source in and out of the excluded set without mutating it', () => {
    const none = new Set<string>()
    const noMemory = toggleSource(none, 'memory')
    expect(none.size).toBe(0)
    expect(isSourceIncluded('memory', noMemory)).toBe(false)
    expect(isSourceIncluded('claude', noMemory)).toBe(true)
    expect(isSourceIncluded('memory', toggleSource(noMemory, 'memory'))).toBe(true)
  })
})

describe('listSources', () => {
  it('returns unique sources, chat sources first and memory last', () => {
    expect(listSources(items)).toEqual(['chatgpt', 'claude', 'memory'])
  })

  it('adds extra sources (e.g. memory when agent-memory is configured) once', () => {
    expect(listSources([{ source: 'claude' }], ['memory', 'claude'])).toEqual(['claude', 'memory'])
  })
})

describe('excluded sources setting', () => {
  beforeEach(() => vi.stubGlobal('localStorage', memoryStorage()))
  afterEach(() => vi.unstubAllGlobals())

  it('defaults to excluding nothing', () => {
    expect(getExcludedSources().size).toBe(0)
  })

  it('round-trips through localStorage', () => {
    setExcludedSources(new Set(['memory', 'chatgpt']))
    expect([...getExcludedSources()].sort()).toEqual(['chatgpt', 'memory'])
  })

  it('ignores a corrupt stored value', () => {
    localStorage.setItem('knowledge:excludedSources', '{not json')
    expect(getExcludedSources().size).toBe(0)
  })
})

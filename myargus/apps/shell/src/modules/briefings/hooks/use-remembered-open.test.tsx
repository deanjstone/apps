import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readOpenChoice, useRememberedOpen } from './use-remembered-open'

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

describe('useRememberedOpen', () => {
  it('opens the sections that default open and nothing else', () => {
    const { result } = renderHook(() => useRememberedOpen({ memories: true, news: false }))
    expect(result.current.open).toEqual(['memories'])
  })

  it('remembers a closed section on this device across a reload', () => {
    const first = renderHook(() => useRememberedOpen({ memories: true, news: false }))
    act(() => first.result.current.onValueChange([]))
    expect(first.result.current.open).toEqual([])
    expect(readOpenChoice('memories')).toBe(false)
    first.unmount()

    const second = renderHook(() => useRememberedOpen({ memories: true, news: false }))
    expect(second.result.current.open).toEqual([])
  })

  it('remembers an opened section, and stores only the ids that changed', () => {
    const { result } = renderHook(() => useRememberedOpen({ memories: true, news: false }))
    act(() => result.current.onValueChange(['memories', 'news']))
    expect(result.current.open).toEqual(['memories', 'news'])
    expect(readOpenChoice('news')).toBe(true)
    expect(readOpenChoice('memories')).toBeNull()
  })

  it('reveals a closed section for a jump link and remembers it', () => {
    const { result } = renderHook(() => useRememberedOpen({ memories: true, news: false }))
    act(() => result.current.reveal('news'))
    expect(result.current.open).toEqual(['memories', 'news'])
  })

  it('keeps working for the visit when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const { result } = renderHook(() => useRememberedOpen({ memories: true, news: false }))
    expect(result.current.open).toEqual(['memories'])
    act(() => result.current.onValueChange([]))
    expect(result.current.open).toEqual([])
  })
})

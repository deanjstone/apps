import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createQueryBuilder, createSupabaseMockSequence } from '../test/mockSupabase'

let supabaseMock: ReturnType<typeof createSupabaseMockSequence>
vi.mock('../lib/supabase', () => ({
  get supabase() {
    return supabaseMock
  },
}))

import { useReadingProgress } from './useReadingProgress'

describe('useReadingProgress', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true })
  })

  afterEach(() => {
    vi.useRealTimers()
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true })
  })

  it('debounces progress updates and does not mark the article read below 95%', async () => {
    const updateBuilder = createQueryBuilder({ data: null, error: null })
    supabaseMock = createSupabaseMockSequence([updateBuilder])

    const { result } = renderHook(() => useReadingProgress('article-1'))

    act(() => {
      result.current.updateProgress(10)
      result.current.updateProgress(42.6)
    })

    await act(async () => {
      vi.advanceTimersByTime(1000)
    })

    expect(updateBuilder.update).toHaveBeenCalledTimes(1)
    expect(updateBuilder.update).toHaveBeenCalledWith({ reading_progress: 43 })
    expect(updateBuilder.eq).toHaveBeenCalledWith('id', 'article-1')
  })

  it('never overwrites a saved position with 0, a negative or a non-finite percent', async () => {
    const updateBuilder = createQueryBuilder({ data: null, error: null })
    supabaseMock = createSupabaseMockSequence([updateBuilder])

    const { result } = renderHook(() => useReadingProgress('article-1'))

    act(() => {
      result.current.updateProgress(0)
      result.current.updateProgress(-20)
      result.current.updateProgress(Number.NaN)
      result.current.updateProgress(Number.POSITIVE_INFINITY)
    })

    await act(async () => {
      vi.advanceTimersByTime(1000)
    })

    expect(updateBuilder.update).not.toHaveBeenCalled()
  })

  it('clamps a percent above 100 to 100', async () => {
    const updateBuilder = createQueryBuilder({ data: null, error: null })
    supabaseMock = createSupabaseMockSequence([updateBuilder])

    const { result } = renderHook(() => useReadingProgress('article-1'))

    act(() => {
      result.current.updateProgress(140)
    })

    await act(async () => {
      vi.advanceTimersByTime(1000)
    })

    expect(updateBuilder.update).toHaveBeenCalledWith(
      expect.objectContaining({ reading_progress: 100, read_at: expect.any(String) }),
    )
  })

  it('marks the article as read once progress reaches 95%', async () => {
    const updateBuilder = createQueryBuilder({ data: null, error: null })
    supabaseMock = createSupabaseMockSequence([updateBuilder])

    const { result } = renderHook(() => useReadingProgress('article-1'))

    act(() => {
      result.current.updateProgress(97)
    })

    await act(async () => {
      vi.advanceTimersByTime(1000)
    })

    expect(updateBuilder.update).toHaveBeenCalledWith(
      expect.objectContaining({ reading_progress: 97, read_at: expect.any(String) }),
    )
  })

  it('does not write reading progress while offline', async () => {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false })
    const updateBuilder = createQueryBuilder({ data: null, error: null })
    supabaseMock = createSupabaseMockSequence([updateBuilder])

    const { result } = renderHook(() => useReadingProgress('article-1'))

    act(() => {
      result.current.updateProgress(60)
    })

    await act(async () => {
      vi.advanceTimersByTime(1000)
    })

    expect(updateBuilder.update).not.toHaveBeenCalled()
  })
})

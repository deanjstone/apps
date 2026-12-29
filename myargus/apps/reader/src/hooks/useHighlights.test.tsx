import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createQueryBuilder, createSupabaseMockSequence } from '../test/mockSupabase'

let supabaseMock: ReturnType<typeof createSupabaseMockSequence>
vi.mock('../lib/supabase', () => ({
  get supabase() {
    return supabaseMock
  },
}))

import { useHighlights } from './useHighlights'

describe('useHighlights', () => {
  it('loads highlights for the article ordered by position_start', async () => {
    const listBuilder = createQueryBuilder({
      data: [
        {
          id: 'h2',
          article_id: 'a1',
          user_id: 'user-1',
          text: 'Second',
          position_start: 20,
          position_end: 26,
          color: '#fef08a',
          note: null,
          created_at: '2026-12-15T00:00:00Z',
        },
        {
          id: 'h1',
          article_id: 'a1',
          user_id: 'user-1',
          text: 'First',
          position_start: 5,
          position_end: 10,
          color: '#fef08a',
          note: 'Remember',
          created_at: '2026-12-15T00:01:00Z',
        },
      ],
      error: null,
    })
    supabaseMock = createSupabaseMockSequence([listBuilder])

    const { result } = renderHook(() => useHighlights('a1', 'user-1'))

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(supabaseMock.from).toHaveBeenCalledWith('highlights')
    expect(listBuilder.eq).toHaveBeenCalledWith('article_id', 'a1')
    expect(result.current.highlights.map((h) => h.id)).toEqual(['h1', 'h2'])
  })

  it('creates a highlight with user_id and inserts it in reading order', async () => {
    const listBuilder = createQueryBuilder({
      data: [
        {
          id: 'h2',
          article_id: 'a1',
          user_id: 'user-1',
          text: 'Later',
          position_start: 40,
          position_end: 45,
          color: '#fef08a',
          note: null,
          created_at: '2026-12-15T00:00:00Z',
        },
      ],
      error: null,
    })
    const insertBuilder = createQueryBuilder(
      { data: null, error: null },
      {
        data: {
          id: 'h1',
          article_id: 'a1',
          user_id: 'user-1',
          text: 'Earlier',
          position_start: 4,
          position_end: 11,
          color: '#fef08a',
          note: null,
          created_at: '2026-12-15T00:02:00Z',
        },
        error: null,
      },
    )
    supabaseMock = createSupabaseMockSequence([listBuilder, insertBuilder])

    const { result } = renderHook(() => useHighlights('a1', 'user-1'))
    await waitFor(() => expect(result.current.loading).toBe(false))

    await act(async () => {
      const created = await result.current.createHighlight({
        text: 'Earlier',
        positionStart: 4,
        positionEnd: 11,
      })
      expect(created.id).toBe('h1')
    })

    expect(insertBuilder.insert).toHaveBeenCalledWith({
      article_id: 'a1',
      user_id: 'user-1',
      text: 'Earlier',
      position_start: 4,
      position_end: 11,
      color: '#fef08a',
      note: null,
    })
    expect(result.current.highlights.map((h) => h.id)).toEqual(['h1', 'h2'])
  })

  it('adds, edits, and deletes a note on a highlight', async () => {
    const listBuilder = createQueryBuilder({
      data: [
        {
          id: 'h1',
          article_id: 'a1',
          user_id: 'user-1',
          text: 'Quoted',
          position_start: 0,
          position_end: 6,
          color: '#fef08a',
          note: null,
          created_at: '2026-12-15T00:00:00Z',
        },
      ],
      error: null,
    })
    const addNoteBuilder = createQueryBuilder({ data: null, error: null })
    const clearNoteBuilder = createQueryBuilder({ data: null, error: null })
    supabaseMock = createSupabaseMockSequence([listBuilder, addNoteBuilder, clearNoteBuilder])

    const { result } = renderHook(() => useHighlights('a1', 'user-1'))
    await waitFor(() => expect(result.current.loading).toBe(false))

    await act(async () => {
      await result.current.updateHighlightNote('h1', '  Important point  ')
    })

    expect(addNoteBuilder.update).toHaveBeenCalledWith({ note: 'Important point' })
    expect(addNoteBuilder.eq).toHaveBeenCalledWith('id', 'h1')
    expect(result.current.highlights[0].note).toBe('Important point')

    await act(async () => {
      await result.current.updateHighlightNote('h1', '   ')
    })

    expect(clearNoteBuilder.update).toHaveBeenCalledWith({ note: null })
    expect(result.current.highlights[0].note).toBeNull()
  })

  it('deletes a highlight from Supabase and local state', async () => {
    const listBuilder = createQueryBuilder({
      data: [
        {
          id: 'h1',
          article_id: 'a1',
          user_id: 'user-1',
          text: 'Quoted',
          position_start: 0,
          position_end: 6,
          color: '#fef08a',
          note: null,
          created_at: '2026-12-15T00:00:00Z',
        },
      ],
      error: null,
    })
    const deleteBuilder = createQueryBuilder({ data: null, error: null })
    supabaseMock = createSupabaseMockSequence([listBuilder, deleteBuilder])

    const { result } = renderHook(() => useHighlights('a1', 'user-1'))
    await waitFor(() => expect(result.current.highlights).toHaveLength(1))

    await act(async () => {
      await result.current.deleteHighlight('h1')
    })

    expect(deleteBuilder.delete).toHaveBeenCalled()
    expect(deleteBuilder.eq).toHaveBeenCalledWith('id', 'h1')
    expect(result.current.highlights).toEqual([])
  })
})

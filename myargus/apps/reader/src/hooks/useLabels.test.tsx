import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createQueryBuilder, createSupabaseMockSequence } from '../test/mockSupabase'

let supabaseMock: ReturnType<typeof createSupabaseMockSequence>
vi.mock('../lib/supabase', () => ({
  get supabase() {
    return supabaseMock
  },
}))

import { useLabels } from './useLabels'

describe('useLabels', () => {
  it('loads labels ordered by name on mount', async () => {
    const listBuilder = createQueryBuilder({
      data: [{ id: '1', name: 'Tech', color: '#fff' }],
      error: null,
    })
    supabaseMock = createSupabaseMockSequence([listBuilder])

    const { result } = renderHook(() => useLabels())

    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(listBuilder.order).toHaveBeenCalledWith('name')
    expect(result.current.labels).toEqual([{ id: '1', name: 'Tech', color: '#fff' }])
  })

  it('creates a label and inserts it in sorted position', async () => {
    const listBuilder = createQueryBuilder({
      data: [{ id: '1', name: 'Zebra', color: '#000' }],
      error: null,
    })
    const insertBuilder = createQueryBuilder(
      { data: null, error: null },
      { data: { id: '2', name: 'Apple', color: '#fff' }, error: null },
    )
    supabaseMock = createSupabaseMockSequence([listBuilder, insertBuilder])

    const { result } = renderHook(() => useLabels())
    await waitFor(() => expect(result.current.labels).toHaveLength(1))

    await act(async () => {
      const label = await result.current.createLabel('Apple', '#fff', 'user-1')
      expect(label).toEqual({ id: '2', name: 'Apple', color: '#fff' })
    })

    expect(insertBuilder.insert).toHaveBeenCalledWith({ name: 'Apple', color: '#fff', user_id: 'user-1' })
    expect(result.current.labels.map(l => l.name)).toEqual(['Apple', 'Zebra'])
  })

  it('throws the database message when the insert is refused', async () => {
    const listBuilder = createQueryBuilder({ data: [], error: null })
    const insertBuilder = createQueryBuilder(
      { data: null, error: null },
      { data: null, error: { message: 'null value in column "user_id" violates not-null constraint' } },
    )
    supabaseMock = createSupabaseMockSequence([listBuilder, insertBuilder])

    const { result } = renderHook(() => useLabels())
    await waitFor(() => expect(result.current.loading).toBe(false))

    await act(async () => {
      await expect(result.current.createLabel('Apple', '#fff', 'user-1')).rejects.toThrow(
        'null value in column "user_id" violates not-null constraint',
      )
    })
    expect(result.current.labels).toEqual([])
  })

  it('throws when the delete fails and keeps the label in state', async () => {
    const listBuilder = createQueryBuilder({
      data: [{ id: '1', name: 'Tech', color: '#fff' }],
      error: null,
    })
    const deleteBuilder = createQueryBuilder({ data: null, error: { message: 'delete refused' } })
    supabaseMock = createSupabaseMockSequence([listBuilder, deleteBuilder])

    const { result } = renderHook(() => useLabels())
    await waitFor(() => expect(result.current.labels).toHaveLength(1))

    await act(async () => {
      await expect(result.current.deleteLabel('1')).rejects.toThrow('delete refused')
    })
    expect(result.current.labels).toHaveLength(1)
  })

  it('deletes a label from local state', async () => {
    const listBuilder = createQueryBuilder({
      data: [{ id: '1', name: 'Tech', color: '#fff' }],
      error: null,
    })
    const deleteBuilder = createQueryBuilder({ data: null, error: null })
    supabaseMock = createSupabaseMockSequence([listBuilder, deleteBuilder])

    const { result } = renderHook(() => useLabels())
    await waitFor(() => expect(result.current.labels).toHaveLength(1))

    await act(async () => {
      await result.current.deleteLabel('1')
    })

    expect(deleteBuilder.eq).toHaveBeenCalledWith('id', '1')
    expect(result.current.labels).toEqual([])
  })

  it('inserts only the added labels and deletes only the removed ones', async () => {
    const listBuilder = createQueryBuilder({ data: [], error: null })
    const currentBuilder = createQueryBuilder({ data: [{ label_id: 'label-a' }], error: null })
    const insertBuilder = createQueryBuilder({ data: null, error: null })
    const deleteBuilder = createQueryBuilder({ data: null, error: null })
    supabaseMock = createSupabaseMockSequence([listBuilder, currentBuilder, insertBuilder, deleteBuilder])

    const { result } = renderHook(() => useLabels())
    await waitFor(() => expect(result.current.loading).toBe(false))

    await act(async () => {
      await result.current.setArticleLabels('article-1', ['label-a', 'label-b'])
    })

    expect(insertBuilder.insert).toHaveBeenCalledWith([{ article_id: 'article-1', label_id: 'label-b' }])
    expect(deleteBuilder.in).not.toHaveBeenCalled()
  })

  it('deletes removed labels and skips the insert when clearing an article', async () => {
    const listBuilder = createQueryBuilder({ data: [], error: null })
    const currentBuilder = createQueryBuilder({ data: [{ label_id: 'label-a' }], error: null })
    const deleteBuilder = createQueryBuilder({ data: null, error: null })
    supabaseMock = createSupabaseMockSequence([listBuilder, currentBuilder, deleteBuilder])

    const { result } = renderHook(() => useLabels())
    await waitFor(() => expect(result.current.loading).toBe(false))

    await act(async () => {
      await result.current.setArticleLabels('article-1', [])
    })

    expect(deleteBuilder.eq).toHaveBeenCalledWith('article_id', 'article-1')
    expect(deleteBuilder.in).toHaveBeenCalledWith('label_id', ['label-a'])
    expect(deleteBuilder.insert).not.toHaveBeenCalled()
  })

  it('throws and leaves stored labels untouched when the insert fails', async () => {
    const listBuilder = createQueryBuilder({ data: [], error: null })
    const currentBuilder = createQueryBuilder({ data: [{ label_id: 'label-a' }], error: null })
    const insertBuilder = createQueryBuilder({ data: null, error: { message: 'insert failed' } })
    supabaseMock = createSupabaseMockSequence([listBuilder, currentBuilder, insertBuilder])

    const { result } = renderHook(() => useLabels())
    await waitFor(() => expect(result.current.loading).toBe(false))

    await act(async () => {
      await expect(result.current.setArticleLabels('article-1', ['label-a', 'label-b'])).rejects.toThrow(
        'insert failed',
      )
    })

    expect(insertBuilder.delete).not.toHaveBeenCalled()
  })

  it('throws when the delete of removed labels fails', async () => {
    const listBuilder = createQueryBuilder({ data: [], error: null })
    const currentBuilder = createQueryBuilder({ data: [{ label_id: 'label-a' }], error: null })
    const deleteBuilder = createQueryBuilder({ data: null, error: { message: 'delete failed' } })
    supabaseMock = createSupabaseMockSequence([listBuilder, currentBuilder, deleteBuilder])

    const { result } = renderHook(() => useLabels())
    await waitFor(() => expect(result.current.loading).toBe(false))

    await act(async () => {
      await expect(result.current.setArticleLabels('article-1', [])).rejects.toThrow('delete failed')
    })
  })
})

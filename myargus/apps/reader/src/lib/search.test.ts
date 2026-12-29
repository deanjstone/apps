import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createSupabaseMock } from '../test/mockSupabase'

const supabaseMock = createSupabaseMock({ data: [{ id: '1', url: 'https://example.com' }], error: null })

vi.mock('./supabase', () => ({
  get supabase() {
    return supabaseMock
  },
}))

import { searchArticles } from './search'

describe('searchArticles', () => {
  // The blank-query test asserts supabase was never asked; without this, a search made by an
  // earlier test failed it in shuffled order.
  beforeEach(() => {
    supabaseMock.schema.mockClear()
  })

  it('returns an empty array without querying supabase for a blank query', async () => {
    const result = await searchArticles('   ')

    expect(result).toEqual([])
    expect(supabaseMock.schema).not.toHaveBeenCalled()
  })

  it('runs a full-text search scoped to the reader schema and returns the rows', async () => {
    const result = await searchArticles('kubernetes')

    expect(supabaseMock.schema).toHaveBeenCalledWith('reader')
    expect(supabaseMock.from).toHaveBeenCalledWith('articles')
    expect(supabaseMock.builder.textSearch).toHaveBeenCalledWith('fts', 'kubernetes', {
      type: 'websearch',
      config: 'english',
    })
    expect(supabaseMock.builder.order).toHaveBeenCalledWith('saved_at', { ascending: false })
    expect(supabaseMock.builder.limit).toHaveBeenCalledWith(50)
    expect(result).toEqual([{ id: '1', url: 'https://example.com' }])
  })

  it('throws when supabase returns an error', async () => {
    const failing = createSupabaseMock({ data: null, error: { message: 'boom' } })
    supabaseMock.schema.mockImplementationOnce(failing.schema)

    await expect(searchArticles('kubernetes')).rejects.toEqual({ message: 'boom' })
  })
})

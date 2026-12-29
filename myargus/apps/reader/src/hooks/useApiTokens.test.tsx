import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createQueryBuilder, createSupabaseMockSequence } from '../test/mockSupabase'

let supabaseMock: ReturnType<typeof createSupabaseMockSequence>
vi.mock('../lib/supabase', () => ({
  get supabase() {
    return supabaseMock
  },
}))

import { useApiTokens } from './useApiTokens'

describe('useApiTokens', () => {
  beforeEach(() => {
    supabaseMock = createSupabaseMockSequence([createQueryBuilder({ data: [], error: null })])
  })

  it('lists the caller’s tokens, newest first, without the digest', async () => {
    const list = createQueryBuilder({
      data: [{ id: 't1', name: 'iPhone', created_at: '2026-12-12T00:00:00Z', last_used_at: null, revoked_at: null }],
      error: null,
    })
    supabaseMock = createSupabaseMockSequence([list])

    const { result } = renderHook(() => useApiTokens('user-1'))
    await waitFor(() => expect(result.current.loading).toBe(false))

    expect(supabaseMock.schema).toHaveBeenCalledWith('reader')
    expect(list.select).toHaveBeenCalledWith('id, name, created_at, last_used_at, revoked_at')
    expect(list.order).toHaveBeenCalledWith('created_at', { ascending: false })
    expect(result.current.tokens).toHaveLength(1)
  })

  it('surfaces a load error instead of pretending the list is empty', async () => {
    supabaseMock = createSupabaseMockSequence([createQueryBuilder({ data: null, error: { message: 'permission denied' } })])

    const { result } = renderHook(() => useApiTokens('user-1'))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current.error).toBe('permission denied')
  })

  it('stores only the digest, returns the plaintext once and prepends the row', async () => {
    const insert = createQueryBuilder(
      { data: null, error: null },
      { data: { id: 't1', name: 'iPhone', created_at: '2026-12-12T00:00:00Z', last_used_at: null, revoked_at: null }, error: null },
    )
    supabaseMock = createSupabaseMockSequence([createQueryBuilder({ data: [], error: null }), insert])

    const { result } = renderHook(() => useApiTokens('user-1'))
    await waitFor(() => expect(result.current.loading).toBe(false))

    let created!: Awaited<ReturnType<typeof result.current.createToken>>
    await act(async () => {
      created = await result.current.createToken('iPhone')
    })

    expect(created.token.startsWith('rdr_')).toBe(true)
    const inserted = insert.insert.mock.calls[0][0] as { user_id: string; name: string; token_hash: string }
    expect(inserted.user_id).toBe('user-1')
    expect(inserted.name).toBe('iPhone')
    expect(inserted.token_hash).toMatch(/^[0-9a-f]{64}$/)
    expect(inserted.token_hash).not.toContain(created.token)
    expect(result.current.tokens.map(t => t.id)).toEqual(['t1'])
  })

  it('revokes in place, keeping the row', async () => {
    const revoke = createQueryBuilder({ data: null, error: null })
    supabaseMock = createSupabaseMockSequence([
      createQueryBuilder({
        data: [{ id: 't1', name: 'iPhone', created_at: '2026-12-12T00:00:00Z', last_used_at: null, revoked_at: null }],
        error: null,
      }),
      revoke,
    ])

    const { result } = renderHook(() => useApiTokens('user-1'))
    await waitFor(() => expect(result.current.tokens).toHaveLength(1))

    await act(async () => {
      await result.current.revokeToken('t1')
    })

    expect(revoke.update).toHaveBeenCalledWith({ revoked_at: expect.any(String) })
    expect(revoke.eq).toHaveBeenCalledWith('id', 't1')
    expect(result.current.tokens[0].revoked_at).toEqual(expect.any(String))
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { Session } from '@supabase/supabase-js'
import type { PrefetchRequest } from '../lib/prefetch'
import { useOfflinePrefetch, type PrefetchWorkerLike } from './useOfflinePrefetch'

const SESSION = {
  access_token: 'user-jwt-1',
  user: { id: 'user-1', email: 'owner@example.com' },
} as Session

function setNavigatorOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    value: online,
  })
}

describe('useOfflinePrefetch', () => {
  let postMessage: ReturnType<typeof vi.fn<(message: PrefetchRequest) => void>>
  let terminate: ReturnType<typeof vi.fn<() => void>>
  let createWorker: ReturnType<typeof vi.fn<() => PrefetchWorkerLike>>

  beforeEach(() => {
    setNavigatorOnline(true)
    postMessage = vi.fn<(message: PrefetchRequest) => void>()
    terminate = vi.fn<() => void>()
    createWorker = vi.fn<() => PrefetchWorkerLike>(() => ({ postMessage, terminate }))
  })

  afterEach(() => {
    setNavigatorOnline(true)
  })

  it('does not start the worker when signed out', () => {
    renderHook(() =>
      useOfflinePrefetch(null, {
        supabaseUrl: 'https://example.supabase.co',
        anonKey: 'anon-key',
        createWorker,
      }),
    )

    expect(createWorker).not.toHaveBeenCalled()
    expect(postMessage).not.toHaveBeenCalled()
  })

  it('starts the worker after sign-in and sends supabaseUrl, anonKey and token', () => {
    const { rerender, unmount } = renderHook(
      ({ session }: { session: Session | null }) =>
        useOfflinePrefetch(session, {
          supabaseUrl: 'https://example.supabase.co',
          anonKey: 'anon-key',
          createWorker,
        }),
      { initialProps: { session: null as Session | null } },
    )

    expect(createWorker).not.toHaveBeenCalled()

    rerender({ session: SESSION })

    expect(createWorker).toHaveBeenCalledTimes(1)
    expect(postMessage).toHaveBeenCalledWith({
      supabaseUrl: 'https://example.supabase.co',
      anonKey: 'anon-key',
      token: 'user-jwt-1',
    })

    unmount()
    expect(terminate).toHaveBeenCalledTimes(1)
  })

  it('triggers prefetch on reconnect with the latest access token', () => {
    setNavigatorOnline(false)

    const { rerender } = renderHook(
      ({ session }: { session: Session | null }) =>
        useOfflinePrefetch(session, {
          supabaseUrl: 'https://example.supabase.co',
          anonKey: 'anon-key',
          createWorker,
        }),
      { initialProps: { session: SESSION } },
    )

    // Offline at sign-in: worker is ready but does not fetch until online.
    expect(createWorker).toHaveBeenCalledTimes(1)
    expect(postMessage).not.toHaveBeenCalled()

    // Token refreshes before reconnect.
    rerender({ session: { ...SESSION, access_token: 'user-jwt-2' } as Session })

    setNavigatorOnline(true)
    act(() => {
      window.dispatchEvent(new Event('online'))
    })

    expect(postMessage).toHaveBeenCalledTimes(1)
    expect(postMessage).toHaveBeenCalledWith({
      supabaseUrl: 'https://example.supabase.co',
      anonKey: 'anon-key',
      token: 'user-jwt-2',
    })
  })

  it('terminates the worker on sign-out and stops listening for reconnect', () => {
    const { rerender } = renderHook(
      ({ session }: { session: Session | null }) =>
        useOfflinePrefetch(session, {
          supabaseUrl: 'https://example.supabase.co',
          anonKey: 'anon-key',
          createWorker,
        }),
      { initialProps: { session: SESSION as Session | null } },
    )

    expect(postMessage).toHaveBeenCalledTimes(1)

    rerender({ session: null })
    expect(terminate).toHaveBeenCalledTimes(1)

    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    expect(postMessage).toHaveBeenCalledTimes(1)
  })
})

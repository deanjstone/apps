import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = () => void
interface Binding {
  event: string
  schema: string
  table: string
  filter?: string
  handler: Handler
}

function createFakeClient(userId: string | null = 'user-1') {
  const channels: { name: string; bindings: Binding[]; subscribed: boolean }[] = []
  const removeChannel = vi.fn()
  const client = {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: userId ? { user: { id: userId } } : null },
      })),
    },
    channel: vi.fn((name: string) => {
      const record = { name, bindings: [] as Binding[], subscribed: false }
      channels.push(record)
      const channel = {
        on(_type: string, config: Omit<Binding, 'handler'>, handler: Handler) {
          record.bindings.push({ ...config, handler })
          return channel
        },
        subscribe() {
          record.subscribed = true
          return channel
        },
      }
      return channel
    }),
    removeChannel,
  }
  return { client, channels, removeChannel }
}

let fake: ReturnType<typeof createFakeClient>
vi.mock('./supabase', () => ({
  get supabase() {
    return fake.client
  },
}))

import { subscribeToTables, useRealtimeRefresh } from './realtime'

beforeEach(() => {
  vi.useFakeTimers()
  fake = createFakeClient()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('subscribeToTables', () => {
  it('filters inserts and updates to the user, listens to deletes unfiltered', () => {
    subscribeToTables(fake.client as never, 'user-1', ['products', 'shopping_list'], () => {})

    const [channel] = fake.channels
    expect(channel.subscribed).toBe(true)
    const summary = channel.bindings.map(({ event, schema, table, filter }) => ({ event, schema, table, filter }))
    expect(summary).toEqual([
      { event: 'INSERT', schema: 'stockade', table: 'products', filter: 'user_id=eq.user-1' },
      { event: 'UPDATE', schema: 'stockade', table: 'products', filter: 'user_id=eq.user-1' },
      { event: 'DELETE', schema: 'stockade', table: 'products', filter: undefined },
      { event: 'INSERT', schema: 'stockade', table: 'shopping_list', filter: 'user_id=eq.user-1' },
      { event: 'UPDATE', schema: 'stockade', table: 'shopping_list', filter: 'user_id=eq.user-1' },
      { event: 'DELETE', schema: 'stockade', table: 'shopping_list', filter: undefined },
    ])
  })

  it('coalesces a burst of events into one refresh', () => {
    const onChange = vi.fn()
    subscribeToTables(fake.client as never, 'user-1', ['shopping_list'], onChange)
    const { bindings } = fake.channels[0]

    bindings[2].handler()
    bindings[2].handler()
    bindings[0].handler()
    expect(onChange).not.toHaveBeenCalled()

    vi.advanceTimersByTime(200)
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('removes the channel and drops a pending refresh on unsubscribe', () => {
    const onChange = vi.fn()
    const unsubscribe = subscribeToTables(fake.client as never, 'user-1', ['items'], onChange)
    fake.channels[0].bindings[0].handler()

    unsubscribe()
    vi.advanceTimersByTime(200)

    expect(fake.removeChannel).toHaveBeenCalledTimes(1)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('gives each subscription a distinct channel name', () => {
    subscribeToTables(fake.client as never, 'user-1', ['items'], () => {})
    subscribeToTables(fake.client as never, 'user-1', ['items'], () => {})
    expect(fake.channels[0].name).not.toBe(fake.channels[1].name)
  })
})

describe('useRealtimeRefresh', () => {
  it('subscribes for the signed-in user and unsubscribes on unmount', async () => {
    const onChange = vi.fn()
    const { unmount } = renderHook(() => useRealtimeRefresh(['products'], onChange))
    await act(async () => {})

    expect(fake.channels).toHaveLength(1)
    expect(fake.channels[0].bindings[0].filter).toBe('user_id=eq.user-1')

    fake.channels[0].bindings[1].handler()
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(onChange).toHaveBeenCalledTimes(1)

    unmount()
    expect(fake.removeChannel).toHaveBeenCalledTimes(1)
  })

  it('calls the latest callback without resubscribing', async () => {
    const first = vi.fn()
    const second = vi.fn()
    const { rerender } = renderHook(({ cb }) => useRealtimeRefresh(['items'], cb), {
      initialProps: { cb: first },
    })
    await act(async () => {})
    rerender({ cb: second })

    fake.channels[0].bindings[0].handler()
    act(() => {
      vi.advanceTimersByTime(200)
    })

    expect(fake.channels).toHaveLength(1)
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('does not subscribe when there is no session', async () => {
    fake = createFakeClient(null)
    renderHook(() => useRealtimeRefresh(['items'], () => {}))
    await act(async () => {})
    expect(fake.channels).toHaveLength(0)
  })

  it('does not subscribe if unmounted before the session resolves', async () => {
    const { unmount } = renderHook(() => useRealtimeRefresh(['items'], () => {}))
    unmount()
    await act(async () => {})
    expect(fake.channels).toHaveLength(0)
  })
})

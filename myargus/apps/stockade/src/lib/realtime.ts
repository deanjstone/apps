import { useEffect, useRef } from 'react'
import { supabase } from './supabase'

type RealtimeClient = Pick<typeof supabase, 'channel' | 'removeChannel'>

export type StockadeTable = 'products' | 'items' | 'shopping_list'

const REFRESH_DEBOUNCE_MS = 150

let channelCounter = 0

// Every event triggers a refetch rather than patching local state from the
// payload. With RLS on, `payload.old` only carries the primary key, and a page
// like Shopping joins `products` — a refetch is the only way to stay correct.
//
// DELETE events are subscribed unfiltered: Realtime can only filter deletes on
// tables with replica identity full, and RLS is not applied to them either. The
// cost is an occasional extra refetch, never a leak — the refetch itself is
// still RLS-scoped.
export function subscribeToTables(
  client: RealtimeClient,
  userId: string,
  tables: readonly StockadeTable[],
  onChange: () => void,
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null
  const scheduleRefresh = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      onChange()
    }, REFRESH_DEBOUNCE_MS)
  }

  channelCounter += 1
  const channel = client.channel(`stockade:${tables.join(',')}:${channelCounter}`)
  for (const table of tables) {
    const filter = `user_id=eq.${userId}`
    channel
      .on('postgres_changes', { event: 'INSERT', schema: 'stockade', table, filter }, scheduleRefresh)
      .on('postgres_changes', { event: 'UPDATE', schema: 'stockade', table, filter }, scheduleRefresh)
      .on('postgres_changes', { event: 'DELETE', schema: 'stockade', table }, scheduleRefresh)
  }
  channel.subscribe()

  return () => {
    if (timer) clearTimeout(timer)
    timer = null
    void client.removeChannel(channel)
  }
}

// Subscribes while the calling page is mounted. Pages are keyed by route in
// App.tsx, so a hash change unmounts the page and this tears the channel down.
export function useRealtimeRefresh(tables: readonly StockadeTable[], onChange: () => void): void {
  const onChangeRef = useRef(onChange)
  useEffect(() => {
    onChangeRef.current = onChange
  })

  const tablesKey = tables.join(',')
  useEffect(() => {
    let active = true
    let unsubscribe: (() => void) | null = null

    void supabase.auth.getSession().then(({ data }) => {
      const userId = data.session?.user.id
      if (!active || !userId) return
      unsubscribe = subscribeToTables(
        supabase,
        userId,
        tablesKey.split(',') as StockadeTable[],
        () => onChangeRef.current(),
      )
    })

    return () => {
      active = false
      unsubscribe?.()
    }
  }, [tablesKey])
}

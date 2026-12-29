import { useEffect, useRef } from 'react'
import type { Session } from '@supabase/supabase-js'
import type { PrefetchRequest } from '../lib/prefetch'

export interface PrefetchWorkerLike {
  postMessage: (message: PrefetchRequest) => void
  terminate: () => void
}

export type CreatePrefetchWorker = () => PrefetchWorkerLike | null

function defaultCreateWorker(): PrefetchWorkerLike | null {
  if (typeof Worker === 'undefined') return null
  return new Worker(new URL('../workers/prefetch.worker.ts', import.meta.url), { type: 'module' })
}

export interface OfflinePrefetchOptions {
  supabaseUrl?: string
  anonKey?: string
  createWorker?: CreatePrefetchWorker
}

export function useOfflinePrefetch(session: Session | null, options: OfflinePrefetchOptions = {}) {
  const supabaseUrl = options.supabaseUrl ?? import.meta.env.VITE_SUPABASE_URL
  const anonKey = options.anonKey ?? import.meta.env.VITE_SUPABASE_ANON_KEY
  const createWorker = options.createWorker ?? defaultCreateWorker

  const tokenRef = useRef<string | null>(session?.access_token ?? null)
  tokenRef.current = session?.access_token ?? null

  const createWorkerRef = useRef(createWorker)
  createWorkerRef.current = createWorker

  const userId = session?.user?.id ?? null

  useEffect(() => {
    if (!userId || !supabaseUrl || !anonKey) return

    const worker = createWorkerRef.current()
    if (!worker) return

    const trigger = () => {
      const token = tokenRef.current
      if (!token) return
      if (typeof navigator !== 'undefined' && !navigator.onLine) return
      worker.postMessage({ supabaseUrl, anonKey, token })
    }

    trigger()
    window.addEventListener('online', trigger)

    return () => {
      window.removeEventListener('online', trigger)
      worker.terminate()
    }
  }, [userId, supabaseUrl, anonKey])
}

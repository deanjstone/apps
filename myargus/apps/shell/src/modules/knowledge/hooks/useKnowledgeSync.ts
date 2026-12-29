import { useEffect, useRef } from 'react'
import type { Session } from '@supabase/supabase-js'
import { sync } from '../lib/sync'

// Syncs the local index with Supabase when the module opens, and again whenever the browser comes
// back online. The shell only mounts the module behind its sign-in gate, so the session is always
// there. The shell can hand the module a new session object on a token refresh, so only the first
// one per user syncs; the `online` handler reads the latest session.
export function useKnowledgeSync(session: Session): void {
  const latest = useRef(session)
  latest.current = session
  const userId = session.user.id

  useEffect(() => {
    if (navigator.onLine) sync(latest.current).catch(() => { /* non-fatal */ })
  }, [userId])

  useEffect(() => {
    const handleOnline = () => {
      sync(latest.current).catch(() => { /* non-fatal */ })
    }
    window.addEventListener('online', handleOnline)
    return () => window.removeEventListener('online', handleOnline)
  }, [])
}

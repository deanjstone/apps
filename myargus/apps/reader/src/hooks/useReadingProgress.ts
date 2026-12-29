import { useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'

export function useReadingProgress(articleId: string) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const updateProgress = useCallback((progressPercent: number) => {
    // Offline is read-only: never write or queue progress updates while offline.
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    // A non-finite percent, or 0, carries no position: an article opened at
    // the top must never overwrite its saved position with one of them.
    if (!Number.isFinite(progressPercent)) return
    const rounded = Math.round(progressPercent)
    if (rounded <= 0) return
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return
      const progress = Math.min(100, rounded)
      const updates: Record<string, unknown> = { reading_progress: progress }
      if (progress >= 95) updates.read_at = new Date().toISOString()
      await supabase.schema('reader').from('articles').update(updates).eq('id', articleId)
    }, 1000)
  }, [articleId])

  return { updateProgress }
}

import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

export interface Highlight {
  id: string
  article_id: string
  user_id: string
  text: string
  position_start: number | null
  position_end: number | null
  color: string
  note: string | null
  created_at: string
}

export interface CreateHighlightInput {
  text: string
  positionStart: number
  positionEnd: number
  note?: string | null
  color?: string
}

const HIGHLIGHT_SELECT = 'id, article_id, user_id, text, position_start, position_end, color, note, created_at'
const DEFAULT_HIGHLIGHT_COLOR = '#fef08a'

function sortHighlights(items: Highlight[]): Highlight[] {
  return [...items].sort((a, b) => {
    const startA = a.position_start ?? Number.MAX_SAFE_INTEGER
    const startB = b.position_start ?? Number.MAX_SAFE_INTEGER
    if (startA !== startB) return startA - startB
    return a.created_at.localeCompare(b.created_at)
  })
}

export function useHighlights(articleId: string | undefined, userId: string) {
  const [highlights, setHighlights] = useState<Highlight[]>([])
  const [loading, setLoading] = useState(Boolean(articleId))
  const [error, setError] = useState<string | null>(null)

  const fetchHighlights = useCallback(async () => {
    if (!articleId) {
      setHighlights([])
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    const { data, error: fetchError } = await supabase
      .schema('reader')
      .from('highlights')
      .select(HIGHLIGHT_SELECT)
      .eq('article_id', articleId)
      .order('created_at', { ascending: true })

    if (fetchError) {
      setError(fetchError.message)
    } else {
      setHighlights(sortHighlights((data ?? []) as Highlight[]))
    }
    setLoading(false)
  }, [articleId])

  useEffect(() => {
    void fetchHighlights()
  }, [fetchHighlights])

  async function createHighlight(input: CreateHighlightInput): Promise<Highlight> {
    if (!articleId) throw new Error('No article selected')
    const trimmedNote = input.note?.trim() ? input.note.trim() : null
    const { data, error: insertError } = await supabase
      .schema('reader')
      .from('highlights')
      .insert({
        article_id: articleId,
        user_id: userId,
        text: input.text,
        position_start: input.positionStart,
        position_end: input.positionEnd,
        color: input.color ?? DEFAULT_HIGHLIGHT_COLOR,
        note: trimmedNote,
      })
      .select(HIGHLIGHT_SELECT)
      .single()

    if (insertError || !data) throw insertError ?? new Error('Failed to create highlight')
    const created = data as Highlight
    setHighlights((prev) => sortHighlights([...prev, created]))
    return created
  }

  async function updateHighlightNote(id: string, note: string | null): Promise<void> {
    const normalised = note?.trim() ? note.trim() : null
    const { error: updateError } = await supabase
      .schema('reader')
      .from('highlights')
      .update({ note: normalised })
      .eq('id', id)

    if (updateError) throw updateError
    setHighlights((prev) => prev.map((h) => (h.id === id ? { ...h, note: normalised } : h)))
  }

  async function deleteHighlight(id: string): Promise<void> {
    const { error: deleteError } = await supabase
      .schema('reader')
      .from('highlights')
      .delete()
      .eq('id', id)

    if (deleteError) throw deleteError
    setHighlights((prev) => prev.filter((h) => h.id !== id))
  }

  return {
    highlights,
    loading,
    error,
    createHighlight,
    updateHighlightNote,
    deleteHighlight,
    refetch: fetchHighlights,
  }
}

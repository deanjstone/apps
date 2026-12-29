import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

export interface Label {
  id: string
  name: string
  color: string
}

export function useLabels() {
  const [labels, setLabels] = useState<Label[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase
      .schema('reader')
      .from('labels')
      .select('id, name, color')
      .order('name')
      .then(({ data }) => {
        setLabels((data ?? []) as Label[])
        setLoading(false)
      })
  }, [])

  const createLabel = useCallback(async (name: string, color: string, userId: string): Promise<Label> => {
    const { data, error } = await supabase
      .schema('reader')
      .from('labels')
      .insert({ name, color, user_id: userId })
      .select('id, name, color')
      .single()
    if (error) throw new Error(error.message)
    const label = data as Label
    setLabels(prev => [...prev, label].sort((a, b) => a.name.localeCompare(b.name)))
    return label
  }, [])

  const deleteLabel = useCallback(async (id: string) => {
    const { error } = await supabase.schema('reader').from('labels').delete().eq('id', id)
    if (error) throw new Error(error.message)
    setLabels(prev => prev.filter(l => l.id !== id))
  }, [])

  const getArticleLabels = useCallback(async (articleId: string): Promise<string[]> => {
    const { data } = await supabase
      .schema('reader')
      .from('article_labels')
      .select('label_id')
      .eq('article_id', articleId)
    return (data ?? []).map(r => r.label_id as string)
  }, [])

  const setArticleLabels = useCallback(async (articleId: string, labelIds: string[]) => {
    const { data: currentRows, error: readError } = await supabase
      .schema('reader')
      .from('article_labels')
      .select('label_id')
      .eq('article_id', articleId)
    if (readError) throw readError
    const currentIds = (currentRows ?? []).map(row => row.label_id as string)
    const addedIds = labelIds.filter(id => !currentIds.includes(id))
    const removedIds = currentIds.filter(id => !labelIds.includes(id))

    if (addedIds.length > 0) {
      const { error: insertError } = await supabase.schema('reader').from('article_labels').insert(
        addedIds.map(label_id => ({ article_id: articleId, label_id })),
      )
      if (insertError) throw insertError
    }
    if (removedIds.length > 0) {
      const { error: deleteError } = await supabase
        .schema('reader')
        .from('article_labels')
        .delete()
        .eq('article_id', articleId)
        .in('label_id', removedIds)
      if (deleteError) throw deleteError
    }
  }, [])

  return { labels, loading, createLabel, deleteLabel, getArticleLabels, setArticleLabels }
}

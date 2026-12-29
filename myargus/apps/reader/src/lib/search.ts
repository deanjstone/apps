import { supabase } from './supabase'
import type { Article } from '../hooks/useArticles'

export async function searchArticles(query: string): Promise<Article[]> {
  if (!query.trim()) return []

  const { data, error } = await supabase
    .schema('reader')
    .from('articles')
    .select('id, url, title, author, description, word_count, reading_time_mins, reading_progress, saved_at, read_at, is_archived, is_favorite, site_name, cover_image_url')
    .textSearch('fts', query, { type: 'websearch', config: 'english' })
    .order('saved_at', { ascending: false })
    .limit(50)

  if (error) throw error
  return (data ?? []) as Article[]
}

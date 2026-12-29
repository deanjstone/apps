import { useEffect, useState, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { cacheArticle, getAllCachedArticles, type CachedArticle } from '../lib/idb'
import type { SavedArticle } from '../lib/reader-api'

export interface Article {
  id: string
  url: string
  title: string | null
  author: string | null
  description: string | null
  word_count: number | null
  reading_time_mins: number | null
  reading_progress: number
  saved_at: string
  read_at: string | null
  is_archived: boolean
  is_favorite: boolean
  site_name: string | null
  cover_image_url: string | null
}

export type LibraryFilter = 'unread' | 'read' | 'archived' | 'favorites'

const ARTICLE_SELECT = 'id, url, title, author, description, word_count, reading_time_mins, reading_progress, saved_at, read_at, is_archived, is_favorite, site_name, cover_image_url'

const LABELLED_ARTICLE_SELECT = `${ARTICLE_SELECT}, article_labels!inner(label_id)`

type LabelledArticleRow = Article & { article_labels?: { label_id: string }[] }

function withoutLabelEmbed(row: LabelledArticleRow): Article {
  const { article_labels: _labelEmbed, ...article } = row
  return article
}

function toLabelledRows(data: unknown): LabelledArticleRow[] {
  return Array.isArray(data) ? (data as LabelledArticleRow[]) : []
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && !navigator.onLine
}

function cachedToArticle(cached: CachedArticle): Article {
  return {
    id: cached.supabase_id,
    url: cached.url,
    title: cached.title,
    author: cached.author ?? null,
    description: cached.description ?? null,
    word_count: cached.word_count ?? null,
    reading_time_mins: cached.reading_time_mins ?? null,
    reading_progress: cached.reading_progress ?? 0,
    saved_at: cached.saved_at,
    read_at: cached.read_at ?? null,
    is_archived: cached.is_archived ?? false,
    is_favorite: cached.is_favorite ?? false,
    site_name: cached.site_name ?? null,
    cover_image_url: cached.cover_image_url ?? null,
  }
}

async function loadCachedArticles(filter: LibraryFilter): Promise<Article[]> {
  const all = await getAllCachedArticles()
  return all.map(cachedToArticle).filter((article) => {
    if (filter === 'unread') return !article.is_archived && !article.read_at
    if (filter === 'read') return article.read_at !== null
    if (filter === 'archived') return article.is_archived
    if (filter === 'favorites') return article.is_favorite
    return true
  })
}

export function useArticles(filter: LibraryFilter = 'unread', labelId: string | null = null) {
  const [articles, setArticles] = useState<Article[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchArticles = useCallback(async () => {
    setLoading(true)
    setError(null)

    if (isOffline()) {
      const cached = await loadCachedArticles(filter)
      setArticles(cached)
      setLoading(false)
      return
    }

    try {
      let query = supabase
        .schema('reader')
        .from('articles')
        .select(labelId ? LABELLED_ARTICLE_SELECT : ARTICLE_SELECT)
        .order('saved_at', { ascending: false })
        .limit(100)

      if (labelId) {
        query = query.eq('article_labels.label_id', labelId)
      }

      if (filter === 'unread') {
        query = query.eq('is_archived', false).is('read_at', null)
      } else if (filter === 'read') {
        query = query.not('read_at', 'is', null)
      } else if (filter === 'archived') {
        query = query.eq('is_archived', true)
      } else if (filter === 'favorites') {
        query = query.eq('is_favorite', true)
      }

      const { data, error: fetchError } = await query
      if (fetchError) {
        // The offline cache ignores labels, so a label filter never falls back to it.
        const cached = labelId ? [] : await loadCachedArticles(filter)
        if (cached.length > 0) {
          setArticles(cached)
        } else {
          setError(fetchError.message)
        }
      } else {
        setArticles(toLabelledRows(data).map(withoutLabelEmbed))
      }
    } catch (err) {
      const cached = await loadCachedArticles(filter)
      if (cached.length > 0) {
        setArticles(cached)
      } else {
        setError(err instanceof Error ? err.message : 'Failed to load articles')
      }
    }
    setLoading(false)
  }, [filter, labelId])

  useEffect(() => {
    void fetchArticles()
  }, [fetchArticles])

  useEffect(() => {
    const handleOnline = () => {
      void fetchArticles()
    }
    window.addEventListener('online', handleOnline)
    return () => window.removeEventListener('online', handleOnline)
  }, [fetchArticles])

  // The Worker has already extracted and stored the article; the client only
  // caches the returned row for offline reading and refreshes the list.
  async function rememberSavedArticle(article: SavedArticle): Promise<void> {
    await cacheArticle({
      supabase_id: article.id,
      url: article.url,
      title: article.title,
      content_html: article.content_html ?? '',
      saved_at: article.saved_at,
    })

    await fetchArticles()
  }

  async function archiveArticle(id: string) {
    if (isOffline()) return
    await supabase.schema('reader').from('articles').update({ is_archived: true }).eq('id', id)
    setArticles(prev => prev.filter(a => a.id !== id))
  }

  async function toggleFavorite(id: string, current: boolean) {
    if (isOffline()) return
    await supabase.schema('reader').from('articles').update({ is_favorite: !current }).eq('id', id)
    setArticles(prev => prev.map(a => a.id === id ? { ...a, is_favorite: !current } : a))
  }

  async function deleteArticle(id: string) {
    if (isOffline()) return
    await supabase.schema('reader').from('articles').delete().eq('id', id)
    setArticles(prev => prev.filter(a => a.id !== id))
  }

  return {
    articles,
    loading,
    error,
    rememberSavedArticle,
    archiveArticle,
    toggleFavorite,
    deleteArticle,
    refetch: fetchArticles,
  }
}

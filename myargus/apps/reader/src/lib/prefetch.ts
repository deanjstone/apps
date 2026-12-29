import { cacheArticle, db } from './idb'

export const PREFETCH_LIMIT = 20

const PREFETCH_SELECT =
  'id,url,title,author,description,word_count,reading_time_mins,reading_progress,saved_at,read_at,is_archived,is_favorite,site_name,cover_image_url,published_at,content_html'

export interface PrefetchRequest {
  supabaseUrl: string
  anonKey: string
  token: string
}

export interface PrefetchResult {
  cached: number
  skipped: number
  ok: boolean
}

interface RemoteArticleRow {
  id: string
  url: string
  title: string | null
  author?: string | null
  description?: string | null
  word_count?: number | null
  reading_time_mins?: number | null
  reading_progress?: number | null
  saved_at: string
  read_at?: string | null
  is_archived?: boolean
  is_favorite?: boolean
  site_name?: string | null
  cover_image_url?: string | null
  published_at?: string | null
  content_html: string | null
}

export async function prefetchUnreadArticles(
  req: PrefetchRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<PrefetchResult> {
  try {
    const endpoint = `${req.supabaseUrl}/rest/v1/articles`
    const init = {
      headers: {
        Authorization: `Bearer ${req.token}`,
        apikey: req.anonKey,
        'Accept-Profile': 'reader',
      },
    }

    const listResponse = await fetchImpl(
      `${endpoint}?select=id&is_archived=eq.false&read_at=is.null&order=saved_at.desc&limit=${PREFETCH_LIMIT}`,
      init,
    )
    if (!listResponse.ok) {
      return { cached: 0, skipped: 0, ok: false }
    }

    const listed: { id: string }[] = await listResponse.json()
    // An article cached with an empty body (a paste save) still needs its body, so it does not count as cached.
    const cachedWithBody = await db.articles.filter((article) => article.content_html.trim() !== '').toArray()
    const cachedIds = new Set(cachedWithBody.map((article) => article.supabase_id))
    const missing = listed.filter(({ id }) => !cachedIds.has(id)).map(({ id }) => id)
    const skipped = listed.length - missing.length
    if (missing.length === 0) {
      return { cached: 0, skipped, ok: true }
    }

    // vite.config.ts keeps this URL shape out of the service worker cache; change both together.
    const response = await fetchImpl(
      `${endpoint}?select=${PREFETCH_SELECT}&id=in.(${missing.join(',')})&order=saved_at.desc`,
      init,
    )
    if (!response.ok) {
      return { cached: 0, skipped: 0, ok: false }
    }

    const articles: RemoteArticleRow[] = await response.json()
    for (const article of articles) {
      await cacheArticle({
        supabase_id: article.id,
        url: article.url,
        title: article.title,
        content_html: article.content_html ?? '',
        saved_at: article.saved_at,
        author: article.author ?? null,
        description: article.description ?? null,
        word_count: article.word_count ?? null,
        reading_time_mins: article.reading_time_mins ?? null,
        reading_progress: article.reading_progress ?? 0,
        read_at: article.read_at ?? null,
        is_archived: article.is_archived ?? false,
        is_favorite: article.is_favorite ?? false,
        site_name: article.site_name ?? null,
        cover_image_url: article.cover_image_url ?? null,
        published_at: article.published_at ?? null,
      })
    }

    return { cached: articles.length, skipped, ok: true }
  } catch {
    // Prefetch is best-effort — offline or transient errors must not surface as crashes.
    return { cached: 0, skipped: 0, ok: false }
  }
}

import Dexie, { type Table } from 'dexie'

export interface CachedArticle {
  id?: number
  supabase_id: string
  url: string
  title: string | null
  content_html: string
  saved_at: string
  author?: string | null
  description?: string | null
  word_count?: number | null
  reading_time_mins?: number | null
  reading_progress?: number | null
  read_at?: string | null
  is_archived?: boolean
  is_favorite?: boolean
  site_name?: string | null
  cover_image_url?: string | null
  published_at?: string | null
}

class ReaderDB extends Dexie {
  articles!: Table<CachedArticle>

  constructor() {
    super('reader')
    this.version(1).stores({
      articles: '++id, supabase_id, url, saved_at',
    })
  }
}

export const db = new ReaderDB()

export async function cacheArticle(article: CachedArticle) {
  const existing = await db.articles.where('supabase_id').equals(article.supabase_id).first()
  if (existing?.id != null) {
    await db.articles.update(existing.id, article)
  } else {
    await db.articles.add(article)
  }
}

export async function getCachedArticle(supabaseId: string) {
  return db.articles.where('supabase_id').equals(supabaseId).first()
}

export async function getAllCachedArticles() {
  return db.articles.orderBy('saved_at').reverse().toArray()
}

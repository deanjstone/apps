import type { ExtractResult } from './extract'

// Server-side storage for the reader, as the service role. The Worker is
// the only writer here: a save token names its user in `api_tokens`, and a signed-in
// Supabase session names it in the JWT subject, so `user_id` is never taken from the
// request body.

export type SupabaseAdmin = {
  url: string
  serviceRoleKey: string
}

export interface ArticleRow {
  id: string
  url: string
  title: string | null
  author: string | null
  description: string | null
  content_html: string | null
  word_count: number | null
  reading_time_mins: number | null
  saved_at: string
  site_name: string | null
  cover_image_url: string | null
  published_at: string | null
  reading_progress: number
  read_at: string | null
  is_archived: boolean
  is_favorite: boolean
}

const ARTICLE_COLUMNS = [
  'id',
  'url',
  'title',
  'author',
  'description',
  'content_html',
  'word_count',
  'reading_time_mins',
  'saved_at',
  'site_name',
  'cover_image_url',
  'published_at',
  'reading_progress',
  'read_at',
  'is_archived',
  'is_favorite',
].join(',')

export class SupabaseError extends Error {}

function headers(admin: SupabaseAdmin, extra: Record<string, string> = {}): Headers {
  return new Headers({
    apikey: admin.serviceRoleKey,
    Authorization: `Bearer ${admin.serviceRoleKey}`,
    'Accept-Profile': 'reader',
    'Content-Profile': 'reader',
    ...extra,
  })
}

function restUrl(admin: SupabaseAdmin, path: string): string {
  return `${admin.url.replace(/\/$/, '')}/rest/v1/${path}`
}

export async function findToken(admin: SupabaseAdmin, tokenHash: string): Promise<{ id: string; userId: string } | null> {
  const response = await fetch(
    restUrl(admin, `api_tokens?token_hash=eq.${encodeURIComponent(tokenHash)}&revoked_at=is.null&select=id,user_id&limit=1`),
    { headers: headers(admin) },
  )
  if (!response.ok) throw new SupabaseError(`token lookup failed (${response.status})`)

  const rows = (await response.json()) as { id: string; user_id: string }[]
  const row = rows[0]
  return row ? { id: row.id, userId: row.user_id } : null
}

export async function touchToken(admin: SupabaseAdmin, id: string): Promise<void> {
  const response = await fetch(restUrl(admin, `api_tokens?id=eq.${encodeURIComponent(id)}`), {
    method: 'PATCH',
    headers: headers(admin, { 'Content-Type': 'application/json', Prefer: 'return=minimal' }),
    body: JSON.stringify({ last_used_at: new Date().toISOString() }),
  })
  if (!response.ok) throw new SupabaseError(`token touch failed (${response.status})`)
}

// A book is a label (`reader.labels`), so a chapter saved under it shows in the
// library's label filter. Both writes are idempotent: the label is found or made, and
// the link is skipped when the article already carries it, so a re-save keeps its tags.
export async function labelArticle(admin: SupabaseAdmin, userId: string, articleId: string, name: string): Promise<void> {
  const labelResponse = await fetch(restUrl(admin, 'labels?on_conflict=user_id,name&select=id'), {
    method: 'POST',
    headers: headers(admin, {
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=representation',
    }),
    body: JSON.stringify({ user_id: userId, name }),
  })
  if (!labelResponse.ok) throw new SupabaseError(`label upsert failed (${labelResponse.status})`)

  const labels = (await labelResponse.json()) as { id: string }[]
  const label = labels[0]
  if (!label) throw new SupabaseError('label upsert returned no row')

  const linkResponse = await fetch(restUrl(admin, 'article_labels?on_conflict=article_id,label_id'), {
    method: 'POST',
    headers: headers(admin, {
      'Content-Type': 'application/json',
      Prefer: 'resolution=ignore-duplicates,return=minimal',
    }),
    body: JSON.stringify([{ article_id: articleId, label_id: label.id }]),
  })
  if (!linkResponse.ok) throw new SupabaseError(`label link failed (${linkResponse.status})`)
}

// `published_at` is whatever the page said; Postgres rejects a date it cannot cast,
// and that would fail the whole save. Keep a real date, drop the rest.
export function normalisePublishedAt(value: string | null): string | null {
  if (!value) return null
  const ms = Date.parse(value)
  return Number.isNaN(ms) ? null : new Date(ms).toISOString()
}

// Upserts on (user_id, url) with the extraction columns only. `saved_at`,
// `reading_progress`, `read_at`, `is_archived` and `is_favorite` are absent on
// purpose: PostgREST's merge-duplicates leaves columns the payload omits alone, so a
// URL that is already saved keeps its date, progress, tags and highlights.
export async function saveArticle(
  admin: SupabaseAdmin,
  userId: string,
  url: string,
  article: ExtractResult,
): Promise<ArticleRow> {
  const response = await fetch(restUrl(admin, `articles?on_conflict=user_id,url&select=${ARTICLE_COLUMNS}`), {
    method: 'POST',
    headers: headers(admin, {
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=representation',
    }),
    body: JSON.stringify({
      user_id: userId,
      url,
      title: article.title,
      author: article.author,
      description: article.description,
      content_html: article.content_html,
      content_text: article.content_text,
      word_count: article.word_count,
      reading_time_mins: article.reading_time_mins,
      site_name: article.site_name,
      cover_image_url: article.cover_image_url,
      published_at: normalisePublishedAt(article.published_at),
    }),
  })
  if (!response.ok) throw new SupabaseError(`save failed (${response.status})`)

  const rows = (await response.json()) as ArticleRow[]
  const row = rows[0]
  if (!row) throw new SupabaseError('save returned no row')
  return row
}

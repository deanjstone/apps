import { apiUrl } from '@/lib/links'

// The Worker base from the links registry. VITE_READER_API_ORIGIN replaces only the origin, for a local run.
const origin: string | undefined = import.meta.env.VITE_READER_API_ORIGIN
const READER_API_URL = apiUrl('reader-api', origin ? { origin } : undefined)

// The stored row the Worker returns from a save, so the client can cache it without
// a second read.
export interface SavedArticle {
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

async function postJson(path: string, url: string, token: string): Promise<Response> {
  return fetch(`${READER_API_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
    },
    body: JSON.stringify({ url }),
  })
}

function errorBody(text: string): string {
  try {
    const body = JSON.parse(text) as { error?: unknown }
    return typeof body.error === 'string' ? body.error : text
  } catch {
    return text
  }
}

// Extracts and stores in one request, on the Worker, so a Shortcut and the paste
// dialog share a path. A URL that is already saved is updated in place and keeps
// its reading state, tags and highlights.
export async function saveUrl(url: string, token: string): Promise<SavedArticle> {
  const response = await postJson('/save', url, token)

  if (!response.ok) {
    throw new Error(`Save failed (${response.status}): ${errorBody(await response.text())}`)
  }

  const body = (await response.json()) as { article: SavedArticle }
  return body.article
}

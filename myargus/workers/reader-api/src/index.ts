import { Hono, type Context } from 'hono'
import { cors } from 'hono/cors'
import { parseAllowedUserIds, verifySupabaseJwtSubject } from './auth'
import { extractArticle, extractMarkdown } from './extract'
import { findToken, labelArticle, saveArticle, SupabaseError, touchToken, type SupabaseAdmin } from './supabase'
import { appUrl } from '@/lib/links'

type Env = {
  SUPABASE_JWT_SECRET: string
  SUPABASE_URL: string
  SUPABASE_SERVICE_ROLE_KEY: string
  // Comma-separated Supabase user ids allowed to read and save (the owner).
  ALLOWED_USER_IDS: string
  ENVIRONMENT: string
  BROWSER: BrowserRun
}

// A save token is opaque, 32 random bytes behind a `rdr_` prefix. Only the
// Shortcut ever holds one, and /save is the only route that accepts it.
const SAVE_TOKEN_PREFIX = 'rdr_'

function authConfig(c: { env: Env }) {
  return {
    jwtSecret: c.env.SUPABASE_JWT_SECRET,
    jwksUri: c.env.SUPABASE_URL ? `${c.env.SUPABASE_URL}/auth/v1/.well-known/jwks.json` : undefined,
  }
}

// The one gate for a signed-in Supabase session: a valid `authenticated` token whose
// subject is on the owner allowlist. Returns the subject, or null to refuse.
async function allowedSubject(c: { env: Env }, authorization: string | undefined): Promise<string | null> {
  const subject = await verifySupabaseJwtSubject(authorization, authConfig(c))
  return subject !== null && parseAllowedUserIds(c.env.ALLOWED_USER_IDS).has(subject) ? subject : null
}

function isAllowedUser(c: { env: Env }, userId: string): boolean {
  return parseAllowedUserIds(c.env.ALLOWED_USER_IDS).has(userId)
}

function admin(c: { env: Env }): SupabaseAdmin {
  return { url: c.env.SUPABASE_URL, serviceRoleKey: c.env.SUPABASE_SERVICE_ROLE_KEY }
}

// Hands a background promise to the Worker so it finishes after the response. Hono's
// executionCtx getter throws when there is no Worker context (tests, direct calls),
// and then the promise simply runs on its own.
function keepAlive(c: Context<{ Bindings: Env }>, pending: Promise<unknown>): void {
  try {
    c.executionCtx.waitUntil(pending)
  } catch {
    // No execution context: nothing to extend.
  }
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

// A chapter the client already has: `url` names it, `title`, `content` (Markdown)
// and `book` (the label) are the rest. Any of the three makes it a chapter save.
type SaveBody = { url?: string; title?: unknown; content?: unknown; book?: unknown }

// The chapter's Markdown is capped so a save stays well inside a Worker's memory.
const MAX_CHAPTER_BYTES = 512 * 1024

async function readJson(c: { req: { json: () => Promise<unknown> } }): Promise<SaveBody | null> {
  try {
    return (await c.req.json()) as SaveBody
  } catch {
    return null
  }
}

function readUrl(body: SaveBody | null): string | null | 'invalid' {
  if (typeof body?.url !== 'string') return null
  const url = body.url.trim()
  if (!url) return null
  try {
    new URL(url)
  } catch {
    return 'invalid'
  }
  return url
}

function readText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const text = value.trim()
  return text ? text : null
}

function isChapterBody(body: SaveBody): boolean {
  return body.title !== undefined || body.content !== undefined || body.book !== undefined
}

const app = new Hono<{ Bindings: Env }>().basePath('/reader')

app.use(
  '*',
  cors({
    origin: (origin) => {
      const allowed = [new URL(appUrl('shell')).origin, 'http://localhost:5174', 'http://localhost:5173']
      return allowed.includes(origin) ? origin : allowed[0]
    },
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization'],
  }),
)

app.get('/health', (c) => c.json({ ok: true }))

app.post('/parse', async (c) => {
  if ((await allowedSubject(c, c.req.header('Authorization'))) === null) {
    return c.json({ error: 'Unauthorized' }, 401)
  }

  const body = await readJson(c)
  if (body === null) return c.json({ error: 'Invalid JSON body' }, 400)

  const url = readUrl(body)
  if (url === null) return c.json({ error: 'Missing url' }, 400)
  if (url === 'invalid') return c.json({ error: 'Invalid URL' }, 400)

  const extracted = await extractArticle(url, c.env.BROWSER)
  if (!extracted.ok) return c.json({ error: extracted.error }, extracted.status)
  return c.json(extracted.result)
})

// Save from the iOS share sheet, or from the paste dialog with a Supabase session.
// Either way the article is extracted and stored in one call, and a URL that is
// already saved is updated in place, keeping its reading state.
app.post('/save', async (c) => {
  if (!c.env.SUPABASE_SERVICE_ROLE_KEY) {
    return c.json({ error: 'Save is not configured' }, 500)
  }

  const authorization = c.req.header('Authorization')
  const credential = authorization?.startsWith('Bearer ') ? authorization.slice('Bearer '.length).trim() : ''

  let userId: string
  if (credential.startsWith(SAVE_TOKEN_PREFIX)) {
    let token: { id: string; userId: string } | null
    try {
      token = await findToken(admin(c), await sha256Hex(credential))
    } catch {
      return c.json({ error: 'Save is unavailable' }, 503)
    }
    if (!token || !isAllowedUser(c, token.userId)) return c.json({ error: 'Unauthorized' }, 401)
    userId = token.userId
    // Best effort: a failed touch never costs the save, but Settings still shows
    // whether the Shortcut has reached the Worker. It runs beside the save, not before it.
    keepAlive(c, touchToken(admin(c), token.id).catch(() => undefined))
  } else {
    const subject = await allowedSubject(c, authorization)
    if (!subject) return c.json({ error: 'Unauthorized' }, 401)
    userId = subject
  }

  const body = await readJson(c)
  if (body === null) return c.json({ error: 'Invalid JSON body' }, 400)

  const url = readUrl(body)
  if (url === null) return c.json({ error: 'Missing url' }, 400)
  if (url === 'invalid') return c.json({ error: 'Invalid URL' }, 400)

  if (isChapterBody(body)) return saveChapter(c, userId, url, body)

  const extracted = await extractArticle(url, c.env.BROWSER)
  if (!extracted.ok) return c.json({ error: extracted.error }, extracted.status)

  try {
    const article = await saveArticle(admin(c), userId, url, extracted.result)
    return c.json({ article })
  } catch (error) {
    if (error instanceof SupabaseError) return c.json({ error: 'Could not save article' }, 502)
    throw error
  }
})

// A chapter the client already holds: nothing is fetched, because the source site
// may block server-side fetches. The title and Markdown are stored as given, and the
// book is the article's label.
async function saveChapter(c: Context<{ Bindings: Env }>, userId: string, url: string, body: SaveBody) {
  const title = readText(body.title)
  if (!title) return c.json({ error: 'Missing title' }, 400)

  const markdown = readText(body.content)
  if (!markdown) return c.json({ error: 'Missing content' }, 400)

  const book = readText(body.book)
  if (!book) return c.json({ error: 'Missing book' }, 400)

  if (new TextEncoder().encode(markdown).byteLength > MAX_CHAPTER_BYTES) {
    return c.json({ error: 'Content too large' }, 413)
  }

  const article = { ...extractMarkdown(markdown, url), title }

  try {
    const saved = await saveArticle(admin(c), userId, url, article)
    await labelArticle(admin(c), userId, saved.id, book)
    return c.json({ article: saved })
  } catch (error) {
    if (error instanceof SupabaseError) return c.json({ error: 'Could not save article' }, 502)
    throw error
  }
}

export default app

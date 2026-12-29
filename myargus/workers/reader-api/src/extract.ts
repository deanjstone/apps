import { parseHTML } from 'linkedom'
import Defuddle from 'defuddle'
import { marked } from 'marked'
import { appUrl } from '@/lib/links'

export type ExtractResult = {
  title: string | null
  author: string | null
  description: string | null
  content_html: string
  content_text: string
  word_count: number
  reading_time_mins: number
  site_name: string | null
  cover_image_url: string | null
  published_at: string | null
}

export type ExtractOutcome =
  | { ok: true; result: ExtractResult }
  | { ok: false; status: 502; error: string }

function isDegenerateExtraction(rawHtml: string, wordCount: number): boolean {
  const hasStreamingArtifacts = /<template[^>]*id="[BS]:/i.test(rawHtml) || /<!--\$\?-->/.test(rawHtml)
  return hasStreamingArtifacts && wordCount < 100
}

// Elements that never belong in stored article HTML. Defuddle keeps an iframe, so
// they are removed from the document before it runs.
const FORBIDDEN_ELEMENTS = 'script,style,iframe,object,embed'

type ParsedDocument = ReturnType<typeof parseHTML>['document']

function parseDocument(document: ParsedDocument, url: string): ExtractResult {
  const parsed = new Defuddle(document, { url }).parse()

  const contentText = (parsed.content ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()
  const wordCount = parsed.wordCount ?? (contentText ? contentText.split(/\s+/).filter(Boolean).length : 0)
  const readingTimeMins = Math.max(1, Math.round(wordCount / 238))

  return {
    title: parsed.title || null,
    author: parsed.author || null,
    description: parsed.description || null,
    content_html: parsed.content ?? '',
    content_text: contentText,
    word_count: wordCount,
    reading_time_mins: readingTimeMins,
    site_name: parsed.site || null,
    cover_image_url: parsed.image || null,
    published_at: parsed.published || null,
  }
}

function extract(rawHtml: string, url: string): { result: ExtractResult; degenerate: boolean } {
  const { document } = parseHTML(rawHtml)
  const result = parseDocument(document, url)
  return { result, degenerate: isDegenerateExtraction(rawHtml, result.word_count) }
}

// A chapter the client already has as Markdown (`/save` with `content`): it is
// rendered to HTML and cleaned by the same Defuddle pass as a fetched page, with
// forbidden elements removed first. Nothing is fetched.
export function extractMarkdown(markdown: string, url: string): ExtractResult {
  const html = marked.parse(markdown, { async: false, gfm: true })
  const { document } = parseHTML(`<!DOCTYPE html><html><body><article>${html}</article></body></html>`)
  for (const element of document.querySelectorAll(FORBIDDEN_ELEMENTS)) element.remove()
  return parseDocument(document, url)
}

// One fetch and extraction path for `/parse` and `/save`: the browser render is a
// fallback for pages that stream their article body in (a short extract with
// streaming artifacts), never a second attempt after a failed fetch.
export async function extractArticle(url: string, browser: BrowserRun): Promise<ExtractOutcome> {
  let html: string
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': `Mozilla/5.0 (compatible; myargus-reader/1.0; +${appUrl('reader')})`,
        'Accept': 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
    })
    if (!response.ok) {
      return { ok: false, status: 502, error: `Fetch failed: ${response.status} ${response.statusText}` }
    }
    html = await response.text()
  } catch (err) {
    return { ok: false, status: 502, error: `Network error: ${String(err)}` }
  }

  const first = extract(html, url)

  if (!first.degenerate) {
    return { ok: true, result: first.result }
  }

  try {
    const rendered = await browser.quickAction('content', {
      url,
      gotoOptions: { waitUntil: 'networkidle2', timeout: 30000 },
    })
    if (!rendered.ok) {
      return { ok: true, result: first.result }
    }
    const renderedBody = (await rendered.json()) as BrowserRunContentSuccessResponse
    const second = extract(renderedBody.result, url)
    return { ok: true, result: second.degenerate ? first.result : second.result }
  } catch {
    return { ok: true, result: first.result }
  }
}

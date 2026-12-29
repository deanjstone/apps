import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { createQueryBuilder } from '../test/mockSupabase'
import { ThemeProvider } from '../hooks/theme-context'

let supabaseMock: { schema: ReturnType<typeof vi.fn>; from: ReturnType<typeof vi.fn>; auth: { signOut: ReturnType<typeof vi.fn> } }
vi.mock('../lib/supabase', () => ({
  get supabase() {
    return supabaseMock
  },
}))
vi.mock('../lib/idb', () => ({ getCachedArticle: vi.fn(), cacheArticle: vi.fn() }))

import ArticleReader from './ArticleReader'
import { cacheArticle, getCachedArticle } from '../lib/idb'

const SESSION = { user: { id: 'user-1', email: 'owner@example.com' } } as Session

const ARTICLE = {
  id: 'a1',
  url: 'https://example.com/post',
  title: 'A long read',
  author: 'Ada',
  published_at: '2026-10-01T00:00:00Z',
  reading_time_mins: 7,
  content_html: '<p>Body text</p><script>window.__xss = 1</script>',
  is_favorite: false,
  is_archived: false,
  site_name: 'Example',
}

function useBuilders(...builders: ReturnType<typeof createQueryBuilder>[]) {
  const emptyBuilder = createQueryBuilder({ data: [], error: null })
  let articleCall = 0
  const from = vi.fn((table: string) => {
    if (table === 'articles') {
      return builders[Math.min(articleCall++, builders.length - 1)]
    }
    return emptyBuilder
  })
  supabaseMock = {
    schema: vi.fn(() => ({ from })),
    from,
    auth: { signOut: vi.fn() },
  }
}

function renderArticle() {
  return render(
    <MemoryRouter basename="/reader" initialEntries={['/reader/article/a1']}>
      <ThemeProvider>
        <Routes>
          <Route path="/article/:id" element={<ArticleReader session={SESSION} />} />
          <Route path="/" element={<p>library page</p>} />
        </Routes>
      </ThemeProvider>
    </MemoryRouter>,
  )
}

let scrollToMock: ReturnType<typeof vi.fn>
let scrollYValue = 0

function stubArticleDimensions() {
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { configurable: true, get: () => 2000 })
  Object.defineProperty(HTMLElement.prototype, 'offsetTop', { configurable: true, get: () => 100 })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 })
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => scrollYValue })
}

beforeEach(() => {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true })
  vi.mocked(getCachedArticle).mockReset().mockResolvedValue(undefined)
  vi.mocked(cacheArticle).mockReset().mockResolvedValue(undefined)
  localStorage.clear()
  scrollYValue = 0
  scrollToMock = vi.fn()
  Object.defineProperty(window, 'scrollTo', { configurable: true, writable: true, value: scrollToMock })
})

afterEach(() => {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true })
  document.documentElement.removeAttribute('data-reading-theme')
  document.documentElement.removeAttribute('data-font')
  document.cookie = 'ds-reading-theme=; Max-Age=0; Path=/'
  // Remove the own-property stubs so later tests see jsdom's own values again.
  delete (HTMLElement.prototype as { scrollHeight?: unknown }).scrollHeight
  delete (HTMLElement.prototype as { offsetTop?: unknown }).offsetTop
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 })
  Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 })
})

describe('ArticleReader', () => {
  it('shows the article under one h1, with its byline and reading time', async () => {
    useBuilders(createQueryBuilder({ data: null, error: null }, { data: ARTICLE, error: null }))
    renderArticle()

    expect(await screen.findByRole('heading', { level: 1, name: 'A long read' })).toBeInTheDocument()
    expect(screen.getByText('Body text')).toBeInTheDocument()
    for (const part of ['Ada', 'Example', '7 min read']) expect(screen.getByText(part)).toBeInTheDocument()
    expect(document.querySelector('script')).toBeNull()
  })

  it('reads in focus mode: no header, the favourite and original links sit with the article', async () => {
    useBuilders(createQueryBuilder({ data: null, error: null }, { data: ARTICLE, error: null }))
    renderArticle()
    await screen.findByRole('heading', { level: 1 })
    expect(document.querySelector('[data-slot="app-shell-header"]')).toBeNull()
    expect(document.querySelector('[data-slot="app-shell-focus-back"]')).not.toBeNull()
    const actions = document.querySelector('[data-slot="article-actions"]') as HTMLElement
    expect(within(actions).getByRole('button', { name: 'Add to favorites' })).toBeInTheDocument()
    expect(within(actions).getByRole('link', { name: 'Open original' })).toHaveClass('size-11')
    expect(within(actions).getByRole('button', { name: 'Add to favorites' })).toHaveClass('size-11')
  })

  it('keeps a copy for offline reading', async () => {
    useBuilders(createQueryBuilder({ data: null, error: null }, { data: ARTICLE, error: null }))
    renderArticle()
    await screen.findByText('Body text')

    expect(cacheArticle).toHaveBeenCalledWith(expect.objectContaining({ supabase_id: 'a1', title: 'A long read' }))
  })

  it('links back to the library and out to the original', async () => {
    useBuilders(createQueryBuilder({ data: null, error: null }, { data: ARTICLE, error: null }))
    renderArticle()
    await screen.findByText('Body text')

    expect(screen.getByRole('link', { name: 'Back to library' })).toHaveAttribute('href', '/reader')
    const original = screen.getByRole('link', { name: 'Open original' })
    expect(original).toHaveAttribute('href', 'https://example.com/post')
    expect(original).toHaveAttribute('target', '_blank')
    expect(original).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('toggles the favourite and stores it', async () => {
    const articleBuilder = createQueryBuilder({ data: null, error: null }, { data: ARTICLE, error: null })
    const updateBuilder = createQueryBuilder({ data: null, error: null })
    useBuilders(articleBuilder, updateBuilder)
    renderArticle()
    await screen.findByText('Body text')

    await userEvent.click(screen.getByRole('button', { name: 'Add to favorites' }))

    expect(screen.getByRole('button', { name: 'Remove from favorites' })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(updateBuilder.update).toHaveBeenCalledWith({ is_favorite: true }))
    expect(updateBuilder.eq).toHaveBeenCalledWith('id', 'a1')
  })

  it('falls back to the cached copy when the fetch fails', async () => {
    useBuilders(createQueryBuilder({ data: null, error: null }, { data: null, error: { message: 'Failed to fetch' } }))
    vi.mocked(getCachedArticle).mockResolvedValue({
      supabase_id: 'a1',
      url: 'https://example.com/post',
      title: 'Cached read',
      content_html: '<p>Cached body</p>',
      saved_at: '2026-10-01T00:00:00Z',
    })
    renderArticle()

    expect(await screen.findByRole('heading', { level: 1, name: 'Cached read' })).toBeInTheDocument()
    expect(screen.getByText('Cached body')).toBeInTheDocument()
  })

  it('says so when the article is neither online nor cached, and offers the library', async () => {
    useBuilders(createQueryBuilder({ data: null, error: null }, { data: null, error: { message: 'not found' } }))
    renderArticle()

    expect(await screen.findByText('Article not found')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Go to library' }))
    expect(await screen.findByText('library page')).toBeInTheDocument()
  })

  it('shows a loading state while the article is fetched', () => {
    useBuilders(createQueryBuilder({ data: null, error: null }, { data: ARTICLE, error: null }))
    renderArticle()
    expect(screen.getByRole('status', { name: 'Loading article' })).toBeInTheDocument()
  })

  it('reopens an article at its saved position', async () => {
    stubArticleDimensions()
    const saved = { ...ARTICLE, reading_progress: 42, read_at: null }
    useBuilders(createQueryBuilder({ data: null, error: null }, { data: saved, error: null }))
    renderArticle()
    await screen.findByText('Body text')

    // 100 (offsetTop) + 42% of 2000 (scrollHeight) - 800 (innerHeight) = 140.
    await waitFor(() => expect(scrollToMock).toHaveBeenCalledWith(expect.objectContaining({ top: 140 })))
  })

  it('opens a finished article at the top', async () => {
    stubArticleDimensions()
    const finished = { ...ARTICLE, reading_progress: 100, read_at: '2026-10-02T00:00:00Z' }
    useBuilders(createQueryBuilder({ data: null, error: null }, { data: finished, error: null }))
    renderArticle()
    await screen.findByText('Body text')

    await waitFor(() => expect(scrollToMock).toHaveBeenCalledWith(expect.objectContaining({ top: 0 })))
  })

  it('does not save a position while the restore scroll is being applied', async () => {
    stubArticleDimensions()
    const rafCallbacks: FrameRequestCallback[] = []
    const realRequestAnimationFrame = window.requestAnimationFrame
    window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
      rafCallbacks.push(callback)
      return rafCallbacks.length
    }) as typeof window.requestAnimationFrame
    const articleBuilder = createQueryBuilder({ data: null, error: null }, { data: { ...ARTICLE, reading_progress: 42, read_at: null }, error: null })
    const updateBuilder = createQueryBuilder({ data: null, error: null })
    useBuilders(articleBuilder, updateBuilder)
    renderArticle()
    await screen.findByText('Body text')

    // The restore has queued its frame but not applied it: a scroll event now
    // (the browser at a stale position) must not overwrite the saved 42%.
    scrollYValue = 140
    fireEvent.scroll(window)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1100))
    })
    expect(updateBuilder.update).not.toHaveBeenCalled()

    // Once the restore frame applies, ordinary scrolling saves again.
    window.requestAnimationFrame = realRequestAnimationFrame
    for (const callback of rafCallbacks) callback(0)
    fireEvent.scroll(window)
    await waitFor(() => expect(updateBuilder.update).toHaveBeenCalledWith({ reading_progress: 42 }))
    expect(updateBuilder.eq).toHaveBeenCalledWith('id', 'a1')
  })

  it('applies the default reading view and reading theme on open', async () => {
    useBuilders(createQueryBuilder({ data: null, error: null }, { data: ARTICLE, error: null }))
    renderArticle()
    await screen.findByText('Body text')

    const content = document.querySelector('.article-prose') as HTMLElement
    expect(content).toHaveAttribute('data-slot', 'reading-card')
    expect(content).not.toHaveAttribute('data-reading-theme')
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-reading-theme', 'light'))
    expect(content.style.fontSize).toBe('1rem')
  })

  it('changes theme, font, text size and line spacing from the article view and applies the theme to the whole app', async () => {
    useBuilders(createQueryBuilder({ data: null, error: null }, { data: ARTICLE, error: null }))
    renderArticle()
    await screen.findByText('Body text')
    const content = document.querySelector('.article-prose') as HTMLElement

    await userEvent.click(screen.getByRole('button', { name: 'Reading settings' }))
    const panel = await screen.findByRole('dialog')
    await userEvent.click(within(panel).getByRole('button', { name: 'Sepia' }))
    await userEvent.click(within(panel).getByRole('button', { name: 'Aspekta + Azeret Mono' }))
    await userEvent.click(within(panel).getByRole('button', { name: 'Large' }))
    await userEvent.click(within(panel).getByRole('button', { name: 'Relaxed' }))

    expect(document.documentElement).toHaveAttribute('data-reading-theme', 'sepia')
    expect(localStorage.getItem('ds-reading-theme')).toBe('sepia')
    expect(content).toHaveAttribute('data-font', 'aspekta')
    expect(content.style.fontSize).toBe('1.125rem')
    expect(content.style.getPropertyValue('--reading-line-height')).toBe('2')
    expect(JSON.parse(localStorage.getItem('reader-reading-view') ?? '{}')).toEqual({
      theme: 'sepia',
      font: 'aspekta',
      textSize: 'large',
      lineSpacing: 'relaxed',
    })
  })

  it('restores persisted reading settings on the next open, including an older saved theme', async () => {
    localStorage.setItem(
      'reader-reading-view',
      JSON.stringify({ theme: 'night', font: 'default', textSize: 'small', lineSpacing: 'compact' }),
    )
    useBuilders(createQueryBuilder({ data: null, error: null }, { data: ARTICLE, error: null }))
    renderArticle()
    await screen.findByText('Body text')

    const content = document.querySelector('.article-prose') as HTMLElement
    await waitFor(() => expect(document.documentElement).toHaveAttribute('data-reading-theme', 'night'))
    expect(localStorage.getItem('ds-reading-theme')).toBe('night')
    expect(content.style.fontSize).toBe('0.875rem')
    expect(content.style.getPropertyValue('--reading-line-height')).toBe('1.55')
  })

  it('restores saved highlights on load and lets the reader add, edit, and delete a note or delete the highlight', async () => {
    const existingHighlight = {
      id: 'h1',
      article_id: 'a1',
      user_id: 'user-1',
      text: 'Body',
      position_start: 0,
      position_end: 4,
      color: '#fef08a',
      note: null,
      created_at: '2026-12-15T00:00:00Z',
    }
    const emptyBuilder = createQueryBuilder({ data: [], error: null })
    const articleBuilder = createQueryBuilder({ data: null, error: null }, { data: ARTICLE, error: null })
    const highlightsBuilder = createQueryBuilder({ data: [existingHighlight], error: null })
    const updateNoteBuilder = createQueryBuilder({ data: null, error: null })
    const clearNoteBuilder = createQueryBuilder({ data: null, error: null })
    const deleteHighlightBuilder = createQueryBuilder({ data: null, error: null })
    const fromQueue = {
      articles: [articleBuilder],
      highlights: [highlightsBuilder, updateNoteBuilder, clearNoteBuilder, deleteHighlightBuilder],
      labels: [emptyBuilder],
      article_labels: [emptyBuilder],
    }
    const counts: Record<string, number> = {}
    const from = vi.fn((table: keyof typeof fromQueue) => {
      const list = fromQueue[table] ?? [emptyBuilder]
      const idx = counts[table] ?? 0
      counts[table] = idx + 1
      return list[Math.min(idx, list.length - 1)]
    })
    supabaseMock = {
      schema: vi.fn(() => ({ from })),
      from,
      auth: { signOut: vi.fn() },
    }

    renderArticle()
    await screen.findByText('Body')

    const mark = document.querySelector('mark[data-highlight-id="h1"]') as HTMLElement
    expect(mark).not.toBeNull()
    expect(mark.textContent).toBe('Body')

    // Tap the highlight to open the sheet and add a note
    await userEvent.click(mark)
    const sheet = await screen.findByRole('dialog')
    const textarea = within(sheet).getByRole('textbox', { name: 'Highlight note' })
    await userEvent.type(textarea, 'Key takeaway')
    await userEvent.click(within(sheet).getByRole('button', { name: 'Save note' }))

    await waitFor(() => expect(updateNoteBuilder.update).toHaveBeenCalledWith({ note: 'Key takeaway' }))
    expect(await within(sheet).findByText('Key takeaway')).toBeInTheDocument()
    expect(document.querySelector('mark[data-highlight-id="h1"]')).toHaveAttribute('data-has-note', 'true')

    // Delete the note
    await userEvent.click(within(sheet).getByRole('button', { name: 'Delete note' }))
    await waitFor(() => expect(clearNoteBuilder.update).toHaveBeenCalledWith({ note: null }))
    expect(within(sheet).queryByText('Key takeaway')).toBeNull()

    // Delete the highlight
    await userEvent.click(within(sheet).getByRole('button', { name: 'Delete highlight' }))
    await waitFor(() => expect(deleteHighlightBuilder.delete).toHaveBeenCalled())
    expect(document.querySelector('mark[data-highlight-id="h1"]')).toBeNull()
  })

  it('creates a highlight from selected article text', async () => {
    const emptyBuilder = createQueryBuilder({ data: [], error: null })
    const articleBuilder = createQueryBuilder({ data: null, error: null }, { data: ARTICLE, error: null })
    const insertHighlightBuilder = createQueryBuilder(
      { data: null, error: null },
      {
        data: {
          id: 'h-new',
          article_id: 'a1',
          user_id: 'user-1',
          text: 'Body',
          position_start: 0,
          position_end: 4,
          color: '#fef08a',
          note: null,
          created_at: '2026-12-15T00:00:00Z',
        },
        error: null,
      },
    )
    const fromQueue = {
      articles: [articleBuilder],
      highlights: [emptyBuilder, insertHighlightBuilder],
      labels: [emptyBuilder],
      article_labels: [emptyBuilder],
    }
    const counts: Record<string, number> = {}
    const from = vi.fn((table: keyof typeof fromQueue) => {
      const list = fromQueue[table] ?? [emptyBuilder]
      const idx = counts[table] ?? 0
      counts[table] = idx + 1
      return list[Math.min(idx, list.length - 1)]
    })
    supabaseMock = {
      schema: vi.fn(() => ({ from })),
      from,
      auth: { signOut: vi.fn() },
    }

    renderArticle()
    const bodyParagraph = await screen.findByText('Body text')

    const range = document.createRange()
    range.setStart(bodyParagraph.firstChild!, 0)
    range.setEnd(bodyParagraph.firstChild!, 4)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    fireEvent(document, new Event('selectionchange'))

    const bar = await screen.findByRole('region', { name: 'Text selection actions' })
    await userEvent.click(within(bar).getByRole('button', { name: 'Highlight' }))

    await waitFor(() =>
      expect(insertHighlightBuilder.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          article_id: 'a1',
          user_id: 'user-1',
          text: 'Body',
          position_start: 0,
          position_end: 4,
        }),
      ),
    )
    expect(document.querySelector('mark[data-highlight-id="h-new"]')?.textContent).toBe('Body')
  })

  it('keeps the article text nodes when a selection change re-renders the reader', async () => {
    const emptyBuilder = createQueryBuilder({ data: [], error: null })
    const articleBuilder = createQueryBuilder({ data: null, error: null }, { data: ARTICLE, error: null })
    const fromQueue = {
      articles: [articleBuilder],
      highlights: [emptyBuilder],
      labels: [emptyBuilder],
      article_labels: [emptyBuilder],
    }
    const counts: Record<string, number> = {}
    const from = vi.fn((table: keyof typeof fromQueue) => {
      const list = fromQueue[table] ?? [emptyBuilder]
      const idx = counts[table] ?? 0
      counts[table] = idx + 1
      return list[Math.min(idx, list.length - 1)]
    })
    supabaseMock = {
      schema: vi.fn(() => ({ from })),
      from,
      auth: { signOut: vi.fn() },
    }

    renderArticle()
    const bodyParagraph = await screen.findByText('Body text')
    const liveTextNode = bodyParagraph.firstChild!

    const range = document.createRange()
    range.setStart(liveTextNode, 0)
    range.setEnd(liveTextNode, 4)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    await act(async () => {
      fireEvent(document, new Event('selectionchange'))
    })

    await screen.findByRole('region', { name: 'Text selection actions' })
    expect(screen.getByText('Body text')).toBe(bodyParagraph)
    expect(bodyParagraph.firstChild).toBe(liveTextNode)
    expect(selection.rangeCount).toBe(1)
    expect(selection.getRangeAt(0).startContainer).toBe(liveTextNode)
  })

  it('assigns multiple labels to an article and persists them', async () => {
    const emptyBuilder = createQueryBuilder({ data: [], error: null })
    const articleBuilder = createQueryBuilder({ data: null, error: null }, { data: ARTICLE, error: null })
    const labelsBuilder = createQueryBuilder({
      data: [
        { id: 'l1', name: 'Design', color: '#8b5cf6' },
        { id: 'l2', name: 'Tools', color: '#14b8a6' },
      ],
      error: null,
    })
    const initialArticleLabels = createQueryBuilder({ data: [], error: null })
    const deleteLabels1 = createQueryBuilder({ data: null, error: null })
    const insertLabels1 = createQueryBuilder({ data: null, error: null })
    const deleteLabels2 = createQueryBuilder({ data: null, error: null })
    const insertLabels2 = createQueryBuilder({ data: null, error: null })
    const fromQueue = {
      articles: [articleBuilder],
      highlights: [emptyBuilder],
      labels: [labelsBuilder],
      article_labels: [initialArticleLabels, deleteLabels1, insertLabels1, deleteLabels2, insertLabels2],
    }
    const counts: Record<string, number> = {}
    const from = vi.fn((table: keyof typeof fromQueue) => {
      const list = fromQueue[table] ?? [emptyBuilder]
      const idx = counts[table] ?? 0
      counts[table] = idx + 1
      return list[Math.min(idx, list.length - 1)]
    })
    supabaseMock = {
      schema: vi.fn(() => ({ from })),
      from,
      auth: { signOut: vi.fn() },
    }

    renderArticle()
    await screen.findByText('Body text')

    await userEvent.click(screen.getByRole('button', { name: 'Article labels' }))
    const sheet = await screen.findByRole('dialog')
    await userEvent.click(within(sheet).getByRole('button', { name: 'Design' }))
    await waitFor(() =>
      expect(insertLabels1.insert).toHaveBeenCalledWith([{ article_id: 'a1', label_id: 'l1' }]),
    )
    await userEvent.click(within(sheet).getByRole('button', { name: 'Tools' }))
    await waitFor(() =>
      expect(insertLabels2.insert).toHaveBeenCalledWith([
        { article_id: 'a1', label_id: 'l1' },
        { article_id: 'a1', label_id: 'l2' },
      ]),
    )
  })

  it('opens a prefetched cached article immediately when offline and disables writes', async () => {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false })
    const articleBuilder = createQueryBuilder({ data: null, error: null }, { data: null, error: { message: 'offline' } })
    useBuilders(articleBuilder)
    vi.mocked(getCachedArticle).mockResolvedValue({
      supabase_id: 'a1',
      url: 'https://example.com/post',
      title: 'Prefetched offline',
      author: 'Ada',
      site_name: 'Example',
      reading_time_mins: 5,
      content_html: '<p>Offline body</p><figure><img src="https://example.com/pic.jpg" alt="Chart" /><figcaption>Figure 1</figcaption></figure>',
      saved_at: '2026-12-12T00:00:00Z',
    })

    renderArticle()

    expect(await screen.findByRole('heading', { level: 1, name: 'Prefetched offline' })).toBeInTheDocument()
    expect(screen.getByText('Offline body')).toBeInTheDocument()
    expect(screen.getByText('Figure 1')).toBeInTheDocument()
    expect(articleBuilder.single).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Add to favorites' })).toBeDisabled()

    // Missing image offline fires an error event and is marked for hiding without breaking the page.
    const img = document.querySelector('.article-prose img') as HTMLImageElement
    expect(img).not.toBeNull()
    fireEvent.error(img)
    expect(img.dataset.imageError).toBe('true')
    expect(screen.getByText('Offline body')).toBeInTheDocument()
    expect(screen.getByText('Figure 1')).toBeInTheDocument()
  })
})

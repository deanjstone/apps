import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import LibraryView from './LibraryView'
import type { Article } from '../hooks/useArticles'
import { searchArticles } from '../lib/search'

// issue (map issue): the library draws its articles as the frontend card-list:
// a group heading with its count, then two-row cards (title; domain, description, reading time and
// progress, actions) whose title link covers the card.

const archiveArticle = vi.fn()
const toggleFavorite = vi.fn()
const useArticlesMock = vi.fn()
let articles: Article[] = []
let labels = [
  { id: 'l1', name: 'Design', color: '#8b5cf6' },
  { id: 'l2', name: 'Tools', color: '#14b8a6' },
]

vi.mock('../hooks/useArticles', () => ({
  useArticles: (...args: unknown[]) => {
    useArticlesMock(...args)
    return { articles, loading: false, error: null, rememberSavedArticle: vi.fn(), archiveArticle, toggleFavorite }
  },
}))
vi.mock('../hooks/useLabels', () => ({
  useLabels: () => ({
    labels,
    loading: false,
    createLabel: vi.fn(),
    deleteLabel: vi.fn(),
    getArticleLabels: vi.fn(),
    setArticleLabels: vi.fn(),
  }),
}))
vi.mock('../lib/search', () => ({ searchArticles: vi.fn() }))
vi.mock('../components/ReaderShell', () => ({
  default: ({ children, primaryAction }: { children: React.ReactNode; primaryAction?: React.ReactNode }) => (
    <main>{primaryAction}{children}</main>
  ),
}))
vi.mock('../components/SaveUrlDialog', () => ({ default: () => null }))

function article(id: string, overrides: Partial<Article> = {}): Article {
  return {
    id, url: `https://www.example.com/${id}`, title: `Article ${id}`, author: null, description: null, word_count: null,
    reading_time_mins: null, reading_progress: 0, saved_at: '2026-11-01T00:00:00Z', read_at: null, is_archived: false,
    is_favorite: false, site_name: null, cover_image_url: null, ...overrides,
  }
}

const session = { access_token: 'token' } as Session
const view = () =>
  render(
    <MemoryRouter>
      <LibraryView session={session} />
    </MemoryRouter>,
  )
const cards = () => Array.from(document.querySelectorAll<HTMLElement>('[data-slot="card-list-item"]'))
const entries = () => Array.from(document.querySelectorAll<HTMLElement>('[data-slot="card-list-entry"]'))
const slot = (card: HTMLElement, name: string) => card.querySelector<HTMLElement>(`[data-slot="card-list-item-${name}"]`)
const openSearch = () => screen.getByRole('button', { name: 'Search saved articles' })

beforeEach(() => {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true })
  articles = [
    article('a1', { description: 'A long read', reading_time_mins: 7, reading_progress: 40, is_favorite: true }),
    article('a2', { title: null }),
  ]
})

afterEach(() => {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: true })
  cleanup()
  vi.clearAllMocks()
})

describe('Library cards', () => {
  it('puts the four filters and the search magnifier on one row', () => {
    view()

    const row = document.querySelector('[data-slot="filter-row"]') as HTMLElement
    expect(row).not.toBeNull()
    const filters = within(row).getByRole('list', { name: 'Filter articles' })
    expect(within(filters).getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Unread', 'Read', 'Favorites', 'Archive',
    ])
    expect(within(row).getByRole('button', { name: 'Search saved articles' })).toBeInTheDocument()
  })

  it('groups the filter under a counted heading, one compact single-line card per article', () => {
    view()

    const heading = screen.getByRole('heading', { name: /^Unread\s*2$/ })
    expect(heading.querySelector('[data-slot="card-list-group-count"]')?.textContent).toBe('2')
    expect(cards()).toHaveLength(2)
    expect(cards()[0]).toHaveAttribute('data-compact', 'true')
    expect(cards()[0].querySelectorAll('[data-slot="card-list-item-row"]')).toHaveLength(1)
  })

  it('shows the domain, reading time and progress on one cut line, the description in its tooltip', () => {
    view()

    const [first, second] = cards()
    expect(slot(first, 'branch')?.textContent).toBe('example.com · 7 min read · 40%')
    expect(within(slot(first, 'branch')!).getByTitle('A long read')).toBeTruthy()
    expect(slot(second, 'branch')?.textContent).toBe('example.com')
  })

  it('links the title to the article and falls back to the url when there is no title', () => {
    view()

    const [first, second] = cards()
    expect(within(first).getByRole('link', { name: 'Article a1' }).getAttribute('href')).toBe('/article/a1')
    expect(within(second).getByRole('link', { name: 'https://www.example.com/a2' }).getAttribute('href')).toBe('/article/a2')
  })

  it('offers Save and Archive as swipe actions, and no buttons inside the card itself', async () => {
    const user = userEvent.setup()
    view()

    const [first, second] = cards()
    expect(within(first).queryByRole('button')).not.toBeInTheDocument()
    expect(within(second).queryByRole('button')).not.toBeInTheDocument()

    const [firstEntry, secondEntry] = entries()
    expect(firstEntry.querySelector('[data-slot="swipe-actions"]')).not.toBeNull()
    await user.click(within(firstEntry).getByRole('button', { name: 'Unsave' }))
    expect(toggleFavorite).toHaveBeenCalledWith('a1', true)
    await user.click(within(secondEntry).getByRole('button', { name: 'Archive' }))
    expect(archiveArticle).toHaveBeenCalledWith('a2')
  })

  it('names the group after the search and counts its results', async () => {
    vi.mocked(searchArticles).mockResolvedValue([article('s1')])
    const user = userEvent.setup()
    view()

    await user.click(openSearch())
    await user.type(screen.getByRole('searchbox', { name: 'Search saved articles' }), 'rust{Enter}')

    await waitFor(() => expect(screen.getByRole('heading', { name: /^Search results\s*1$/ })).toBeTruthy())
    expect(cards()).toHaveLength(1)
    expect(searchArticles).toHaveBeenCalledWith('rust')
  })

  it('filters the library by label and toggles the label off when clicked again', async () => {
    const user = userEvent.setup()
    view()

    const labelGroup = screen.getByRole('group', { name: 'Filter by label' })
    const designButton = within(labelGroup).getByRole('button', { name: 'Design' })
    expect(designButton).toHaveAttribute('aria-pressed', 'false')

    await user.click(designButton)
    expect(designButton).toHaveAttribute('aria-pressed', 'true')
    expect(useArticlesMock).toHaveBeenLastCalledWith('unread', 'l1')
    expect(screen.getByRole('heading', { name: /^Unread · Design\s*2$/ })).toBeTruthy()

    await user.click(designButton)
    expect(designButton).toHaveAttribute('aria-pressed', 'false')
    expect(useArticlesMock).toHaveBeenLastCalledWith('unread', null)
  })

  it('shows a clear-label empty state when no articles match the selected label', async () => {
    articles = []
    const user = userEvent.setup()
    view()

    const labelGroup = screen.getByRole('group', { name: 'Filter by label' })
    await user.click(within(labelGroup).getByRole('button', { name: 'Tools' }))

    expect(screen.getByText('No articles labelled Tools')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear label filter' }))
    expect(useArticlesMock).toHaveBeenLastCalledWith('unread', null)
  })

  it('disables the save button and drops swipe actions while offline', () => {
    Object.defineProperty(window.navigator, 'onLine', { configurable: true, value: false })
    view()

    expect(screen.getByRole('button', { name: 'Save article' })).toBeDisabled()
    expect(entries()[0].querySelector('[data-slot="swipe-actions"]')).toBeNull()
    expect(within(entries()[0]).queryByRole('button', { name: 'Archive' })).not.toBeInTheDocument()
  })
})

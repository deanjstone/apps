import type { Article } from '../hooks/useArticles'
import type { Highlight } from '../hooks/useHighlights'
import type { Label } from '../hooks/useLabels'

export const HARNESS_USER_ID = '00000000-0000-4000-8000-000000000001'

function article(id: string, fields: Partial<Article> & Pick<Article, 'title' | 'url'>): Article {
  return {
    id,
    author: null,
    description: null,
    word_count: 1800,
    reading_time_mins: 8,
    reading_progress: 0,
    saved_at: '2026-10-20T09:00:00Z',
    read_at: null,
    is_archived: false,
    is_favorite: false,
    site_name: null,
    cover_image_url: null,
    ...fields,
  }
}

// Made-up articles on made-up .test hosts: the screenshots leave the repo, so none of this is real reading.
export const ARTICLES: Article[] = [
  article('a1', {
    title: 'Why small tools outlive big platforms',
    url: 'https://notes.example.test/small-tools',
    author: 'Ada Example',
    site_name: 'Example Notes',
    description: 'A short history of software that stayed small on purpose, and what it kept by doing so.',
    reading_progress: 42,
    reading_time_mins: 9,
    is_favorite: true,
    saved_at: '2026-10-27T09:00:00Z',
  }),
  article('a2', {
    title: 'A field guide to offline-first apps',
    url: 'https://www.sample.example.test/offline-first',
    description: 'Caching, sync and the awkward middle: what to store, and when to give up on the network.',
    reading_time_mins: 14,
    saved_at: '2026-10-26T09:00:00Z',
  }),
  article('a3', {
    title: 'Notes on keeping a household inventory',
    url: 'https://journal.example.test/inventory',
    reading_time_mins: 5,
    saved_at: '2026-10-25T09:00:00Z',
  }),
  article('a4', {
    title: 'The quiet case for plain text',
    url: 'https://plain.example.test/plain-text',
    description: 'Files outlast formats. A defence of the boring option.',
    reading_progress: 80,
    reading_time_mins: 6,
    saved_at: '2026-10-24T09:00:00Z',
  }),
  article('a5', {
    title: 'Light and dark themes are one design, not two',
    url: 'https://design.example.test/themes',
    reading_time_mins: 11,
    saved_at: '2026-10-23T09:00:00Z',
  }),
  article('a6', {
    title: 'Passkeys for people who never read the spec',
    url: 'https://security.example.test/passkeys',
    reading_time_mins: 7,
    is_favorite: true,
    saved_at: '2026-10-22T09:00:00Z',
  }),
  article('r1', {
    title: 'A finished read about gardening in small spaces',
    url: 'https://garden.example.test/small-spaces',
    reading_progress: 100,
    read_at: '2026-10-18T09:00:00Z',
    saved_at: '2026-10-15T09:00:00Z',
  }),
  article('x1', {
    title: 'An archived piece on spreadsheets',
    url: 'https://sheets.example.test/archive',
    is_archived: true,
    saved_at: '2026-10-10T09:00:00Z',
  }),
]

export const LABELS: Label[] = [
  { id: 'l1', name: 'Design', color: '#8b5cf6' },
  { id: 'l2', name: 'Tools', color: '#14b8a6' },
  { id: 'l3', name: 'To try', color: '#eab308' },
  { id: 'l4', name: 'Security', color: '#ef4444' },
]

export const ARTICLE_LABELS: { article_id: string; label_id: string }[] = [
  { article_id: 'a1', label_id: 'l2' },
  { article_id: 'a5', label_id: 'l1' },
  { article_id: 'a6', label_id: 'l4' },
]

export const HIGHLIGHTS: Highlight[] = [
  {
    id: 'h1',
    article_id: 'a1',
    user_id: HARNESS_USER_ID,
    text: 'The tools that last are usually built to finish',
    position_start: null,
    position_end: null,
    color: '#fef08a',
    note: 'Core thesis of the piece.',
    created_at: '2026-10-27T10:00:00Z',
  },
]

export const ARTICLE_BODIES: Record<string, string> = {
  a1: `
    <p>Most platforms are built to grow. The tools that last are usually built to finish: they do one job, they stop, and the people who rely on them stop worrying about what comes next.</p>
    <h2>What stays small</h2>
    <p>A small tool has fewer reasons to change. That is not the same as being simple to build. It takes <strong>more</strong> discipline to leave a feature out than to add it, and the discipline has to be repeated every year.</p>
    <blockquote><p>The best interface is the one you stop noticing, because it never asked you to learn it twice.</p></blockquote>
    <ul><li>It does one job and names it plainly.</li><li>Its data is yours, in a format you can read.</li><li>It works when the network does not.</li></ul>
    <p>See <a href="https://notes.example.test/appendix">the appendix</a> for the long version, and <code>cat notes.txt</code> for the short one.</p>
    <pre><code>$ tool --help\nUsage: tool [file]\n</code></pre>
    <h3>What it costs</h3>
    <p>Small tools say no. Sometimes that is the wrong answer, and the owner moves on. It is still the right default.</p>
  `,
}

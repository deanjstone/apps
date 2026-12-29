// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { prefetchUnreadArticles } from './src/lib/prefetch'

interface CachingRule {
  urlPattern: RegExp
  handler: string
}

const pwa = vi.hoisted(() => ({ rules: [] as CachingRule[] }))

vi.mock('@tailwindcss/vite', () => ({ default: () => null }))
vi.mock('@vitejs/plugin-react', () => ({ default: () => null }))
vi.mock('vite-plugin-pwa', () => ({
  VitePWA: (options: { workbox: { runtimeCaching: CachingRule[] } }) => {
    pwa.rules = options.workbox.runtimeCaching
    return null
  },
}))
vi.mock('./src/lib/idb', () => ({
  cacheArticle: async () => {},
  db: { articles: { filter: () => ({ toArray: async () => [] }) } },
}))

const SUPABASE = 'https://example.supabase.co'

async function handlerFor(url: string) {
  await import('./vite.config')
  // Workbox's RegExpRoute takes a cross-origin URL only when the match starts at index 0.
  return pwa.rules.find(({ urlPattern }) => urlPattern.exec(url)?.index === 0)?.handler
}

describe('service worker caching of Supabase requests', () => {
  it('keeps the prefetched bodies out of the Cache API and still caches the id list', async () => {
    const urls: string[] = []
    await prefetchUnreadArticles({ supabaseUrl: SUPABASE, anonKey: 'anon', token: 'jwt' }, async (input) => {
      urls.push(new URL(input as string).href)
      return Response.json(urls.length === 1 ? [{ id: 'a1' }, { id: 'a2' }] : [])
    })

    expect(await Promise.all(urls.map(handlerFor))).toEqual(['NetworkFirst', 'NetworkOnly'])
  })

  it.each([
    'articles?select=id,title,content_html&id=eq.a1',
    'articles?select=id%2Ctitle&id=in.%28a1%2Ca2%29',
    'highlights?select=*&article_id=eq.a1',
  ])('keeps %s on NetworkFirst', async (path) => {
    expect(await handlerFor(`${SUPABASE}/rest/v1/${path}`)).toBe('NetworkFirst')
  })
})

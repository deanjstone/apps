import { prefetchUnreadArticles, type PrefetchRequest } from '../lib/prefetch'

self.onmessage = async (event: MessageEvent<PrefetchRequest>) => {
  const result = await prefetchUnreadArticles(event.data)
  if (result.ok) {
    self.postMessage({ cached: result.cached })
  }
}

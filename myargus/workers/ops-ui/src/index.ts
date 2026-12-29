import { proxyApi, withShellHeaders } from '@myargus/edge-proxy'

export interface Env {
  // Workers VPC service binding to the self-hosted tunnel, in front of the ops hub (wrangler.toml).
  HUB: Fetcher
  // The static assets of the UI build, with SPA fallback (wrangler.toml).
  ASSETS: Fetcher
  // Per-app shared secret the hub checks in X-Edge-Secret. Set with `wrangler secret put`.
  EDGE_SECRET: string
}

const API_PREFIX = '/api'

const isApiPath = (pathname: string): boolean => pathname === API_PREFIX || pathname.startsWith(`${API_PREFIX}/`)

// A thin UI Worker (ADR-012, decision 1): it serves the UI's static assets and forwards `/api/*`
// to the hub over a Workers VPC binding, so the browser only ever talks to its own origin. All the
// forwarding rules live in @myargus/edge-proxy, shared by every UI Worker.
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!isApiPath(new URL(request.url).pathname)) {
      return withShellHeaders(request, await env.ASSETS.fetch(request))
    }

    try {
      return await proxyApi({ binding: env.HUB, secret: env.EDGE_SECRET ?? '', prefix: API_PREFIX })(request)
    } catch {
      // No shared secret set: refuse rather than forward a request the hub cannot attribute.
      return new Response('Edge secret not configured', { status: 500 })
    }
  },
} satisfies ExportedHandler<Env>

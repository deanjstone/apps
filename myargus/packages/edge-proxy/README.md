# @myargus/edge-proxy

The one forwarding function every self-hosted-backed UI Worker shares ([ADR-012](../../docs/decisions/adr-012-edge-layout.md), decision 1; spec issue, slice 5, issue). The browser calls same-origin `/api/*` on the UI host; the Worker forwards it over a Workers VPC service binding to the self-hosted tunnel, so the tunnel hostname is never public and there is no CORS to maintain.

Like `@myargus/edge`, it has no build step: `src/index.ts` is the entry point and the Worker's bundler resolves it.

```ts
import { proxyApi, withShellHeaders } from '@myargus/edge-proxy'

const forward = proxyApi({ binding: env.HUB, secret: env.EDGE_SECRET, prefix: '/api' })
const response = await forward(request) // 404 outside /api, 401 without the Access JWT, 502 if the binding throws
```

## `proxyApi({ binding, secret, prefix })`

Returns `(request) => Promise<Response>`.

- **`binding`**: the `[[vpc_services]]` binding, called as `binding.fetch()`.
- **`secret`**: the per-app shared secret, sent as `X-Edge-Secret`. A Worker secret. An empty secret throws when the function is built, so a Worker that forgot it fails closed.
- **`prefix`**: the path forwarded, such as `/api`: that path and everything below it (`/apiary` is not). Anything else is a 404. The path is forwarded as it came, not stripped.

What it does to a request: method, path, query, headers and body go to the origin as they came, except that `Cf-Access-Jwt-Assertion` is passed through unchanged (the origin still verifies it and never trusts the Worker alone) and `X-Edge-Secret` is set to the app's secret, overwriting anything the browser sent. A request with no Access JWT did not come through Access and is refused with 401 without calling the origin.

What it does to the response: nothing. The origin's `Response` is returned as the same object, so an SSE body streams and a WebSocket upgrade (`response.webSocket`) is not rewrapped.

**The origin's side** (not in this repo): verify the Access JWT, and compare `X-Edge-Secret` with the app's secret. The origin sees `cf-connecting-ip` and `x-real-ip`, no `x-forwarded-for` and no Worker identity header (spike issue).

**SSE needs a heartbeat from the origin.** A stream silent for 900 s or more loses its end event silently through Workers VPC. private-repo sends a comment line every 25 s (`heartbeatMs`); any other origin behind this function must do the same. The 30-minute event-stream run is the acceptance check of migration phase 4, not a unit test: see [Phase 4 gate](../../workers/ops-ui/README.md#phase-4-gate-the-30-minute-sse-check-myargus551).

## `withShellHeaders(request, response)`

Adds `Cache-Control: no-store` to `/`, `/index.html`, `/sw.js` and any HTML response (the SPA fallback answers every deep link with `index.html`), so a new release is picked up promptly. A hashed asset keeps the header it came with, and an error response is returned as it is.

## Tests

`pnpm --filter @myargus/edge-proxy test`. The binding is a fake `{ fetch }`; no network and no Cloudflare credential. Workers VPC itself is verified by the phase 4 acceptance run.

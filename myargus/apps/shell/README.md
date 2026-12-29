# @myargus/shell

The authenticated shell at `example.invalid`: passkey sign-in, the app launcher, workflows, the system map, profile and settings. Per [ADR-012](../../docs/decisions/adr-012-edge-layout.md) decision 3, `example.invalid` is one SPA and a module is a route area inside it. This file is the contract a module mounts under. Commands, routes and environment are in the repo [AGENTS.md](../../AGENTS.md).

## Module mount contract

A module is a lazily loaded route subtree mounted at its path inside the shell frame (header, nav, sign-out). Three things declare it, and only the first is new text:

| What | Where | Effect |
|---|---|---|
| The line | `edge/modules.yaml`, `host: example.invalid` | The mount path, the label and the nav entry. No hostname is written anywhere else |
| The mount | `MOUNTS` in [`src/modules/registry.ts`](src/modules/registry.ts) | `{ load: () => import('@/modules/<id>') }`: the code half, fetched when the path is first visited |
| The module | `src/modules/<id>/index.tsx` | A default export that takes `ModuleProps` and renders its own `<Routes>`, relative to the module's path |

So a module at `/briefings` renders `<Route path="deep" …>` for `/briefings/deep`. The shell adds `/<path>/*` to its route table, puts a nav entry in More (after Map, in file order), and marks the nav active for the path and everything under it. A path that no module owns still falls through to the shell's redirect to `/`. The nav and the routes are generated from the same file, never typed twice.

**Error boundary.** Every module has its own. A module that throws, or whose bundle fails to load, shows "<label> could not be shown" with a *Try again* button in its own area; the shell frame keeps working and the next module the visitor opens starts clean. *Try again* loads the bundle again.

**Backend.** The shell passes `ModuleProps.apiBase`, a same-origin path prefix: `/api/<id>` by default, once the thin Worker of issue serves it. A module builds every backend URL from `apiBase` and never writes a host. A module whose backend sits elsewhere sets `apiBase` on its mount, and it must still be a path on the shell's origin: `mountedModules` throws on an absolute or protocol-relative URL.

**Auth.** A module is rendered only inside the shell's session gate (sign-in, passkey enrolment), so it never shows a sign-in of its own. `ModuleProps.session` is the shell's Supabase session; a module that has no Supabase use (briefings) ignores it and needs no client. A module that does use Supabase imports the shell's singleton from `@/lib/supabase`; it creates no second client. The jobs and knowledge modules do. Knowledge calls no backend of its own (its index lives in the browser and syncs through that client), so it leaves `apiBase` unused.

### Adding or merging a module

1. Move the module's source into `src/modules/<id>/` with a default export of `(props: ModuleProps) => JSX`. Drop its own `BrowserRouter`, Vite `base`, manifest link and service worker registration (next section).
2. Add `<id>: { load: () => import('@/modules/<id>') }` to `MOUNTS`.
3. Remove `<id>` from `PENDING_MODULES` in the same file. A module is *pending* while it is listed in `edge/modules.yaml` but still served by its own app at `/<id>/`; a pending module gets no nav entry and no route.

`pnpm --filter @myargus/shell test` fails when a listed module is none of mounted, shell-served or pending, when a module is both mounted and pending, and when a mount, shell-served or pending id has no line in `edge/modules.yaml`. A change to `edge/modules.yaml` selects the shell in `scripts/check.sh`, so a new line with no mount fails the local check and CI. `src/modules/ModuleRoutes.test.tsx` and `src/App.modules.test.tsx` prove the contract with a throwaway module in the test; no real module is mounted by this contract.

## One service worker and one manifest per host

The shell's manifest (`public/manifest.webmanifest`, scope `/`) is the one manifest of `example.invalid`, and any service worker of the host is the shell's. A module mounted here ships neither. The shell registers no service worker today.

Installed copies of the standalone apps exist: `/knowledge/` registered `/knowledge/sw.js` (scope `/knowledge/`, cache `knowledge-v1`) and `/reader/` registers its own. Knowledge is a module now and `public/knowledge/sw.js` is its kill switch, byte for byte the snippet below (`knowledge-sw-kill-switch.test.ts` runs it against a stand-in scope and checks it against this file). When an app becomes a module its old scope has to be retired, or the old worker keeps answering navigations under that path from its cache and serves the old bundle. The retirement is a kill switch: keep serving the **same worker URL**, with a worker that unregisters itself and clears its caches.

1. Replace the app's `public/<id>/sw.js` with the kill switch below, and keep it served at that exact path. The browser re-checks the registered script URL for updates; if that URL starts returning the SPA's `index.html` (the `_redirects` fallback) the update fails and the old worker stays installed.
2. Keep its `_headers` rule (`Cache-Control: no-cache`) so the browser always revalidates it.
3. Remove the module's own worker registration, `manifest` link and Vite PWA plugin from the moved code.
4. Leave the kill switch in place. An installed copy that has not been opened since the merge only picks it up on its next visit, and nothing records those visits, so removal is its own ticket.

```js
// public/<id>/sw.js: retires the old scope. No fetch handler, so nothing is answered from cache.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      await Promise.all((await caches.keys()).map((key) => caches.delete(key)))
      await self.registration.unregister()
      const windows = await self.clients.matchAll({ type: 'window' })
      windows.forEach((client) => client.navigate(client.url))
    })(),
  )
})
```

The reload at the end puts each open window on the SPA's own bundle instead of the cached one.

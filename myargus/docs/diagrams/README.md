# Diagrams

Diagrams for the myargus monorepo: the apps behind example.invalid, their two Workers and how a change reaches production. Open the `.html` file in a browser. Each is self-contained static HTML/SVG in the house style of issue: system fonts, no network request, theme-aware (host CSS variables, with a `prefers-color-scheme` dark fallback), and 360 px wide so a phone needs no sideways scroll. They are drawn from the repo's own code, README and docs, and checked with the diagram-design plugin's `self_check.py` (`OK`) and `verify-geometry.py` (`0 finding(s)`).

Every step node is `<g id="step-<flow>-<step>">`, the deep-link contract of issue; the targeted step is highlighted with `:target`. The flow slug starts with the repo name, so a step id is unique across repos.

| Diagram | Type | Step ids | Sources |
|---|---|---|---|
| [`architecture.html`](architecture.html) | Architecture | `step-myargus-arch-`: `browser` `pages` `stockade` `reader-api` `jobs-api` `supabase` `roles-api` `private-repo` `agents` `edge-fns` `vault` | `README.md`, `AGENTS.md`, `workers/jobs-api/README.md`, `docs/stockade/notes-export.md` |
| [`request-flow.html`](request-flow.html) | Sequence | `step-myargus-flow-`: `open` `session` `signin` `launcher` `app` `call` `verify` `origin` `render` | `AGENTS.md` (auth flow, route structure), `workers/*/src/auth.ts` |
| [`build-deploy.html`](build-deploy.html) | Pipeline | `step-myargus-deploy-`: `push` `ci` `ff` `approve` `ci-build` `release-test` `pages` `release` `workers` | `README.md` (Deploy), `docs/deploy-branch.md`, `.github/workflows/` |

## Not drawn

- Private values: ids, hostnames and addresses are never drawn. Services and roles are named, not located (public-safe, issue).
- Anything inferred is marked `[speculation]` in the diagram's source line: the vault pull cadence, and the reader IndexedDB cache (named from `idb.ts`, not traced).

## Redrawing

The diagrams are hand-checked against their sources, not generated from them. After the sources change, redraw in the same style and rerun the plugin's `self_check.py` (in the skill directory) and `verify-geometry.py` (in the plugin's `scripts/`).

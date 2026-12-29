# myargus

## What this repo is

pnpm workspace monorepo for the example.invalid web apps and shared packages (shell, reader, stockade; briefings, jobs and knowledge are modules of the shell). Build orchestration via Turborepo. The electricity app is its own repo, not part of this monorepo.

- **`apps/shell`** — the authenticated shell at example.invalid; passkey sign-in, app launcher, workflows, settings.
- **`apps/reader`** — read-later article library at example.invalid/reader/; built into the shell's dist by `deploy.sh`
- **`apps/shell/src/modules/briefings`** — daily ops briefing with Keep/Edit/Delete memory review at example.invalid/briefings; a module of the shell, no Supabase, reads the ops hub's briefings API behind Cloudflare Access from the build-time `VITE_BRIEFINGS_API_URL`; no app, build or copy step of its own
- **`apps/shell/src/modules/jobs`** — read-only jobs rolling review at example.invalid/jobs: open roles by closing date with the full role note; a module of the shell, on the shell's Supabase session, reading `workers/jobs-api`; no app, build or copy step of its own
- **`apps/shell/src/modules/knowledge`** — semantic knowledge graph of AI chat exports (PGlite locally in OPFS, synced to Supabase) at example.invalid/knowledge; a module of the shell, on the shell's Supabase session, with no backend of its own and no build or copy step; `public/knowledge/sw.js` is the kill switch for the retired standalone worker
- **`apps/stockade`** — household inventory PWA at stockade.example.invalid; vanilla TS + Tailwind v4; barcode scanning via `@zxing/browser`; deploys to its own CF Pages project (`stockade`)
- **`packages/db`** — shared Supabase TypeScript types (`pnpm --filter @myargus/db gen`) and the PGlite migration/RLS tests
- **`packages/edge`** — engine for the edge registry (`edge/apps.yaml`, `exposed.yaml`, `modules.yaml`, ADR-012): validates it and `plan(registry, liveSnapshot)` diffs it against a recorded Cloudflare snapshot; `plan()` makes no Cloudflare call, a read-only reader (`src/reader.ts`, `pnpm --filter @myargus/edge plan`) builds the snapshot with the `edge-plan` token, and `.github/workflows/edge-plan.yml` posts the plan. Rules and snapshot format in `packages/edge/README.md`
- **`workers/reader-api`** — Cloudflare Worker at api.example.invalid/reader/*; extracts article content (Defuddle, Browser Run fallback) for `apps/reader`
- **Docs:** `docs/` — ADRs (`docs/decisions/`), per-app docs, research

budget (`example-owner/private-repo`) is its own repo, not a workspace here; the shell only links to it.

Deploy target: Cloudflare Pages (edge runtime), deployed only from the `deploy` branch: merging to `main` deploys nothing, and promotion is the owner's live step — see `docs/deploy-branch.md`. Auth: WebAuthn/passkeys, RP ID = `example.invalid`.

## Commands

```bash
# The check to run before every push to main (same scripts/check.sh CI runs):
# scripts, lint, typecheck, build, test for the workspaces changed against origin/main.
# One turbo task and one vitest worker at a time. The last line is the verdict.
pnpm check 2>&1 | tail -n 3

# Before every push git itself runs scripts/hooks/pre-push (wired by `pnpm install`): oxlint on
# the changed files and a typecheck of the affected workspaces, a few seconds. It runs no build
# and no test, so it does not replace `pnpm check` before a push to main.

# Dev server (shell app)
pnpm dev

# Build all workspaces (via Turborepo)
pnpm build

# Type-check all workspaces (via Turborepo)
pnpm typecheck

# Build / type-check a single workspace
turbo run build --filter=@myargus/shell
turbo run typecheck --filter=@myargus/shell
turbo run build --filter=@myargus/stockade
turbo run typecheck --filter=@myargus/stockade

# Add a dependency to a specific workspace
pnpm add <package> --filter=@myargus/shell

# Regenerate Supabase DB types (run after schema changes)
pnpm --filter=@myargus/db gen
```

## Tooling

- **Package manager:** pnpm (workspace config in `pnpm-workspace.yaml`)
- **Build orchestration:** Turborepo (`turbo.json`) — runs only affected workspaces
- **Architectural rules:** `.claude/SYSTEM.md` — read this before making any structural changes
- **Task workflow:** `.claude/tasks/` — all non-trivial work is tracked here

## Architecture

### Package resolution

Packages are resolved at dev/build time via **Vite aliases**, not npm `exports`. `@myargus/db` points directly at `packages/db/src/index.ts`. There is no build step for packages — TypeScript is resolved by the app's own compiler.

`tsconfig.json` in each app mirrors these aliases via `paths` and extends a root `tsconfig.base.json`.

### Auth flow

`App.tsx` bootstraps a Supabase session on mount and gates all routes. Unauthenticated users are redirected to `/signin`. The Supabase client is a singleton at `src/lib/supabase.ts`, instantiated from `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`.

Sign-in uses `supabase.auth.signInWithPasskey()` — passkeys must be enabled in the Supabase dashboard (Auth → Sign In Methods → Passkeys) with RP ID set to `example.invalid`. `stockade.example.invalid` must be listed in `webauthn_rp_origins` (dashboard → Auth → URL Configuration) for passkeys to work on that subdomain.

### Route structure (`apps/shell`)

| Path | Component | Auth required |
|------|-----------|---------------|
| `/signin` | `SignIn` | No (redirects home if authed) |
| `/` | `Home` | Yes |
| `/profile` | `Profile` | Yes |
| `/settings/passkeys` | `Passkeys` | Yes |
| `*` (any other path) | redirects to `/` | — |

A module of `example.invalid` (a line for host `example.invalid` in `edge/modules.yaml`) mounts as a lazy route subtree through `apps/shell/src/modules/`; the contract is in [`apps/shell/README.md`](apps/shell/README.md).

`Home` shows the app launcher — a hardcoded `APPS` array linking to the apps, including the external `budget.example.invalid` and `stockade.example.invalid`.

### Environment

Copy `.env.example` → `.env.local` and fill in the anon key:

```
VITE_SUPABASE_URL=https://project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=<from Supabase dashboard>
```

### Source files

All source files are `.ts` or `.tsx`. Config files (`tailwind.config.js`, `postcss.config.js`) remain as `.js` — these are not TypeScript. Never create `.js` source files in `src/`.

## Gotchas

Half-migrated conventions and non-obvious behaviour (generated vs hand-rolled DB types, the two coexisting Supabase migration conventions, the pre-ADR-009 `deploy.yml`, per-app auth boilerplate, patchy test coverage) are recorded in [`docs/gotchas.md`](docs/gotchas.md). Read it before adding an app or changing build/deploy config.

## Agent skills

### Issue tracker

GitHub (`deanjstone/apps`), via `gh` CLI — authoritative record for all non-trivial Director-Agent work, and used by `to-tickets`/`wayfinder`/`to-spec`. See `docs/agents/issue-tracker.md`.

### Domain docs

Multi-context — root `CONTEXT-MAP.md` (not yet created) pointing to per-app/package `CONTEXT.md` files; system-wide ADRs at `docs/decisions/`. See `docs/agents/domain.md`.

## Status

- **Repo structure standard:** Full tier, applied 2026-10-08 (`repo-standard-rollout`,
  issue). See the
  Repo Structure Standard in private-repo.

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->

## UI and UX work

For any UI or UX change in this repo, use the `design:*` skills from the `design@synced` plugin (enabled in `.claude/settings.json`):

- `design:design-critique` for hierarchy, usability and consistency review.
- `design:accessibility-review` (WCAG 2.1 AA) before handoff.
- `design:ux-copy` for labels, errors, empty states and CTAs.
- `design:private-repo` when adding a token or pattern, so it matches the existing system.
- `design:design-handoff` when a screen is ready for an engineer to build.

If the harness is not Claude Code and cannot load the plugin, read the matching skill's checklist from the plugin if it is on disk, or do the same checks by hand against WCAG 2.1 AA. Say in the PR which checks ran and which did not.

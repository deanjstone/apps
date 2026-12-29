---
title: Plan — migrate stockade into the myargus monorepo
status: proposed
created: 2026-07-02
project: myargus
tags: [plan, migration, stockade]
---

# Plan: migrate stockade into the myargus monorepo

## Context

Stockade is a vanilla-TS PWA (no React) at `<other-checkout>/`, live at
https://stockade.example.invalid on its own Cloudflare Pages project (`stockade`).
It already uses the shared myargus Supabase project (`project-ref`)
and reads the same `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` env vars the
monorepo CI already has as secrets. The move is therefore mostly mechanical —
no Supabase re-pointing, no DNS changes. The one functional change folded in
is the switch to passkey sign-in (step 3).

Key differences from existing apps (fine, workspaces isolate them):

- Vanilla TS, not React
- Tailwind **v4** via `@tailwindcss/vite` (reader/shell use v3) — npm nests
  the two versions without conflict
- `@zxing/browser` for barcode scanning
- Deploys to its **own** Pages project / subdomain, not bundled into shell
  dist (consistent with `knowledge`)

## Decisions

1. **History**: plain copy into the monorepo; the 22-commit history stays in
   the `example-owner/private-repo` repo, which gets archived (same treatment as
   reader). No subtree/filter-repo.
2. **`cmdpal/StockadeSearch` (C#)** does not move into the web monorepo — it
   belongs with the CmdPal extension work at `<other-checkout>/` (confirmed
   2026-07-02).
3. **Auth moves to passkeys as part of this migration** (ADR-005 alignment).
   Passkey sign-in becomes primary; email/password stays as a fallback link
   on the sign-in page. Enrolment (registering a passkey) stays in the shell
   settings page at example.invalid — stockade only consumes existing passkeys.
   RP ID `example.invalid` covers `stockade.example.invalid` (WebAuthn allows a
   registrable-suffix RP ID), so shell-enrolled passkeys work on the
   subdomain once the origin is allow-listed.

## Steps

### 1. Pre-flight (old repo)

- Commit stockade's dirty working tree (`docs/architecture.md`,
  `docs/phase-5-setup.md` modified); add `obj/` to `.gitignore` for the
  cmdpal build artefact; push.
- Delete stale `feature/phase-2`…`phase-7` branches (all merged — confirmed
  in stockade TODO).

### 2. Create `apps/stockade` (branch `feature/stockade-migration` in myargus)

- Copy `src/`, `public/`, `index.html`, `vite.config.ts`, `tsconfig.json`
  into `apps/stockade/`. **Do not copy** `dist/`, `node_modules/`,
  `deploy.sh`, `cmdpal/`, `CLAUDE.md`, lockfile.
- `package.json`: rename to `@myargus/stockade`, keep deps
  (`@supabase/supabase-js`, `@zxing/browser`, tailwind v4 stack,
  `vite-plugin-pwa`), add `"typecheck": "tsc --noEmit"` so root
  `--workspaces --if-present` scripts pick it up.
- `tsconfig.json`: extend `../../tsconfig.base.json`, keep the stricter
  local flags (`noUnusedLocals` etc.) if base doesn't already set them.
- Align `@supabase/supabase-js` to the monorepo version (`^2.105.0`) to
  hoist a single copy.
- Keep `public/_headers` (no-store HTML / no-cache sw.js cache pattern).
- No `@myargus/ui` / `@myargus/db` usage initially — it's not React; no
  Vite aliases needed.
- Root: `npm install` from repo root to regenerate the lockfile; re-run
  approve-scripts if npm prompts (allowScripts already covers esbuild).

### 3. Passkey auth

- `src/lib/supabase.ts`: pass the shell's client options —
  `createClient(url, key, { auth: { experimental: { passkey: true } } })`.
  (The `@supabase/supabase-js` bump to `^2.105.0` in step 2 is required for
  this API.)
- `src/pages/auth.ts`: add a primary **"Sign in with passkey"** button
  calling `supabase.auth.signInWithPasskey()`, mirroring the shell's
  `SignIn.tsx` error handling. Demote the email/password form to a
  "use password instead" fallback toggle; keep sign-up out of the passkey
  path (accounts + enrolment happen via the shell).
- Add a note/link on the fallback view: "manage passkeys at example.invalid →
  settings".
- **Supabase dashboard** (manual — Management API is Cloudflare-1010-blocked
  from Local): add `https://stockade.example.invalid` to `webauthn_rp_origins`
  (comma-separated string; currently includes the shell + reader origins).
  RP ID stays `example.invalid`.
- Verify on a real device: sign in at example.invalid, enrol a passkey in shell
  settings, then sign in at stockade.example.invalid with it — including from the
  installed PWA (standalone display mode).

### 4. Supabase artefacts

- Move `supabase/migrations/003_schedule_low_stock_alert.sql` →
  `myargus/supabase/migrations/`, renamed to the timestamped convention
  (e.g. `20260702000000_schedule_low_stock_alert.sql`). It is already
  applied in the live project — this is record-keeping, do not re-apply.
- Move `supabase/functions/low-stock-alert/` →
  `myargus/supabase/functions/low-stock-alert/`. Already deployed; no
  redeploy needed.

### 5. Deploy pipeline

- `deploy.sh`: add a `stockade` case — build workspace, `wrangler pages
  deploy apps/stockade/dist --project-name stockade --branch main`, plus a
  `verify_stockade` (title `Stockade`, env-check true) and a
  `verify stockade` target.
- `.github/workflows/deploy.yml`: add build + deploy steps for stockade
  (same `VITE_SUPABASE_*` secrets — same project ref, no new secrets) and
  add it to the health-check step.
- The Bitwarden items `stockade-supabase-url` / `stockade-supabase-anon-key`
  become redundant for CI; local `./deploy.sh stockade` uses `.env.local`
  or the existing BW pattern via the /deploy skill — keep BW items until
  first successful monorepo deploy, then clean up.

### 6. Docs

- Merge `stockade/docs/{architecture,phase-3-integration,phase-5-setup}.md`
  → `myargus/docs/stockade/` (docs/ is the NOTES symlink — real dir per
  convention, no new symlinks).
- Carry the open TODO items (Realtime + NOTES export integrations) into
  `myargus/docs/TODO.md` under a Stockade section. The passkeys-alignment
  TODO is resolved by step 3 — mark it done.
- Update `myargus/CLAUDE.md`: add `apps/stockade` to the repo description
  and commands examples.

### 7. Verify + ship

- `npm run build` and `npm run typecheck` at root (all workspaces).
- `./deploy.sh stockade` once from the monorepo; confirm
  https://stockade.example.invalid health checks pass.
- PR to main (never direct); merged CI run must deploy stockade too.

### 8. Retire the old project

- Move `cmdpal/StockadeSearch` per decision 2.
- Archive `example-owner/private-repo` on GitHub; delete `<other-checkout>/`
  after the monorepo deploy is verified (archive-project skill).
- Update memory `project_hermes.md` + `project_myargus_monorepo.md`;
  clean `~/.claude.json` stale project path.

## Risks / gotchas

- **Tailwind v4 + v3 coexistence**: separate workspace devDeps; npm nests
  them. Verify stockade's build output is styled after the move.
- **vite-plugin-pwa scope**: stockade serves at subdomain root, so
  `base: '/'`, `scope: '/'` are unchanged — no reader-style `/reader/`
  rebasing needed.
- **glob@11/workbox deprecation noise** via vite-plugin-pwa is known and
  unresolvable — ignore.
- **Service worker cache on the live site**: first monorepo deploy changes
  bundle hashes; `autoUpdate` + `_headers` handle it, but confirm the PWA
  picks up the new SW on a device.
- **Passkey API is experimental** in supabase-js (`auth.experimental.passkey`)
  — pin behaviour to whatever the shell does; if the API shifts on a future
  bump, shell and stockade break together and get fixed together. Email
  fallback remains the escape hatch.
- **Origin allow-list is a hard dependency**: passkey sign-in on
  stockade.example.invalid fails until `webauthn_rp_origins` includes it — do the
  dashboard change before deploying the new auth page.

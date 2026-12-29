---
title: ADR-007 — Shell app deployment to Cloudflare Pages
status: accepted
date: 2026-06-16
---

# ADR-007: Shell app deployment to Cloudflare Pages

## Context

The `apps/shell` Vite/React SPA needs a production deployment target. The domain `example.invalid` is already on Cloudflare DNS. Two TypeScript build errors currently block `tsc -b`: missing `vite/client` types in tsconfig and an explicit `.tsx` extension in the `main.tsx` import.

Cloudflare Pages is the established platform for all example.invalid apps (see ADR-003).

## Decision

Deploy `apps/shell` to Cloudflare Pages as a static SPA, built from the monorepo root.

**Build configuration:**

- Build command: `npm run build --workspace=apps/shell` (run at repo root so workspace deps resolve)
- Output directory: `apps/shell/dist`
- Root directory: `/` (repo root, not `apps/shell`)

**SPA routing:** Add `apps/shell/public/_redirects` containing `/* /index.html 200` so Cloudflare Pages handles client-side routes without returning 404 on direct navigation.

**Environment variables:** `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are set as Pages environment variables (not secrets) because Vite bakes them in at build time.

**Custom domain:** `example.invalid` pointed to the Pages project via Cloudflare dashboard (no external DNS change needed).

**Prerequisites (before first deploy):**

1. Add `"types": ["vite/client"]` to `apps/shell/tsconfig.json` so `import.meta.env` resolves
2. Drop the `.tsx` extension from the `./App` import in `src/main.tsx`

## Consequences

- Passkey RP ID (`example.invalid`) only works once the custom domain is live — local dev cannot test the full passkey flow
- Some corporate networks may block `example.invalid` on first deploy; test on hotspot
- Additional myargus apps (budget, stockade) follow the same pattern when deployed

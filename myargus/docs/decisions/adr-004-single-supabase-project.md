---
title: ADR-004 — Single Supabase Project for myargus
status: accepted
date: 2026-06-09
---

# ADR-004: Single Supabase Project for myargus

## Context

The prior state had per-app Supabase projects (Stockade: `project-ref`, Budget: separate project, private-repo: separate Vercel project). Each managing its own project means separate auth configurations, separate billing, separate connection pools, and no shared types across apps.

## Decision

All `example.invalid` user-facing apps share **one Supabase project** (`myargus`, region `your-region`, project ID `project-ref`).

Schema isolation via Postgres schemas per domain:

| Schema | Owns |
|--------|------|
| `stockade` | Inventory tables |
| `edms` | Document management tables (future) |
| `public` | Shared auth extensions only |

The `packages/db` workspace generates TypeScript types from this single project via `supabase gen types --schema stockade,edms,plans,github`.

## Consequences

- **Single auth surface** — one Supabase Auth config, one RP ID (`example.invalid`), one passkey setup. Cross-app SSO is first-class.
- Migrations must be namespaced (`stockade.products`, not `public.products`)
- RLS policies enforced per schema; cross-schema reads disallowed by default
- Stockade Phase 4 migration retires `project-ref` after schema copy
- `private-repo` remains on its own Supabase project — it is `private-repo/` infra, not a user-facing app, and is not subject to this decision

## Amendment (2026-10-17): budget data left

budget was never a myargus app: it has always been its own repo (`example-owner/private-repo`).
budget ADR-008
moved its financial tables to a self-hosted Postgres, so the `budget` schema no longer belongs
to this project. It was dropped from the table above and from the `packages/db` gen script
in issue; dropping `budget.*` on
the cloud project is private-repo.
budget still signs in through this project's Supabase Auth, so the single auth surface
above still includes it.

## Amendment (2026-11-11): holds through the per-host split

The split of myargus into one repo per host
(Map: split the myargus monorepo for independent deploys and CI;
Spec: split myargus into per-host repos (reader first, then stockade))
does not change this ADR: it holds as written.

The one Supabase project, `supabase/migrations`, the Edge Functions, `docs/supabase-config.md` and
`packages/db` stay in myargus until
Retire Supabase across every app deletes
them. A moved app's new migration lands in myargus, so there is one writer.

## Amendment (2026-12-12): where the data goes

Retiring Supabase moves myargus app data to self-hosted SQLite, not Cloudflare D1, as decided in
Choose the data store per app. D1 was raised again and declined
(issue).

This ADR holds for each app until that app has moved. Each move copies the data, checks row counts, switches the app and leaves the
Supabase copy untouched for 14 quiet days; rolling back points the app at Supabase again. Auth is decided in
Choose the auth replacement per app and the self-hosted API in
Design the self-hosted API the browser apps use for their data. A new ADR
supersedes this one when both close.

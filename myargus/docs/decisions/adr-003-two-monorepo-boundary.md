---
title: ADR-003 — Two-Monorepo Boundary (private-repo / myargus)
status: accepted
date: 2026-06-09
---

# ADR-003: Two-Monorepo Boundary

## Context

The Argus system has grown to cover two distinct concerns:

1. **AI infrastructure** — Claude Code config, hook bridges, MCP servers, orchestration tooling. Internal, never deployed to a public URL, managed by the developer.
2. **User-facing applications** — Stockade, Budget, and future apps served under `example.invalid`. Deployed publicly, with end-user UIs, shared auth and database infrastructure.

Keeping both concerns in one repo creates confusion about what is deployable, what is internal, and what the deployment pipeline should cover.

## Decision

The system is structured as **two monorepos**:

### `private-repo/` — AI infrastructure (private, internal)

Located at `~/private-repo/`. Not deployed to `example.invalid`. Contains Claude Code config, hook bridges (`private-repo`), MCP servers (`private-repo`), context docs, and CLI tooling.

### `myargus/` — User-facing applications (public, deployed)

Located at `<checkout>/`. All apps deployed under `example.invalid` subdomains.

```
myargus/
├── apps/
│   ├── shell/      → example.invalid (home/auth entry point)
│   ├── stockade/   → stockade.example.invalid
│   └── edms/       → edms.example.invalid (future)
└── packages/
    ├── ui/         Shared Tailwind component library
    └── db/         Supabase-generated TypeScript types
```

New projects default to one of the two monorepos. No more standalone repos per service.

## Consequences

- Only `myargus/` has a Cloudflare Pages deployment; `private-repo/` never gets a public deploy
- Phase 6 migration folds `private-repo`, `private-repo`, `private-repo`, and `private-repo` into `private-repo/packages/` and `private-repo/config/`
- Standalone repos (`private-repo`, `private-repo`, `private-repo`, `private-repo`) are retired after Phase 6 migration
- `myargus/` npm workspaces allow shared types (`packages/db`) and shared UI (`packages/ui`) without publishing to npm

## Amendment (2026-10-17)

budget never moved in: it is its own repo (`example-owner/private-repo`), served at `budget.example.invalid`
as an external app (ADR-008), so it was dropped from the tree above. `packages/ui` was removed
with zero importers; apps take UI components from the private-repo registry instead
(issue).

## Amendment (2026-11-11): one repo per host

The line "No more standalone repos per service" no longer holds for myargus. The owner chose on
11 Nov 2026 to split it for independent deploys and CI, one repo per host
(Map: split the myargus monorepo for independent deploys and CI;
Spec: split myargus into per-host repos (reader first, then stockade)).

- **myargus keeps** the shell, briefings, knowledge and jobs (the `example.invalid` PWA) and the jobs-api Worker.
- **reader** (with the reader-api Worker) and **stockade** each leave to a repo of their own, one repo per host. Reader moves first, then stockade.
- **budget and the electricity app are untouched.**

The split between `private-repo/` and `myargus/` is otherwise unchanged.

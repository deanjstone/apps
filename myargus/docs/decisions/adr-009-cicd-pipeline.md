---
title: ADR-009 — CI/CD pipeline for the myargus monorepo
status: accepted
date: 2026-07-01
---

# ADR-009: CI/CD pipeline for the myargus monorepo

> **Amended 2026-10-19:** production deploys run on a push to the `deploy` branch, not to `main`. See [deploy-branch.md](../deploy-branch.md).

## Context

The initial `.github/workflows/deploy.yml` was written to get CI unblocked quickly. On
review it has several gaps relative to the local `deploy.sh` and to standard practice for
a Cloudflare Pages + npm workspaces + Vite + TypeScript monorepo:

- The `apps/reader` build and its merge into `apps/shell/dist/reader/` are absent — CI
  deploys are missing the reader app entirely.
- No `npm run typecheck` step; type errors only surface as build failures or runtime bugs.
- Shell and knowledge deploy sequentially in a single job despite being independent.
- No PR preview deployments — changes ship to production before any review.
- `workers/reader-api` has no CI deploy path at all.

The URL taxonomy established in ADR-008 also collapses the separate `knowledge` CF Pages
project into the shell dist, making the knowledge deploy step redundant as a standalone
Pages deployment.

## Decision

Restructure the deploy workflow around a typecheck gate and three parallel, independently
scoped deploy jobs:

```
typecheck
├── deploy-shell
├── deploy-knowledge   (until ADR-008 migration is complete, then removed)
└── deploy-reader-api  (path-filtered: workers/reader-api/**)
```

**Typecheck gate:** `npm run typecheck` runs first across all workspaces. All deploy jobs
`needs: typecheck` and will not start if type errors are present.

**`deploy-shell`** builds `apps/shell`, then builds `apps/reader`, merges the reader dist
into `apps/shell/dist/reader/`, and deploys the combined output to the `myargus` CF Pages
project. Once ADR-008's knowledge migration is complete, knowledge is added to this same
build-and-merge chain.

**`deploy-reader-api`** runs `wrangler deploy` from `workers/reader-api/` and is triggered
only on `push: branches: [main]` when files under `workers/reader-api/**` change, via a
path filter. It does **not** run on `pull_request`: Workers have no branch-preview
equivalent, so `wrangler deploy` from a PR would ship unreviewed code to the production
Worker. If Worker PR previews become necessary later, use `wrangler versions upload`.

**PR preview deployments (Pages jobs only):** the Pages deploy jobs trigger on
`pull_request` in addition to `push: branches: [main]`. On PRs the `--branch` flag passes
the head branch name, causing CF Pages to create a preview URL rather than updating
production.

**Tooling:** `cloudflare/wrangler-action@v3` for all Pages and Worker deploys. Secrets
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` are stored as GitHub repository secrets.
Node 22 with `actions/setup-node` pnpm caching.

**Implemented** in the repo: `deploy.yml` (typecheck gate, `deploy-shell`, `deploy-knowledge`, `deploy-stockade`)
and `deploy-reader-api.yml` — the Worker lives in its own workflow so GitHub's native `paths` filter applies.

## Consequences

- Type errors are caught before any build runs, not after a partial deploy.
- PR preview URLs make it possible to review visual and functional changes before merge.
- The reader app is present in every CI-triggered deploy, closing the gap with `deploy.sh`.
- `workers/reader-api` changes are automatically deployed without manual `./deploy.sh reader-api`.
- Once the knowledge subdomain migration (ADR-008) is complete, the `deploy-knowledge`
  CF Pages job is removed and knowledge becomes part of the `deploy-shell` merge chain.
- The separate `knowledge` CF Pages project is retired as part of that migration.
- Tracked in the private tracker.

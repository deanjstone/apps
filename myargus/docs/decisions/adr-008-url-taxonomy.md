---
title: ADR-008 — example.invalid URL taxonomy
status: superseded
date: 2026-07-01
superseded_by: ADR-012
---

# ADR-008: example.invalid URL taxonomy

> Superseded by ADR-012 and by the private tracker (the links registry, `links.json`): hosts, paths and URL builders now come from the registry, not from this list.

## Context

As more apps are built under example.invalid, URL assignment has been ad-hoc. The reader app was
deployed at `example.invalid/reader/` while knowledge landed at `knowledge.example.invalid` — a
structural inconsistency with no documented rule. APIs have also proliferated on per-app
subdomains (`api.read.example.invalid`) rather than a shared base.

Four categories of service need stable, predictable URL patterns:

- **External apps** — large standalone products (budget, stockade) that live in their own
  repos and deploy independently
- **Internal apps** — tools tightly integrated with the authenticated shell (reader,
  knowledge), sharing the same deployment and auth context
- **APIs** — Cloudflare Workers backing specific apps
- **MCP servers** — Cloudflare Workers exposing MCP endpoints to agents

Without a written taxonomy, each new service requires a bespoke decision and risks further
inconsistency.

## Decision

Adopt the following four-bucket URL taxonomy:

| Type | Pattern | Hosting model |
|------|---------|---------------|
| External apps | `<app>.example.invalid` | Separate repo; Cloudflare Pages (static/edge) or self-hosted via Cloudflare Tunnel (operations-heavy), CNAME |
| Internal apps | `example.invalid/<app>/` | Merged into shell dist, single CF Pages deploy |
| APIs | `api.example.invalid/<app>` | Cloudflare Worker, shared custom domain |
| MCP servers | `mcp.example.invalid/<app>` | Cloudflare Worker, shared custom domain |

**External apps** have their own deployment lifecycle, repository, and subdomain CNAME.
They are independently deployed and not merged into the shell dist. Static/edge apps
deploy to Cloudflare Pages; operations-heavy apps are hosted on the self-hosted and exposed
via Cloudflare Tunnel, per the cross-project development strategy (2026-07-02) — the
self-hosted is the primary host for operations-heavy apps to avoid CF free-tier limits.
Current examples: `stockade.example.invalid` (CF Pages), `budget.example.invalid` (self-hosted).

**Internal apps** are built as Vite SPAs in this monorepo, set `base: '/<app>/'` in their
Vite config, and are merged into `apps/shell/dist/<app>/` at deploy time — the same
technique already used for reader (see `deploy.sh` lines 97–99). This keeps the CF Pages
project count low and colocates apps that share the shell's auth context.

**APIs** use `api.example.invalid/<app>` as their path prefix. A single `api.example.invalid`
Worker Custom Domain routes by path to the correct Worker. This avoids a new subdomain per
API and makes the API surface discoverable.

**MCP servers** follow the same pattern on `mcp.example.invalid/<app>`.

## Consequences

- `apps/knowledge` must migrate from `knowledge.example.invalid` to `example.invalid/knowledge/`:
  set `base: '/knowledge/'` in its Vite config, merge its dist into the shell dist at
  deploy time, retire the separate CF Pages project, and redirect the old subdomain.
- `workers/reader-api` must move its route from `api.read.example.invalid` to
  `api.example.invalid/reader`; the reader app's API base URL updates accordingly.
- `private-repo` (private-repo repo) must move from `memory.example.invalid/mcp` to
  `mcp.example.invalid/memory`; all MCP client configs and `~/.claude.json` update accordingly.
- Future apps are classified at creation time using this table — no per-app URL debate.
- Internal apps grow the shell build time slightly; external apps remain fully independent.
- Tracked in the private tracker.

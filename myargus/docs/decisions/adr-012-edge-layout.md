---
title: ADR-012 — example.invalid edge layout
status: accepted
date: 2026-11-02
summary: "ADR-012: everything is served at the edge; UIs on <host>.example.invalid, machine endpoints on api.example.invalid/<app>; Access default-deny; one registry in edge/ owns every hostname binding. Supersedes ADR-008."
read_when:
  - adding or moving an app, host, route or API path on example.invalid
  - deciding whether something may be public, or how it is protected
  - touching DNS, Worker routes, custom domains, Pages domains or Cloudflare Access
  - changing an app's wrangler routes or custom_domain
---

# ADR-012: example.invalid edge layout

Supersedes [ADR-008](adr-008-url-taxonomy.md). Decided with the owner on 2 Nov 2026 in the map Map: example.invalid edge layout (routes, hosting, Access, registry).

## Context

ADR-008 sorted services into four buckets by type (external app, internal app, API, MCP) and left hosting open: static apps on Pages, operations-heavy apps on self-hosted behind a Cloudflare Tunnel with public hostnames. In practice the layout drifted. From an app you could not predict its URL, where it ran or how it was protected; adding an app was ad hoc; nobody could say with confidence what was public; and leftovers accumulated (`api.read.example.invalid`, `board.example.invalid`, a tunnel catch-all on `api.example.invalid`, a reader Pages project with no domain). Five tunnel hostnames, five Worker routes, three Worker custom domains, five Pages projects and five Access apps were each created by hand in different places, and each app's `wrangler` config declared its own routes.

## Decision

**1. Everything is served at the edge.** Only Pages and Workers serve the public. Self-hosted services lose their public hostnames. A self-hosted-backed UI is a Worker serving static assets and forwarding its API to self-hosted over a Workers VPC binding to the tunnel. Workers VPC is open beta (free, no SLA, no GA date), and SSE and WebSocket support through it are unconfirmed, so the self-hosted Worker pattern depends on the spike Spike: SSE and WebSocket through a Workers VPC binding. If the spike fails, the fallback is a tunnel hostname behind an Access service token plus a shared-secret header, which keeps a public DNS name with Access in front.

**2. Naming is hybrid.** Each UI is `<host>.example.invalid`. Every machine endpoint (API, MCP server, webhook) is `api.example.invalid/<app>/…`. The `mcp.`, `memory.`, `vault.` and `api.read.` hosts and path-mounted UIs (`example.invalid/<app>/`) are retired.

**3. UI hosts are three PWAs plus named exceptions.** `example.invalid` (plans, briefings, knowledge, jobs), `ops.example.invalid` (hub, watchtower dashboard, capture) and `reader.example.invalid` are single-page apps; a module is a route area inside its host's app, not a separate app. `mail.example.invalid` is the email UI; `taskview.example.invalid` is the third-party task app behind a pass-through Worker, the one non-PWA exception; `budget.example.invalid` and `stockade.example.invalid` are standalone.

**4. UI protection is default-deny.** One Access app on `*.example.invalid` admits only the owner; the apex `example.invalid` is its own Access app because the wildcard does not cover it. The only exceptions are `audience: app` hosts (budget and stockade, serving invited people with app-managed accounts), each recorded in `edge/exposed.yaml` with a reason and a declared sign-up policy. Browsers reach their backends through same-origin `/api/*` on the UI host, forwarded by the UI Worker; they never call `api.example.invalid`.

**5. Machine protection.** One Access app on `api.example.invalid` requires a service token. A short registered bypass list in `edge/exposed.yaml` exempts `/<app>/webhook/*` (HMAC verified in code) and `/<app>/mcp` (bearer verified in code, so claude.ai connectors work). A bypass is legal only under `api`, and every bypass names how the code verifies it.

**6. One registry owns every binding.** `edge/apps.yaml` (hosts, `api.apps`, access presets), `edge/exposed.yaml` and `edge/modules.yaml` live in this repo. They are the only owner of hostnames, DNS, Worker routes and custom domains, Pages domains and Access. Apps' `wrangler` configs carry no `routes` or `custom_domain`, and a shared CI check fails any that do. `links.json` for the private-repo link registry is generated from these files. Every entry has a status: `live`, `alias`, `redirect`, `retired` or `planned`.

**7. A deploy-branch job applies the registry.** A push to `deploy` touching `edge/**`, promoted by the owner's hub approval, runs a stateless TypeScript script that diffs the registry against live Cloudflare. It runs on a dedicated self-hosted runner (`edge-apply`, own user and own Bitwarden Secrets Manager token) with the write token `edge-apply`. PRs and a daily drift check use the read-only token `edge-plan`. The PR plan is stored; apply aborts if the plan for the deploy SHA differs. Apply deletes only entries marked `retired`; unknown live resources are reported as drift and never deleted. Drift opens one `edge-drift` issue and notifies the owner; it is never auto-reverted.

**8. Migration is per app.** An old host stays aliased until Worker analytics show 14 days with no hits. Browser UIs 301 to the new host; machine endpoints keep serving without a redirect, since MCP and webhook clients do not reliably follow redirects. Callers (MCP configs, GitHub webhooks, agents) update in the same ticket as the app. The three PWAs need a one-time reinstall.

**A new app** is one entry in `edge/apps.yaml` (plus `modules.yaml` for a module), the app's own code deploy, a passing plan check and a hub approval.

## Consequences

- ADR-008 is superseded. Its consequences (knowledge at `example.invalid/knowledge/`, memory at `mcp.example.invalid/memory`) no longer hold; knowledge becomes a module of the myargus PWA and memory moves to `api.example.invalid/memory/mcp`.
- The decisions 2, 7 and 9 of [Map: governed link construction for example.invalid and tailnet hosts](https://github.com/deanjstone/frontend/issues/1) (path-mounted apps, memory and vault under `mcp.`, edge config check-only) are superseded; its open tickets need revising.
- Two new Cloudflare tokens (`edge-plan`, `edge-apply`) must be minted into Bitwarden Secrets Manager, the `edge-apply` runner registered, and this repo added to the hub's promotion repos. These are owner steps.
- The PWA merge (briefings, knowledge and jobs into the shell; watchtower UI and capture into `private-repo`; capture's server into the private-repo server) is build work after the spec.
- Self-hosted-backed UIs depend on a beta Cloudflare product. A GA delay or a failed spike falls back to decision 1's Access-fronted tunnel hostname.
- budget and stockade stay exposed until the auth replacement for Supabase (Choose the auth replacement per app) is decided; if Access is chosen they move to a `guests` preset and leave `exposed.yaml`.
- Leftovers are deleted as their traffic reaches zero: `api.read.example.invalid`, `board.example.invalid`, the tunnel catch-all on `api.example.invalid`, and the retired hosts `capture.`, `watchtower.`, `knowledge.`, `memory.`, `mcp.` and `vault.`.

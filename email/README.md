# Argus Email

An inbox Worker for shared mailboxes: a web UI with threading, compose and reply, search, Web Push
and an OAuth 2.1 MCP server at `/mcp`, with idempotent sends and a daily send cap. It runs on
Cloudflare Workers, D1, R2, Queues and Email Sending.

## Layout

- `apps/email/`: the inbox Worker (web UI, API, MCP server, D1 migrations under `apps/email/migrations/`).
- `apps/email-worker/`: legacy ingest Worker, kept for mail that is still routed to it.
- `apps/email-mcp/`: legacy MCP Worker and a local stdio server.

One pnpm workspace with one lockfile. `apps/email/NOTICE` lists the upstream Apache-2.0 snapshot
and every change made to it.

## Check

```sh
pnpm install
NODE_OPTIONS=--max-old-space-size=1536 bash scripts/check.sh
```

`scripts/check.sh` lints, typechecks, builds and tests each app, then runs the repo's own checks.
It prints `check: pass <sha>` on success.

## Configuration

Every private value is supplied at deploy time, not committed. `.env.example` lists each variable
and its secret-store key name. Copy it to `.env` (gitignored) and fill it in for local scripts.
Worker configs hold `${NAME}` placeholders that the deploy fills; a placeholder with no value stops
the deploy.

Set the custom domain in `apps/email/wrangler.jsonc` and `apps/email-mcp/wrangler.jsonc`. The shipped
value is `example.com`, a placeholder.

## Licence

Apache-2.0. See `LICENSE`. Third-party notices stay with their packages.

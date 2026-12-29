# @argus/email-worker

Cloudflare Worker for the Argus shared inbox: inbound ingest via Email Routing. Messages land
in D1 (`argus-agent-email`) with raw MIME in R2 (`argus-agent-email`). Outbound send lives in
[`apps/email-mcp`](../email-mcp/).

The agent-facing half of this inbox is [`apps/email-mcp`](../email-mcp/), which reads the same
D1 database and R2 bucket. This package is the transport; that one is the tool surface.

## Run

```bash
pnpm run dev        # wrangler dev
pnpm run typecheck  # runs `wrangler types` first
pnpm run test       # vitest (workers pool)
```

## Deploy

```bash
pnpm run deploy     # wrangler deploy → Worker `argus-agent-email`
```

No `deploy.sh`: this package is a Worker and nothing else, so `wrangler deploy` *is* the deploy.
D1 schema changes go through [`migrations/`](migrations/).

## Forwarding

Every inbound message is also forwarded to the address in the `FORWARD_ADDRESS` var
(a placeholder in `wrangler.jsonc`, filled at deploy from Secrets Manager key `EMAIL_FORWARD_ADDRESS`), so the shared inbox is readable from an ordinary mail client without
going through `email-mcp`. Forwarding happens *after* the D1/R2 write and its failures are
logged rather than thrown — a rejected `email()` makes Cloudflare retry delivery, which
would insert the same message twice.

The target must be a **verified destination address** on the Cloudflare account
(Email Routing → Destination addresses). Cloudflare will not deliver to an unverified
address, and verification is a one-time click in an email Cloudflare sends to it. Remove
the `FORWARD_ADDRESS` var to turn forwarding off.

## Layout

- `src/worker.ts` — the Worker entrypoint (email handler)
- `src/{db,storage,thread,mime}.ts` — persistence, threading, MIME parsing
- `test/` — vitest suite

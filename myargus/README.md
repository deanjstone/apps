# myargus

Apps for example.invalid: the shell, reader and stockade apps, their shared packages (`packages/`), the Cloudflare Workers (`workers/`) and the Supabase migrations and functions (`supabase/`).

Status: a cut, not yet published. Nothing here is deployed or enrolled.

## Setup

1. Install the workspace with pnpm.
2. Copy `.env.example` to `.env` and fill the placeholders. Real values are not in this repo.
3. Run `bash scripts/check.sh` for the local check.

## Placeholders

- The tailnet host in `links.json` and the generated `apps/*/src/lib/links.ts` and `workers/*/src/lib/links.ts` is `tailnet-host.example-tailnet.invalid`. Replace it with your own tailnet name.
- The low-stock alert cron reads the Supabase anon key from the database setting `app.settings.anon_key`. Set that setting before the migration runs. The Supabase project URL in that migration is still the source project's.

## Licence

Apache-2.0. See `LICENSE`.

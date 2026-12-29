# Atto

A telemetry dashboard: a Cloudflare Worker with a D1 database, a React web app and a collector that reads device telemetry into the database.

Status: a cut, not yet published. Nothing here is deployed or enrolled.

## Setup

1. Install the workspace with pnpm.
2. Copy `.env.example` to `.env` and fill the placeholders. Real values are not in this repo.
3. Run `bash scripts/check.sh` for the local check.

## Placeholders

- The public hostname in `links.json`, `wrangler.jsonc` and the generated `src/lib/links.ts` is `app.example.invalid`. Replace it with your own domain.
- The tailnet host is `tailnet-host.example-tailnet.invalid`, and the tailnet ports are placeholders from 9100. Replace them with your own.
- The Cloudflare Access audience and ingest client id in the tests are synthetic test values.
- Vehicle identifiers, tariffs and charging sites in the fixtures are synthetic.

## Licence

Apache-2.0. See `LICENSE`.

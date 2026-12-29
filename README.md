# apps (agora)

Four small web apps, each in its own folder with its own lockfile.

| Folder | What it is |
|---|---|
| `myargus/` | Web app shell, reader and stockade apps, with their Workers and database migrations |
| `sparky/` | Electricity usage monitor PWA and its Worker |
| `atto/` | Vehicle telemetry dashboard: Worker, web app and collector |
| `email/` | Shared inbox: web app, Worker and MCP endpoint |

## Check

Run a folder's check from inside it:

```bash
pnpm install --frozen-lockfile
pnpm run check
```

## Placeholders

Hostnames, account ids and keys are placeholders. Copy each folder's `.env.example` and fill in your own values. Nothing in this repo deploys.

## Licence

Apache-2.0. See `LICENSE`.

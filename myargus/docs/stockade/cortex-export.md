---
title: CORTEX Export — Weekly Inventory Snapshot
project: stockade
status: approved
---

# CORTEX Export — Weekly Inventory Snapshot

Writes one markdown note per ISO week, `CORTEX/PROJECTS/Stockade/inventory-YYYY-Www.md`, summarising the stockade inventory (issue 202).

## Design

The issue's open questions, answered:

| Question | Decision |
|---|---|
| Delivery | **Pull.** An Edge Function cannot write to the vault's filesystem. The Syncthing host runs `scripts/cortex-export-pull.sh`, which GETs the function and writes the note into the synced vault. Syncthing carries it from there. |
| Frequency | **Weekly**, driven by a timer on the Syncthing host, not pg_cron. A pg_cron call would have nowhere to deliver the result. Running the script by hand gives an on-demand export, and re-running in the same week overwrites that week's note. |
| Format | **Grouped by location**, by full path (`Kitchen › Fridge`), with unassigned items last. A *Low stock* and an *Expiring soon* (14 days) section sit above the per-location tables. |

## Pieces

- `supabase/functions/cortex-export/index.ts` is the Edge Function. It accepts GET only and returns `text/markdown`, with the note's filename in `Content-Disposition`.
- `supabase/functions/cortex-export/snapshot.ts` holds the pure rendering and token check. It is not imported by stockade: `apps/stockade/src/lib/cortexExport.test.ts` pins the function's request and response contract from fixtures inside the app, so the app's tests stand alone when it leaves this repo (issue 484). Change the fixtures in the same push as a deliberate contract change.
- `scripts/cortex-export-pull.sh` runs on the Syncthing host. It validates the filename and writes the note atomically, so Syncthing never sees a partial file.

## Auth

The functions gateway still verifies a JWT, and the caller sends the anon key. The anon key is public, so the inventory itself sits behind a second secret, `CORTEX_EXPORT_TOKEN`, sent as `x-cortex-export-token`. The function reads only rows for `CORTEX_EXPORT_USER_ID`.

## Activation

These are live steps, and none of them has been done yet:

1. Generate an export token and store it in Bitwarden.
2. Set the function secrets:
   ```bash
   npx supabase secrets set --project-ref iyqhnvandyalaujyqbtj \
     CORTEX_EXPORT_TOKEN=<token> \
     CORTEX_EXPORT_USER_ID=<auth user uuid>
   ```
3. Deploy the function: `npx supabase functions deploy cortex-export --project-ref iyqhnvandyalaujyqbtj`.
4. On the Syncthing host, install a weekly `systemd --user` timer. It sources `SUPABASE_ANON_KEY` and `CORTEX_EXPORT_TOKEN` from Bitwarden and runs the pull script.

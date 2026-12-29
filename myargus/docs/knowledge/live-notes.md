# Live notes (the knowledge module)

A live note carries an `objective` that agent-engine re-runs against the knowledge graph on a cadence, rewriting the note body. Map; built in the private tracker.

## Storage

`public.knowledge_live_notes`, from `supabase/migrations/20261022000000_knowledge_live_notes.sql`. It sits in `public` beside the other `knowledge_*` tables, so no exposed-schema change is needed. Owner-only RLS (`TO authenticated`), and `user_id` defaults to `auth.uid()`.

The schedule and the error state live on the row: `interval_minutes`, `last_run_at`, `is_active`, `consecutive_failures`, `last_error`, `last_error_at`, `pause_reason` (`user` or `auto-failure`, only while paused: a check enforces it). The migration is applied by the owner (`supabase db push` or the Supabase MCP `apply_migration`); the repo change alone changes no live data. Until it is applied the pages show the database error on load.

## UI

`/live-notes` (list, create form) and `/live-notes/:id` (detail, edit). Data layer in `src/lib/live-notes.ts`; status labels, cadence presets, title derivation and the friendly error line in `src/lib/live-notes-status.ts`.

`noteStatus` picks one of five labels: Paused or Auto-paused (by `pause_reason`) when inactive, else Failing when `consecutive_failures > 0`, else Waiting for first run when `last_run_at` is null, else Active.

Resume (list or detail) sets `is_active`, clears `pause_reason` and resets `consecutive_failures`. It leaves `last_error` alone: only a successful run clears it.

## Run now

Every "Run now" control goes through `runLiveNoteNow` in `src/lib/live-notes-run.ts`, which POSTs agent-engine's `/task/live-notes/:id/run` (issue, myargus) with the owner's Supabase access token as a bearer. The route refreshes that one note whether or not it is due.

The base URL is the build-time `VITE_AGENT_ENGINE_URL`, the same repo variable the shell's live-note controls read. Unset, `RUN_NOW_AVAILABLE` is `false` and every control renders disabled with the reason as a tooltip. Set, the controls enable; the browser must be on the tailnet and its origin in agent-engine's `ARGUS_CORS_ORIGINS`. A run that fails rejects with the recorded error; the detail page reloads the note after every run, so the new body, or the failure the engine wrote to the row, shows at once.

Notes also refresh on their own cadence: agent-engine's `live-notes-tick.timer` hits the tick route every 10 minutes.

## Browser check

`pnpm --filter @myargus/shell harness`, then `node apps/shell/harness/knowledge-live-notes-check.mjs [screenshot-dir]`. The harness serves the real pages and data layer at `/knowledge/live-notes` against an in-memory table (`apps/shell/src/harness/fakes/knowledge-supabase.ts`); `?notes=empty` starts it empty.

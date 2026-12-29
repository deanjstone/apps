-- knowledge live notes: the note row and its schedule (, map ).
--
-- A live note re-runs its objective against the knowledge graph on a cadence
-- and rewrites its body. Per  the schedule lives on the row itself
-- (interval_minutes, last_run_at, is_active); per  so does the error
-- state (consecutive_failures, last_error, last_error_at, pause_reason).
-- agent-engine's tick, which is not built yet, reads and writes these columns
-- with the service role; the signed-in owner manages their own notes from
-- apps/knowledge.
--
-- pause_reason only means something while the note is paused, so the table
-- refuses one on an active note. consecutive_failures is reset by the app on
-- resume, not by the database.
--
-- Lives in public beside the other knowledge_* tables, so no exposed-schema
-- change is needed. user_id defaults to auth.uid() so the app can insert
-- without sending it; WITH CHECK still rejects a row naming another user.
--
-- Idempotent: safe to re-apply. Requires 20261011000000_knowledge_touch_updated_at.sql
-- for the updated_at trigger function.
-- Apply via: supabase db push  OR  Supabase MCP apply_migration

CREATE TABLE IF NOT EXISTS public.knowledge_live_notes (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID        NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  title                TEXT        NOT NULL,
  objective            TEXT        NOT NULL,
  body                 TEXT        NOT NULL DEFAULT '',
  interval_minutes     INT         NOT NULL CHECK (interval_minutes > 0),
  last_run_at          TIMESTAMPTZ,
  is_active            BOOLEAN     NOT NULL DEFAULT true,
  consecutive_failures INT         NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
  last_error           TEXT,
  last_error_at        TIMESTAMPTZ,
  pause_reason         TEXT        CHECK (pause_reason IN ('user', 'auto-failure')),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT knowledge_live_notes_pause_reason_while_paused
    CHECK (pause_reason IS NULL OR NOT is_active)
);

-- The list page, newest first.
CREATE INDEX IF NOT EXISTS knowledge_live_notes_user_created
  ON public.knowledge_live_notes (user_id, created_at DESC);

-- The tick's "active notes due for a run" scan.
CREATE INDEX IF NOT EXISTS knowledge_live_notes_due
  ON public.knowledge_live_notes (last_run_at) WHERE is_active;

DROP TRIGGER IF EXISTS touch_updated_at ON public.knowledge_live_notes;
CREATE TRIGGER touch_updated_at BEFORE UPDATE ON public.knowledge_live_notes
  FOR EACH ROW EXECUTE FUNCTION public.knowledge_touch_updated_at();

REVOKE ALL ON public.knowledge_live_notes FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.knowledge_live_notes TO authenticated;
GRANT ALL ON public.knowledge_live_notes TO service_role;

ALTER TABLE public.knowledge_live_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "owner only" ON public.knowledge_live_notes;
CREATE POLICY "owner only" ON public.knowledge_live_notes
  FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

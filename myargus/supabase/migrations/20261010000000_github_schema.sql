-- GitHub app: one snapshot row per open issue or pull request across the
-- owner's repos, for the example.invalid/github/ Table and Board views. The self-hosted
-- collector (apps/github/collector) writes with the service role on a
-- 15-minute timer; the signed-in owner only reads. anon gets nothing.
-- Rows carry user_id so a second account on the shared Supabase project never
-- sees the owner's items (owner-read, like plans).
-- Idempotent: safe to re-apply. Apply via: supabase db push  OR  Supabase MCP
-- apply_migration. The schema must also be added to the API's exposed schemas
-- (db_schema), which is not SQL — see docs/supabase-config.md.

CREATE SCHEMA IF NOT EXISTS github;

CREATE TABLE IF NOT EXISTS github.github_items (
  -- GitHub's global node id (REST `node_id`), stable across renames.
  id              TEXT        PRIMARY KEY,
  user_id         UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  repo            TEXT        NOT NULL CHECK (repo ~ '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'),
  kind            TEXT        NOT NULL CHECK (kind IN ('issue', 'pr')),
  number          INT         NOT NULL CHECK (number > 0),
  title           TEXT        NOT NULL,
  state           TEXT        NOT NULL CHECK (state IN ('open', 'closed')),
  assignee        TEXT,
  labels          JSONB       NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(labels) = 'array'),
  created_at      TIMESTAMPTZ NOT NULL,
  updated_at      TIMESTAMPTZ NOT NULL,
  check_status    TEXT        CHECK (check_status IN ('success', 'failure', 'pending')),
  review_decision TEXT        CHECK (review_decision IN ('approved', 'changes_requested', 'pending')),
  -- When the collector last wrote this row; the app shows the newest as "synced".
  synced_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT github_items_pr_only_fields CHECK (
    kind = 'pr' OR (check_status IS NULL AND review_decision IS NULL)
  )
);

-- The Table view reads everything for the owner, newest activity first.
CREATE INDEX IF NOT EXISTS github_items_user_updated ON github.github_items (user_id, updated_at DESC);

-- Privileges: the service role writes everything (and bypasses RLS);
-- authenticated may only read.
REVOKE ALL ON SCHEMA github FROM PUBLIC, anon;
REVOKE ALL ON ALL TABLES IN SCHEMA github FROM PUBLIC, anon, authenticated;

GRANT USAGE ON SCHEMA github TO authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA github TO service_role;
GRANT SELECT ON github.github_items TO authenticated;

ALTER TABLE github.github_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "owner reads" ON github.github_items;
CREATE POLICY "owner reads" ON github.github_items
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);

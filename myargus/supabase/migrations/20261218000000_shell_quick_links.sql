-- Quick links for the shell Home page: the shortcuts a signed-in user
-- saves, synced across devices. The owner reads and writes only their own
-- rows; anon gets nothing. Idempotent: safe to re-apply. Apply via: supabase db
-- push OR Supabase Management API (see docs/supabase-config.md). The schema
-- must also be added to the API's exposed schemas (db_schema), which is not
-- SQL — see docs/supabase-config.md.

CREATE SCHEMA IF NOT EXISTS shell;

CREATE TABLE IF NOT EXISTS shell.quick_links (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  label      TEXT        NOT NULL CHECK (length(btrim(label)) > 0),
  href       TEXT        NOT NULL CHECK (length(btrim(href)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, href)
);

-- The Home page lists a user's links oldest first.
CREATE INDEX IF NOT EXISTS quick_links_user_created ON shell.quick_links (user_id, created_at);

-- Privileges: the owner manages their own links from the shell; the service
-- role bypasses RLS for maintenance. Nothing is granted to anon or PUBLIC.
REVOKE ALL ON SCHEMA shell FROM PUBLIC, anon;
REVOKE ALL ON ALL TABLES IN SCHEMA shell FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA shell FROM PUBLIC, anon, authenticated;

GRANT USAGE ON SCHEMA shell TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON shell.quick_links TO authenticated;
GRANT ALL ON shell.quick_links TO service_role;

ALTER TABLE shell.quick_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "own" ON shell.quick_links;
CREATE POLICY "own" ON shell.quick_links FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

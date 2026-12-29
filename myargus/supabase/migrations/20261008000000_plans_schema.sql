-- Plans feature (ADR-010, ): plan definitions and step-completion state
-- for the shell's /plans and /plans/<slug> routes. agent-engine publishes
-- plans with the service role; the signed-in owner reads them and checks off
-- steps. anon gets nothing.
-- Idempotent: safe to re-apply. Apply via: supabase db push  OR  Supabase MCP
-- apply_migration. The schema must also be added to the API's exposed schemas
-- (db_schema), which is not SQL — see docs/supabase-config.md.

CREATE SCHEMA IF NOT EXISTS plans;

CREATE TABLE IF NOT EXISTS plans.plans (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  slug       TEXT        NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title      TEXT        NOT NULL,
  subtitle   TEXT,
  session_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- A step is done when completed_at is set. 'predone' steps arrive from the
-- publisher already completed; 'user' steps are checked off in the shell.
CREATE TABLE IF NOT EXISTS plans.plan_steps (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id      UUID        NOT NULL REFERENCES plans.plans(id) ON DELETE CASCADE,
  position     INT         NOT NULL CHECK (position >= 0),
  kind         TEXT        NOT NULL DEFAULT 'user' CHECK (kind IN ('predone', 'user')),
  title        TEXT        NOT NULL,
  badge        TEXT        CHECK (badge IN ('wsl', 'win', 'server', 'generic')),
  check_label  TEXT,
  content      TEXT,
  done_note    TEXT,
  completed_at TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (plan_id, position)
);

-- /plans list. /plans/<slug> uses the slug unique index; its steps use the
-- (plan_id, position) unique index.
CREATE INDEX IF NOT EXISTS plans_user_updated ON plans.plans (user_id, updated_at DESC);

CREATE OR REPLACE FUNCTION plans.touch_updated_at() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS touch_updated_at ON plans.plans;
CREATE TRIGGER touch_updated_at BEFORE UPDATE ON plans.plans
  FOR EACH ROW EXECUTE FUNCTION plans.touch_updated_at();

DROP TRIGGER IF EXISTS touch_updated_at ON plans.plan_steps;
CREATE TRIGGER touch_updated_at BEFORE UPDATE ON plans.plan_steps
  FOR EACH ROW EXECUTE FUNCTION plans.touch_updated_at();

-- Privileges: the service role writes everything (and bypasses RLS);
-- authenticated may read, and may update only plan_steps.completed_at.
REVOKE ALL ON SCHEMA plans FROM PUBLIC, anon;
REVOKE ALL ON ALL TABLES IN SCHEMA plans FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION plans.touch_updated_at() FROM PUBLIC, anon, authenticated;

GRANT USAGE ON SCHEMA plans TO authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA plans TO service_role;
GRANT SELECT ON plans.plans, plans.plan_steps TO authenticated;
GRANT UPDATE (completed_at) ON plans.plan_steps TO authenticated;

-- RLS: the owner sees only their own plans, and steps of those plans.
ALTER TABLE plans.plans      ENABLE ROW LEVEL SECURITY;
ALTER TABLE plans.plan_steps ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "owner reads" ON plans.plans;
CREATE POLICY "owner reads" ON plans.plans
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "owner reads" ON plans.plan_steps;
CREATE POLICY "owner reads" ON plans.plan_steps
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM plans.plans p
      WHERE p.id = plan_steps.plan_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "owner checks off" ON plans.plan_steps;
CREATE POLICY "owner checks off" ON plans.plan_steps
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM plans.plans p
      WHERE p.id = plan_steps.plan_id
        AND p.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM plans.plans p
      WHERE p.id = plan_steps.plan_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

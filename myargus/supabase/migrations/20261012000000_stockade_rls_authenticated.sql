-- Stockade RLS for signed-in users only.
-- The baseline (20260701000000_stockade_baseline.sql) records the live
-- policies: no TO clause, so they apply to PUBLIC, anon included. auth.uid()
-- is null for anon, so nothing leaked, but 20260703000000 grants anon ALL on
-- these tables and RLS is the only barrier. Every policy now names
-- authenticated, with an explicit WITH CHECK, as the other schemas do
-- (20261009000000_rls_isolation_fixes.sql). Same name, same rule for a
-- signed-in user: the app sees no change.
--
-- Not covered: a row can still point at another user's location, category or
-- product, which the reader and knowledge tables check since .
-- Idempotent: safe to re-apply.
-- Apply via: supabase db push  OR  Supabase MCP apply_migration

DO $$
DECLARE
  target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['locations', 'categories', 'items', 'products', 'attachments', 'shopping_list'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "owner only" ON stockade.%I', target);
    EXECUTE format(
      'CREATE POLICY "owner only" ON stockade.%I FOR ALL TO authenticated
         USING ((SELECT auth.uid()) = user_id)
         WITH CHECK ((SELECT auth.uid()) = user_id)',
      target
    );
  END LOOP;
END
$$;

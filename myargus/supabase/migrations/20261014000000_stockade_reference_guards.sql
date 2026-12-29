-- Stockade cross-user references and location parent cycles.
--
-- 1. Cross-user references. "owner only" checks the row's own user_id but not
--    the row it points at, so a signed-in user could point an item or product
--    at another user's location or category, a location at another user's
--    parent, or a shopping-list entry at another user's product. The foreign
--    key confirms whether a guessed id exists, and the other user's delete
--    then reaches into the first user's rows (SET NULL, or CASCADE for
--    shopping_list). Same fix as reader and knowledge in
--    20261009000000_rls_isolation_fixes.sql: an EXISTS check in WITH CHECK.
--    USING and TO authenticated are as 20261012000000 left them.
--
--    attachments gets no check on entity_id. It is polymorphic with no
--    foreign key, so there is no cascade to reach across users and no
--    existence probe, and stockade.set_primary_attachment (20261013000000)
--    takes an entity id the caller supplies. The one cross-user effect left is
--    that a primary row on someone else's entity id would take its
--    attachments_one_primary slot, which needs that entity's UUID: RLS never
--    shows it to another user. categories reference nothing, so they keep
--    their policy as is.
--
-- 2. Location parent cycles. Only the client's parent picker (, PR )
--    prevented them. A trigger now rejects any insert or update whose
--    parent_id would make a location its own ancestor, self-parent included.
--    It walks up from the new parent, at most 100 levels, and also rejects a
--    tree deeper than that, since the walk cannot rule a cycle out there.
--
-- Idempotent: safe to re-apply. Aborts, changing nothing, if existing rows
-- already break a rule: run supabase/prechecks/20261014000000_stockade_reference_guards.sql
-- first, which counts them the same way.
-- Apply via: supabase db push  OR  Supabase MCP apply_migration

DO $$
DECLARE
  problems text;
BEGIN
  SELECT string_agg(rule || ': ' || violations, ', ' ORDER BY rule) INTO problems
  FROM (
    WITH RECURSIVE walk AS (
      SELECT id AS start, parent_id AS current, 1 AS depth
      FROM stockade.locations
      WHERE parent_id IS NOT NULL
      UNION ALL
      SELECT w.start, l.parent_id, w.depth + 1
      FROM walk w
      JOIN stockade.locations l ON l.id = w.current
      WHERE l.parent_id IS NOT NULL AND w.current <> w.start AND w.depth < 100
    )
    SELECT 'locations.parent_cycle' AS rule, count(DISTINCT start)::int AS violations FROM walk WHERE current = start
    UNION ALL
    SELECT 'locations.parent_depth', count(DISTINCT start)::int FROM walk WHERE depth = 100 AND current <> start
    UNION ALL
    SELECT 'locations.parent_id', count(*)::int
    FROM stockade.locations c JOIN stockade.locations p ON p.id = c.parent_id
    WHERE p.user_id <> c.user_id
    UNION ALL
    SELECT 'items.location_id', count(*)::int
    FROM stockade.items i JOIN stockade.locations l ON l.id = i.location_id
    WHERE l.user_id <> i.user_id
    UNION ALL
    SELECT 'items.category_id', count(*)::int
    FROM stockade.items i JOIN stockade.categories c ON c.id = i.category_id
    WHERE c.user_id <> i.user_id
    UNION ALL
    SELECT 'products.location_id', count(*)::int
    FROM stockade.products p JOIN stockade.locations l ON l.id = p.location_id
    WHERE l.user_id <> p.user_id
    UNION ALL
    SELECT 'products.category_id', count(*)::int
    FROM stockade.products p JOIN stockade.categories c ON c.id = p.category_id
    WHERE c.user_id <> p.user_id
    UNION ALL
    SELECT 'shopping_list.product_id', count(*)::int
    FROM stockade.shopping_list s JOIN stockade.products p ON p.id = s.product_id
    WHERE p.user_id <> s.user_id
  ) AS checks
  WHERE violations > 0;
  IF problems IS NOT NULL THEN
    RAISE EXCEPTION 'stockade: existing rows break the #275 rules (%); fix them before applying 20261014000000_stockade_reference_guards', problems;
  END IF;
END
$$;

-- ── policies ──────────────────────────────────────────────────────────────
-- A locations policy cannot query stockade.locations itself: Postgres rejects
-- it as infinite recursion. The parent check goes through this function,
-- which runs as the table owner, so RLS does not apply inside it; it still
-- answers only for the caller's own user id.
CREATE OR REPLACE FUNCTION stockade.owns_location(p_location_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM stockade.locations l
    WHERE l.id = p_location_id
      AND l.user_id = (SELECT auth.uid())
  );
$function$;

REVOKE ALL ON FUNCTION stockade.owns_location(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION stockade.owns_location(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "owner only" ON stockade.locations;
CREATE POLICY "owner only" ON stockade.locations FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND (parent_id IS NULL OR stockade.owns_location(parent_id))
  );

DROP POLICY IF EXISTS "owner only" ON stockade.items;
CREATE POLICY "owner only" ON stockade.items FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND (
      location_id IS NULL
      OR EXISTS (
        SELECT 1 FROM stockade.locations l
        WHERE l.id = items.location_id
          AND l.user_id = (SELECT auth.uid())
      )
    )
    AND (
      category_id IS NULL
      OR EXISTS (
        SELECT 1 FROM stockade.categories c
        WHERE c.id = items.category_id
          AND c.user_id = (SELECT auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "owner only" ON stockade.products;
CREATE POLICY "owner only" ON stockade.products FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND (
      location_id IS NULL
      OR EXISTS (
        SELECT 1 FROM stockade.locations l
        WHERE l.id = products.location_id
          AND l.user_id = (SELECT auth.uid())
      )
    )
    AND (
      category_id IS NULL
      OR EXISTS (
        SELECT 1 FROM stockade.categories c
        WHERE c.id = products.category_id
          AND c.user_id = (SELECT auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "owner only" ON stockade.shopping_list;
CREATE POLICY "owner only" ON stockade.shopping_list FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND EXISTS (
      SELECT 1 FROM stockade.products p
      WHERE p.id = shopping_list.product_id
        AND p.user_id = (SELECT auth.uid())
    )
  );

-- ── parent cycles ─────────────────────────────────────────────────────────
-- SECURITY INVOKER: a signed-in caller's walk sees only their own locations,
-- which after the policy above is the whole of their tree.
CREATE OR REPLACE FUNCTION stockade.reject_location_parent_cycle()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  max_depth CONSTANT integer := 100;
  closes_cycle boolean;
  depth integer;
BEGIN
  IF NEW.parent_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.id = OLD.id AND NEW.parent_id IS NOT DISTINCT FROM OLD.parent_id THEN
    RETURN NEW;
  END IF;
  IF NEW.parent_id = NEW.id THEN
    RAISE EXCEPTION 'stockade.locations: % cannot be its own parent (cycle)', NEW.id
      USING ERRCODE = 'check_violation';
  END IF;

  -- One re-parent at a time, so two concurrent updates cannot each close half
  -- of a cycle. The walk below then sees any re-parent committed before it.
  PERFORM pg_advisory_xact_lock(hashtext('stockade.locations.parent_id'));

  WITH RECURSIVE ancestors AS (
    SELECT l.id, l.parent_id, 1 AS depth
    FROM stockade.locations l
    WHERE l.id = NEW.parent_id
    UNION ALL
    SELECT l.id, l.parent_id, a.depth + 1
    FROM ancestors a
    JOIN stockade.locations l ON l.id = a.parent_id
    WHERE a.id <> NEW.id AND a.depth < max_depth
  )
  SELECT coalesce(bool_or(a.id = NEW.id), false), coalesce(max(a.depth), 0)
  INTO closes_cycle, depth
  FROM ancestors a;

  IF closes_cycle THEN
    RAISE EXCEPTION 'stockade.locations: parent % would make % its own ancestor (cycle)', NEW.parent_id, NEW.id
      USING ERRCODE = 'check_violation';
  END IF;
  IF depth >= max_depth THEN
    RAISE EXCEPTION 'stockade.locations: parent % is % or more levels deep', NEW.parent_id, max_depth
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$function$;

DROP TRIGGER IF EXISTS locations_no_parent_cycle ON stockade.locations;
CREATE TRIGGER locations_no_parent_cycle
  BEFORE INSERT OR UPDATE OF id, parent_id ON stockade.locations
  FOR EACH ROW EXECUTE FUNCTION stockade.reject_location_parent_cycle();

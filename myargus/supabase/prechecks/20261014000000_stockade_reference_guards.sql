-- Read-only pre-check for 20261014000000_stockade_reference_guards.sql.
-- One row per rule the migration enforces, with the number of existing rows
-- that break it. Every count must be 0 before the migration is applied; the
-- migration runs the same counts and aborts, changing nothing, if any is not.
-- Run as postgres (Supabase SQL editor or MCP execute_sql), so RLS hides nothing.
WITH RECURSIVE walk AS (
  -- From every location with a parent, follow parent_id up to 100 steps,
  -- stopping on reaching the start again.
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
WHERE p.user_id <> s.user_id;

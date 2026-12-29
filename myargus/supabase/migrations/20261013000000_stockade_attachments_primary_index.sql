-- One primary photo per entity.
-- The client upserted stockade.attachments with
-- onConflict 'entity_type,entity_id,is_primary', which no index backs, so
-- Postgres rejected every photo save with 42P10. a partial
-- unique index, so an entity has one primary photo and any number of others.
--
-- PostgREST's onConflict is a column list with no index predicate, and
-- Postgres only infers a partial index when ON CONFLICT repeats its WHERE, so
-- no .upsert() can target this index. The client calls
-- stockade.set_primary_attachment instead (see
-- packages/db/test/stockade-attachments-primary.test.ts). The function also
-- sets user_id from the caller: the column is NOT NULL with no default, and
-- the client never sent it.
--
-- Idempotent: safe to re-apply. Aborts, creating nothing, if an entity
-- already has more than one primary row.
-- Apply via: supabase db push  OR  Supabase MCP apply_migration

DO $$
DECLARE
  duplicates integer;
BEGIN
  SELECT count(*) INTO duplicates FROM (
    SELECT 1
    FROM stockade.attachments
    WHERE is_primary
    GROUP BY entity_type, entity_id
    HAVING count(*) > 1
  ) AS grouped;
  IF duplicates > 0 THEN
    RAISE EXCEPTION 'stockade.attachments: % entities have more than one primary attachment; resolve them before creating attachments_one_primary', duplicates;
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS attachments_one_primary
  ON stockade.attachments (entity_type, entity_id)
  WHERE is_primary;

-- SECURITY INVOKER: the "owner only" policy still decides who may write.
CREATE OR REPLACE FUNCTION stockade.set_primary_attachment(
  p_entity_type stockade.entity_type,
  p_entity_id uuid,
  p_storage_path text
)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  INSERT INTO stockade.attachments (user_id, entity_type, entity_id, storage_path, is_primary)
  VALUES (auth.uid(), p_entity_type, p_entity_id, p_storage_path, true)
  ON CONFLICT (entity_type, entity_id) WHERE is_primary
  DO UPDATE SET storage_path = EXCLUDED.storage_path;
$function$;

REVOKE ALL ON FUNCTION stockade.set_primary_attachment(stockade.entity_type, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION stockade.set_primary_attachment(stockade.entity_type, uuid, text) TO authenticated, service_role;

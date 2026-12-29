-- Stockade multi-device sync: publish the tables apps/stockade
-- subscribes to (src/lib/realtime.ts) on Supabase Realtime.
-- Idempotent: skips any table already in the publication, so re-applying is a
-- no-op. Apply via: supabase db push  OR  Supabase MCP apply_migration

DO $$
DECLARE
  target text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;

  FOREACH target IN ARRAY ARRAY['products', 'items', 'shopping_list'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'stockade'
        AND tablename = target
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE stockade.%I', target);
    END IF;
  END LOOP;
END
$$;

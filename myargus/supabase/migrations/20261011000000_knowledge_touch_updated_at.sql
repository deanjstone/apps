-- knowledge sync: keep updated_at current on every write.
--
-- The knowledge app pulls chats whose updated_at is past its last watermark.
-- updated_at only had DEFAULT NOW(), and the push upsert doesn't send it, so
-- an edited chat re-pushed from one device kept its original updated_at and
-- another device that had already synced never pulled the edit. A BEFORE
-- UPDATE trigger stamps the server's clock instead, overriding any value a
-- client sends. knowledge_clusters has the same column, so it gets the same.
--
-- Idempotent: safe to re-apply. Skipped if the knowledge tables
-- (packages/db/migrations/003-004) aren't in the project.
-- Apply via: supabase db push  OR  Supabase MCP apply_migration

CREATE OR REPLACE FUNCTION public.knowledge_touch_updated_at() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION public.knowledge_touch_updated_at() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  target text;
BEGIN
  IF to_regclass('public.knowledge_chats') IS NULL THEN
    RAISE NOTICE 'knowledge tables not present; skipping knowledge updated_at triggers';
    RETURN;
  END IF;

  FOREACH target IN ARRAY ARRAY['knowledge_chats', 'knowledge_clusters'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS touch_updated_at ON public.%I', target);
    EXECUTE format(
      'CREATE TRIGGER touch_updated_at BEFORE UPDATE ON public.%I
         FOR EACH ROW EXECUTE FUNCTION public.knowledge_touch_updated_at()',
      target
    );
  END LOOP;
END
$$;

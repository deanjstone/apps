-- knowledge tables: key every row per user.
--
-- Knowledge ids are deterministic (`claude:2026-10-01:hello`), but the primary
-- keys were global. RLS stopped another user reading or overwriting a row, but
-- once they held an id, the owner's upsert of that id failed with an RLS error,
-- and with it the whole sync push. Each key now leads with user_id, and the
-- chunk and chat-entity foreign keys carry user_id too, so a row can only point
-- at a chat or entity of its own user.
--
-- No row is changed. A primary key can't hold a null user_id, and a composite
-- foreign key can't hold a row that points at another user's chat or entity,
-- so if any such row exists the migration raises and changes nothing: assign
-- or remove those rows by hand, then re-apply.
--
-- The knowledge app pushes with `user_id,<key>` as the conflict target and
-- falls back to the old one while this is unapplied, so it can be applied
-- before or after the deploy.
--
-- Idempotent: safe to re-apply. Skipped if the knowledge tables
-- (packages/db/migrations/003-004) aren't in the project.
-- Apply via: supabase db push  OR  Supabase MCP apply_migration

DO $$
DECLARE
  target text;
  key_columns text;
  current_key text;
  constraint_name text;
  offending bigint;
BEGIN
  IF to_regclass('public.knowledge_chats') IS NULL THEN
    RAISE NOTICE 'knowledge tables not present; skipping per-user knowledge keys';
    RETURN;
  END IF;

  -- ── Refuse rows the new keys can't hold ──────────────────────────────────
  FOREACH target IN ARRAY ARRAY[
    'knowledge_chats', 'knowledge_chunks', 'knowledge_entities', 'knowledge_chat_entities',
    'knowledge_graph_edges', 'knowledge_clusters', 'knowledge_index_state'
  ] LOOP
    EXECUTE format('SELECT count(*) FROM public.%I WHERE user_id IS NULL', target) INTO offending;
    IF offending > 0 THEN
      RAISE EXCEPTION '% has % row(s) with no user_id; assign or remove them, then re-apply', target, offending;
    END IF;
  END LOOP;

  SELECT count(*) INTO offending FROM public.knowledge_chunks k
  WHERE k.chat_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.knowledge_chats c WHERE c.id = k.chat_id AND c.user_id = k.user_id
    );
  IF offending > 0 THEN
    RAISE EXCEPTION 'knowledge_chunks has % row(s) pointing at another user''s chat; assign or remove them, then re-apply', offending;
  END IF;

  SELECT count(*) INTO offending FROM public.knowledge_chat_entities l
  WHERE (l.chat_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.knowledge_chats c WHERE c.id = l.chat_id AND c.user_id = l.user_id
        ))
     OR (l.entity_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.knowledge_entities e WHERE e.id = l.entity_id AND e.user_id = l.user_id
        ));
  IF offending > 0 THEN
    RAISE EXCEPTION 'knowledge_chat_entities has % row(s) pointing at another user''s chat or entity; assign or remove them, then re-apply', offending;
  END IF;

  -- ── Drop the foreign keys that lean on the global keys ───────────────────
  FOR target, constraint_name IN
    SELECT con.conrelid::regclass::text, con.conname FROM pg_constraint con
    WHERE con.contype = 'f'
      AND con.confrelid IN ('public.knowledge_chats'::regclass, 'public.knowledge_entities'::regclass)
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', target, constraint_name);
  END LOOP;

  -- ── Per-user primary keys ────────────────────────────────────────────────
  FOR target, key_columns IN
    SELECT * FROM (VALUES
      ('knowledge_chats', 'id'),
      ('knowledge_chunks', 'id'),
      ('knowledge_entities', 'id'),
      ('knowledge_chat_entities', 'chat_id, entity_id'),
      ('knowledge_graph_edges', 'from_id, to_id, edge_type'),
      ('knowledge_clusters', 'id'),
      ('knowledge_index_state', 'file_path')
    ) AS keys (target, key_columns)
  LOOP
    SELECT con.conname, pg_get_constraintdef(con.oid) INTO constraint_name, current_key
    FROM pg_constraint con
    WHERE con.conrelid = format('public.%I', target)::regclass AND con.contype = 'p';

    CONTINUE WHEN current_key = format('PRIMARY KEY (user_id, %s)', key_columns);

    IF constraint_name IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', target, constraint_name);
    END IF;
    EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I PRIMARY KEY (user_id, %s)', target, target || '_pkey', key_columns);
  END LOOP;

  -- ── Foreign keys within one user's rows ──────────────────────────────────
  ALTER TABLE public.knowledge_chunks
    ADD CONSTRAINT knowledge_chunks_chat_fkey FOREIGN KEY (user_id, chat_id)
    REFERENCES public.knowledge_chats (user_id, id) ON DELETE CASCADE;
  ALTER TABLE public.knowledge_chat_entities
    ADD CONSTRAINT knowledge_chat_entities_chat_fkey FOREIGN KEY (user_id, chat_id)
    REFERENCES public.knowledge_chats (user_id, id) ON DELETE CASCADE;
  ALTER TABLE public.knowledge_chat_entities
    ADD CONSTRAINT knowledge_chat_entities_entity_fkey FOREIGN KEY (user_id, entity_id)
    REFERENCES public.knowledge_entities (user_id, id) ON DELETE CASCADE;
END
$$;

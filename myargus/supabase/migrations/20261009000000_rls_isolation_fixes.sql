-- RLS isolation fixes found by the RLS test matrix.
--
-- 1. Cross-user references. A row's own user_id was checked, but not the row
--    it points at, so a signed-in user could:
--    - tag their article with another user's label (reader.article_labels),
--    - highlight another user's article (reader.highlights),
--    - attach a chunk to another user's chat (knowledge_chunks),
--    - link another user's chat or entity (knowledge_chat_entities).
--    The other user's delete then cascades into the first user's rows, and the
--    foreign key confirms whether a guessed id exists.
-- 2. Policies with no TO clause apply to PUBLIC, anon included. auth.uid() is
--    null for anon so nothing leaked, but every policy now names
--    authenticated, as the plans schema already does.
-- 3. match_knowledge_chats is SECURITY DEFINER with a mutable search_path.
--
-- Idempotent: safe to re-apply. The knowledge part is skipped if the
-- knowledge tables (packages/db/migrations/003-004) aren't in the project.
-- Apply via: supabase db push  OR  Supabase MCP apply_migration

-- ── reader ────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "own" ON reader.articles;
CREATE POLICY "own" ON reader.articles FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "own" ON reader.labels;
CREATE POLICY "own" ON reader.labels FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "own" ON reader.feeds;
CREATE POLICY "own" ON reader.feeds FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "own" ON reader.highlights;
CREATE POLICY "own" ON reader.highlights FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND EXISTS (
      SELECT 1 FROM reader.articles a
      WHERE a.id = highlights.article_id
        AND a.user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "own" ON reader.article_labels;
CREATE POLICY "own" ON reader.article_labels FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM reader.articles a
      WHERE a.id = article_labels.article_id
        AND a.user_id = (SELECT auth.uid())
    )
    AND EXISTS (
      SELECT 1 FROM reader.labels l
      WHERE l.id = article_labels.label_id
        AND l.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM reader.articles a
      WHERE a.id = article_labels.article_id
        AND a.user_id = (SELECT auth.uid())
    )
    AND EXISTS (
      SELECT 1 FROM reader.labels l
      WHERE l.id = article_labels.label_id
        AND l.user_id = (SELECT auth.uid())
    )
  );

-- ── knowledge ─────────────────────────────────────────────────────────────
DO $$
DECLARE
  target text;
BEGIN
  IF to_regclass('public.knowledge_chats') IS NULL THEN
    RAISE NOTICE 'knowledge tables not present; skipping knowledge RLS fixes';
    RETURN;
  END IF;

  FOREACH target IN ARRAY ARRAY[
    'knowledge_chats', 'knowledge_entities', 'knowledge_graph_edges',
    'knowledge_clusters', 'knowledge_index_state'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS "owner_all" ON public.%I', target);
    EXECUTE format(
      'CREATE POLICY "owner_all" ON public.%I FOR ALL TO authenticated
         USING ((SELECT auth.uid()) = user_id)
         WITH CHECK ((SELECT auth.uid()) = user_id)',
      target
    );
  END LOOP;

  DROP POLICY IF EXISTS "owner_all" ON public.knowledge_chunks;
  CREATE POLICY "owner_all" ON public.knowledge_chunks FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK (
      (SELECT auth.uid()) = user_id
      AND (
        chat_id IS NULL
        OR EXISTS (
          SELECT 1 FROM public.knowledge_chats c
          WHERE c.id = knowledge_chunks.chat_id
            AND c.user_id = (SELECT auth.uid())
        )
      )
    );

  DROP POLICY IF EXISTS "owner_all" ON public.knowledge_chat_entities;
  CREATE POLICY "owner_all" ON public.knowledge_chat_entities FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id)
    WITH CHECK (
      (SELECT auth.uid()) = user_id
      AND EXISTS (
        SELECT 1 FROM public.knowledge_chats c
        WHERE c.id = knowledge_chat_entities.chat_id
          AND c.user_id = (SELECT auth.uid())
      )
      AND EXISTS (
        SELECT 1 FROM public.knowledge_entities e
        WHERE e.id = knowledge_chat_entities.entity_id
          AND e.user_id = (SELECT auth.uid())
      )
    );

  -- pg_temp last, so a temporary table can't shadow knowledge_chats.
  ALTER FUNCTION public.match_knowledge_chats SET search_path = public, extensions, pg_temp;
END
$$;

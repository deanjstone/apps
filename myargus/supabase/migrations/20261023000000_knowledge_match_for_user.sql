-- knowledge semantic search for a named user: the live-notes refresh.
--
-- agent-engine's live-notes refresh searches the owner's chats by meaning.
-- It holds the service role, which carries no auth.uid(), so
-- match_knowledge_chats (which filters on auth.uid()) finds nothing for it.
-- This variant takes the owner as an argument and also returns summary and
-- tags, which the refresh prompt quotes.
--
-- Taking the user as an argument means a caller could read anyone's chats, so
-- only service_role may execute it: EXECUTE is revoked from PUBLIC, anon and
-- authenticated. It is SECURITY INVOKER; service_role bypasses RLS itself.
--
-- Idempotent: safe to re-apply. Requires packages/db/migrations/003-004
-- (knowledge_chats with its user_id column and pgvector).
-- Apply via: supabase db push  OR  Supabase MCP apply_migration

CREATE OR REPLACE FUNCTION public.match_knowledge_chats_for_user(
  p_user_id       UUID,
  query_embedding VECTOR(768),
  match_threshold FLOAT DEFAULT 0.5,
  match_count     INT   DEFAULT 25
)
RETURNS TABLE(id TEXT, title TEXT, date DATE, source TEXT, summary TEXT, tags TEXT[], similarity FLOAT)
LANGUAGE sql STABLE SECURITY INVOKER
-- pg_temp last, so a temporary table can't shadow knowledge_chats.
SET search_path = public, extensions, pg_temp
AS $$
  SELECT
    c.id, c.title, c.date, c.source, c.summary, c.tags,
    1 - (c.embedding <=> query_embedding) AS similarity
  FROM public.knowledge_chats c
  WHERE c.user_id = p_user_id
    AND c.embedding IS NOT NULL
    AND 1 - (c.embedding <=> query_embedding) > match_threshold
  ORDER BY c.embedding <=> query_embedding
  LIMIT match_count;
$$;

REVOKE EXECUTE ON FUNCTION public.match_knowledge_chats_for_user(UUID, VECTOR, FLOAT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.match_knowledge_chats_for_user(UUID, VECTOR, FLOAT, INT) TO service_role;

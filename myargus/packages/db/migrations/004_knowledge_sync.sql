-- Phase 7: add user_id to knowledge tables and wire RLS policies.
-- Apply after 003_knowledge.sql.

-- ── user_id columns ────────────────────────────────────────────────────────
ALTER TABLE knowledge_chats         ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id);
ALTER TABLE knowledge_chunks        ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id);
ALTER TABLE knowledge_entities      ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id);
ALTER TABLE knowledge_chat_entities ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id);
ALTER TABLE knowledge_graph_edges   ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id);
ALTER TABLE knowledge_clusters      ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id);
ALTER TABLE knowledge_index_state   ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES auth.users(id);

-- ── RLS policies ───────────────────────────────────────────────────────────
CREATE POLICY "owner_all" ON knowledge_chats
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "owner_all" ON knowledge_chunks
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "owner_all" ON knowledge_entities
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "owner_all" ON knowledge_chat_entities
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "owner_all" ON knowledge_graph_edges
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "owner_all" ON knowledge_clusters
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE POLICY "owner_all" ON knowledge_index_state
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ── Updated RPC: filter by auth.uid() ─────────────────────────────────────
CREATE OR REPLACE FUNCTION match_knowledge_chats(
  query_embedding VECTOR(768),
  match_threshold FLOAT DEFAULT 0.78,
  match_count     INT   DEFAULT 10
)
RETURNS TABLE(id TEXT, title TEXT, date DATE, source TEXT, similarity FLOAT)
LANGUAGE SQL STABLE SECURITY DEFINER AS $$
  SELECT
    id, title, date, source,
    1 - (embedding <=> query_embedding) AS similarity
  FROM knowledge_chats
  WHERE user_id = auth.uid()
    AND 1 - (embedding <=> query_embedding) > match_threshold
  ORDER BY embedding <=> query_embedding
  LIMIT match_count;
$$;

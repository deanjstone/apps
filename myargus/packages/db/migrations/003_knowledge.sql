-- Knowledge app schema for knowledge.example.invalid
-- Run against the shared Supabase project.

CREATE EXTENSION IF NOT EXISTS vector;

-- One row per AI conversation export file
CREATE TABLE IF NOT EXISTS knowledge_chats (
  id           TEXT PRIMARY KEY,
  title        TEXT NOT NULL,
  date         DATE,
  source       TEXT,                     -- 'claude' | 'chatgpt' | 'gemini'
  summary      TEXT,
  tags         TEXT[],
  embedding    VECTOR(768),
  inserted_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at   TIMESTAMPTZ DEFAULT NOW()
);

-- Sub-message chunks for fine-grained search
CREATE TABLE IF NOT EXISTS knowledge_chunks (
  id           TEXT PRIMARY KEY,
  chat_id      TEXT REFERENCES knowledge_chats(id) ON DELETE CASCADE,
  chunk_index  INT,
  text         TEXT,
  embedding    VECTOR(768)
);

-- Named entities extracted via NER
CREATE TABLE IF NOT EXISTS knowledge_entities (
  id      TEXT PRIMARY KEY,
  label   TEXT NOT NULL,
  type    TEXT,                           -- PER | ORG | LOC | MISC | TECH | PROJECT
  aliases TEXT[]
);

-- Junction: which chats mention which entities
CREATE TABLE IF NOT EXISTS knowledge_chat_entities (
  chat_id   TEXT REFERENCES knowledge_chats(id)    ON DELETE CASCADE,
  entity_id TEXT REFERENCES knowledge_entities(id) ON DELETE CASCADE,
  PRIMARY KEY (chat_id, entity_id)
);

-- Similarity and other graph edges between chats
CREATE TABLE IF NOT EXISTS knowledge_graph_edges (
  from_id   TEXT NOT NULL,
  to_id     TEXT NOT NULL,
  edge_type TEXT NOT NULL,               -- similar | mentions | belongs_to | continues | theme
  weight    FLOAT,
  PRIMARY KEY (from_id, to_id, edge_type)
);

-- Louvain community clusters
CREATE TABLE IF NOT EXISTS knowledge_clusters (
  id         TEXT PRIMARY KEY,
  label      TEXT,
  chat_ids   TEXT[],
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Per-file ingest state for dedup
CREATE TABLE IF NOT EXISTS knowledge_index_state (
  file_path  TEXT PRIMARY KEY,
  file_hash  TEXT,
  indexed_at TIMESTAMPTZ DEFAULT NOW()
);

-- HNSW indexes for fast ANN search (cosine)
CREATE INDEX IF NOT EXISTS knowledge_chats_embedding_idx
  ON knowledge_chats USING hnsw (embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS knowledge_chunks_embedding_idx
  ON knowledge_chunks USING hnsw (embedding vector_cosine_ops);

-- Semantic chat search RPC
CREATE OR REPLACE FUNCTION match_knowledge_chats(
  query_embedding VECTOR(768),
  match_threshold FLOAT DEFAULT 0.78,
  match_count     INT   DEFAULT 10
)
RETURNS TABLE(id TEXT, title TEXT, date DATE, source TEXT, similarity FLOAT)
LANGUAGE SQL STABLE AS $$
  SELECT
    id, title, date, source,
    1 - (embedding <=> query_embedding) AS similarity
  FROM knowledge_chats
  WHERE 1 - (embedding <=> query_embedding) > match_threshold
  ORDER BY embedding <=> query_embedding
  LIMIT match_count;
$$;

-- RLS enabled; user-scoped policies deferred to Phase 7 (Sync) when user_id columns are added
ALTER TABLE knowledge_chats          ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_chunks         ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_entities       ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_chat_entities  ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_graph_edges    ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_clusters       ENABLE ROW LEVEL SECURITY;
ALTER TABLE knowledge_index_state    ENABLE ROW LEVEL SECURITY;

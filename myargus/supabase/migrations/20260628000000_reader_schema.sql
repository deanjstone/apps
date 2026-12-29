-- Reader schema migration
-- Apply via: supabase db push  OR  Supabase MCP apply_migration

CREATE SCHEMA IF NOT EXISTS reader;

CREATE TABLE reader.articles (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  url               TEXT        NOT NULL,
  title             TEXT,
  author            TEXT,
  description       TEXT,
  content_html      TEXT,
  content_text      TEXT,
  fts               tsvector    GENERATED ALWAYS AS (
    to_tsvector('english', coalesce(title, '') || ' ' || coalesce(content_text, ''))
  ) STORED,
  word_count        INT,
  reading_time_mins INT,
  reading_progress  INT         NOT NULL DEFAULT 0,
  saved_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at           TIMESTAMPTZ,
  is_archived       BOOLEAN     NOT NULL DEFAULT false,
  is_favorite       BOOLEAN     NOT NULL DEFAULT false,
  site_name         TEXT,
  cover_image_url   TEXT,
  published_at      TIMESTAMPTZ,
  UNIQUE(user_id, url)
);

CREATE INDEX articles_fts_idx      ON reader.articles USING gin(fts);
CREATE INDEX articles_user_saved   ON reader.articles (user_id, saved_at DESC);
CREATE INDEX articles_user_filter  ON reader.articles (user_id, is_archived, is_favorite, read_at);

CREATE TABLE reader.labels (
  id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id  UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  color    TEXT NOT NULL DEFAULT '#6366f1',
  UNIQUE(user_id, name)
);

CREATE TABLE reader.article_labels (
  article_id UUID NOT NULL REFERENCES reader.articles(id) ON DELETE CASCADE,
  label_id   UUID NOT NULL REFERENCES reader.labels(id)   ON DELETE CASCADE,
  PRIMARY KEY (article_id, label_id)
);

-- Phase 2 stubs
CREATE TABLE reader.feeds (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  feed_url       TEXT        NOT NULL,
  title          TEXT,
  last_polled_at TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id, feed_url)
);

CREATE TABLE reader.highlights (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id     UUID        NOT NULL REFERENCES reader.articles(id) ON DELETE CASCADE,
  user_id        UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  text           TEXT        NOT NULL,
  position_start INT,
  position_end   INT,
  color          TEXT        NOT NULL DEFAULT '#fef08a',
  note           TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- RLS
ALTER TABLE reader.articles       ENABLE ROW LEVEL SECURITY;
ALTER TABLE reader.labels         ENABLE ROW LEVEL SECURITY;
ALTER TABLE reader.article_labels ENABLE ROW LEVEL SECURITY;
ALTER TABLE reader.feeds          ENABLE ROW LEVEL SECURITY;
ALTER TABLE reader.highlights     ENABLE ROW LEVEL SECURITY;

CREATE POLICY "own" ON reader.articles       FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "own" ON reader.labels         FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "own" ON reader.feeds          FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "own" ON reader.highlights     FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "own" ON reader.article_labels
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM reader.articles a
      WHERE a.id = article_labels.article_id
        AND a.user_id = auth.uid()
    )
  );

-- Per-user tokens for server-side saves from the iOS share sheet.
--
-- the Shortcut authenticates with a long-lived token
-- minted in reader Settings, shown once, stored hashed and revocable. The token can
-- only save a URL (workers/reader-api `POST /reader/save`); reading, updating and
-- deleting stay on the signed-in Supabase session.
--
-- The browser mints the token (32 random bytes, `rdr_` prefix) and inserts only its
-- SHA-256 hex digest, so the plaintext exists on the device and in the Shortcut, and
-- nowhere else. A revoked token keeps its row, for the Settings list and its
-- `last_used_at`.
--
-- Apply via: supabase db push  OR  Supabase MCP apply_migration.

CREATE TABLE reader.api_tokens (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name         TEXT        NOT NULL,
  token_hash   TEXT        NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at   TIMESTAMPTZ,
  CONSTRAINT api_tokens_name_not_blank CHECK (length(btrim(name)) > 0)
);

-- One row per digest: the Worker looks a token up by its hash, never by name.
CREATE UNIQUE INDEX api_tokens_hash ON reader.api_tokens (token_hash);
CREATE INDEX api_tokens_user_created ON reader.api_tokens (user_id, created_at DESC);

ALTER TABLE reader.api_tokens ENABLE ROW LEVEL SECURITY;

-- The schema's other tables rely on the project's default privileges; state this
-- table's explicitly so Settings works on a fresh project branch. The owner reads,
-- mints and revokes; the Worker's service role does the digest lookup and touch.
GRANT USAGE ON SCHEMA reader TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON reader.api_tokens TO authenticated;
GRANT ALL ON reader.api_tokens TO service_role;

-- The owner manages their own tokens from Settings. `api/` workers hold the
-- service role, which bypasses RLS; nothing else needs access.
CREATE POLICY "own" ON reader.api_tokens FOR ALL TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

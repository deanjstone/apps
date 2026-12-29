-- Stockade storage bucket and schema grants
-- Captures infra applied directly to project project-ref during the
-- 2026-07-02 deployment session. Idempotent: both objects already exist
-- in the live project, so re-applying is a no-op there.
-- Apply via: supabase db push  OR  Supabase MCP apply_migration

-- Photo uploads (apps/stockade/src/lib/shared.ts): private, 10 MB, images only
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('attachments', 'attachments', false, 10485760, ARRAY['image/*'])
ON CONFLICT (id) DO NOTHING;

-- PostgREST access to the stockade schema. The schema must also be listed in
-- the API's exposed schemas (db_schema), which is not SQL — see
-- docs/supabase-config.md.
CREATE SCHEMA IF NOT EXISTS stockade;

GRANT USAGE ON SCHEMA stockade TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA stockade TO anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA stockade TO anon, authenticated, service_role;

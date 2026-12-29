-- Retire the GitHub app for the privaterepo ops hub.
-- github.github_items was a 15-minute snapshot cache written by the self-hosted
-- collector, which is disabled and removed; nothing else reads the schema.
-- Idempotent. After applying, drop `github` from the API's exposed schemas
-- (db_schema), see docs/supabase-config.md.

DROP SCHEMA IF EXISTS github CASCADE;

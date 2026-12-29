-- Read-only pre-check for 20261015000000_stockade_user_id_default.sql.
-- One row per stockade table with its user_id column default. Before the
-- migration every column_default is NULL; after it, every one is auth.uid().
-- Run as postgres (Supabase SQL editor or the Management API with read_only).
SELECT table_name::text, column_default::text
FROM information_schema.columns
WHERE table_schema = 'stockade' AND column_name = 'user_id'
ORDER BY table_name;

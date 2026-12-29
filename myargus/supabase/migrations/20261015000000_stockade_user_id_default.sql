-- Default every stockade user_id to the caller.
--
-- Each table's user_id is NOT NULL with no default, and "owner only"
-- (20261012000000, 20261014000000) checks (SELECT auth.uid()) = user_id. An
-- insert that leaves user_id out therefore sends NULL and fails RLS (42501),
-- which every page in apps/stockade did until  made the client send it.
-- With auth.uid() as the default, an insert that omits it is owned by the
-- caller, and WITH CHECK still rejects one that names another user. A request
-- with no JWT gets NULL, which NOT NULL rejects, as before.
--
-- Idempotent: SET DEFAULT replaces any existing default, so re-applying it
-- changes nothing. Read-only pre-check:
-- supabase/prechecks/20261015000000_stockade_user_id_default.sql lists each
-- column's default, NULL before this runs and auth.uid() after.

ALTER TABLE stockade.attachments   ALTER COLUMN user_id SET DEFAULT auth.uid();
ALTER TABLE stockade.categories    ALTER COLUMN user_id SET DEFAULT auth.uid();
ALTER TABLE stockade.items         ALTER COLUMN user_id SET DEFAULT auth.uid();
ALTER TABLE stockade.locations     ALTER COLUMN user_id SET DEFAULT auth.uid();
ALTER TABLE stockade.products      ALTER COLUMN user_id SET DEFAULT auth.uid();
ALTER TABLE stockade.shopping_list ALTER COLUMN user_id SET DEFAULT auth.uid();

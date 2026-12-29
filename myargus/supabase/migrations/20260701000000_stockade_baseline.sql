-- Stockade schema baseline
-- The stockade tables, their RLS, and the storage.objects policies for the
-- attachments bucket were copied from the retired project project-ref
-- (ADR-004) outside migrations. This recreates them exactly as they exist in
-- project project-ref, read from its catalogs on 2026-10-12.
-- packages/db/test/stockade-baseline.test.ts checks it against that capture
-- (packages/db/test/fixtures/stockade-live-catalog.json).
--
-- Idempotent: every object already exists in the live project, so applying it
-- there is a no-op. Policies are only created when missing, so applying this
-- out of order after a later migration has replaced them does not undo it.
-- Grants are in 20260703000000_stockade_storage_and_grants.sql, the realtime
-- publication in 20261007000000_stockade_realtime_publication.sql.
-- Apply via: supabase db push  OR  Supabase MCP apply_migration

CREATE SCHEMA IF NOT EXISTS stockade;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA stockade
  GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA stockade
  GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;

-- ── types ─────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'category_type' AND typnamespace = 'stockade'::regnamespace
  ) THEN
    CREATE TYPE stockade.category_type AS ENUM ('item', 'product', 'both');
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'entity_type' AND typnamespace = 'stockade'::regnamespace
  ) THEN
    CREATE TYPE stockade.entity_type AS ENUM ('item', 'product');
  END IF;
END
$$;

-- ── tables ────────────────────────────────────────────────────────────────
-- Constraints are added below by name, so an existing table gets any it lacks.
CREATE TABLE IF NOT EXISTS stockade.locations (
  id         UUID        NOT NULL DEFAULT gen_random_uuid(),
  user_id    UUID        NOT NULL,
  name       TEXT        NOT NULL,
  parent_id  UUID,
  icon       TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS stockade.categories (
  id         UUID                   NOT NULL DEFAULT gen_random_uuid(),
  user_id    UUID                   NOT NULL,
  name       TEXT                   NOT NULL,
  type       stockade.category_type NOT NULL DEFAULT 'both',
  created_at TIMESTAMPTZ            NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS stockade.items (
  id             UUID          NOT NULL DEFAULT gen_random_uuid(),
  user_id        UUID          NOT NULL,
  name           TEXT          NOT NULL,
  category_id    UUID,
  location_id    UUID,
  serial_number  TEXT,
  purchase_date  DATE,
  purchase_price NUMERIC(10,2),
  warranty_date  DATE,
  notes          TEXT,
  created_at     TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS stockade.products (
  id           UUID          NOT NULL DEFAULT gen_random_uuid(),
  user_id      UUID          NOT NULL,
  name         TEXT          NOT NULL,
  category_id  UUID,
  location_id  UUID,
  barcode      TEXT,
  quantity     NUMERIC(10,2) NOT NULL DEFAULT 0,
  unit         TEXT,
  min_quantity NUMERIC(10,2),
  expiry_date  DATE,
  notes        TEXT,
  created_at   TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ   NOT NULL DEFAULT now()
);

-- Polymorphic: entity_id is an item or product id, so it has no foreign key.
CREATE TABLE IF NOT EXISTS stockade.attachments (
  id           UUID                 NOT NULL DEFAULT gen_random_uuid(),
  user_id      UUID                 NOT NULL,
  entity_type  stockade.entity_type NOT NULL,
  entity_id    UUID                 NOT NULL,
  storage_path TEXT                 NOT NULL,
  is_primary   BOOLEAN              NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ          NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS stockade.shopping_list (
  id              UUID          NOT NULL DEFAULT gen_random_uuid(),
  user_id         UUID          NOT NULL,
  product_id      UUID          NOT NULL,
  quantity_needed NUMERIC(10,2) NOT NULL DEFAULT 1,
  completed_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ   NOT NULL DEFAULT now()
);

-- ── constraints ───────────────────────────────────────────────────────────
-- Primary keys first: the foreign keys need them.
DO $$
DECLARE
  spec text[];
BEGIN
  FOREACH spec SLICE 1 IN ARRAY ARRAY[
    ['locations',     'locations_pkey',               'PRIMARY KEY (id)'],
    ['categories',    'categories_pkey',              'PRIMARY KEY (id)'],
    ['items',         'items_pkey',                   'PRIMARY KEY (id)'],
    ['products',      'products_pkey',                'PRIMARY KEY (id)'],
    ['attachments',   'attachments_pkey',             'PRIMARY KEY (id)'],
    ['shopping_list', 'shopping_list_pkey',           'PRIMARY KEY (id)'],
    ['locations',     'locations_user_id_fkey',       'FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE'],
    ['locations',     'locations_parent_id_fkey',     'FOREIGN KEY (parent_id) REFERENCES stockade.locations(id) ON DELETE SET NULL'],
    ['categories',    'categories_user_id_fkey',      'FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE'],
    ['items',         'items_user_id_fkey',           'FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE'],
    ['items',         'items_category_id_fkey',       'FOREIGN KEY (category_id) REFERENCES stockade.categories(id) ON DELETE SET NULL'],
    ['items',         'items_location_id_fkey',       'FOREIGN KEY (location_id) REFERENCES stockade.locations(id) ON DELETE SET NULL'],
    ['products',      'products_user_id_fkey',        'FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE'],
    ['products',      'products_category_id_fkey',    'FOREIGN KEY (category_id) REFERENCES stockade.categories(id) ON DELETE SET NULL'],
    ['products',      'products_location_id_fkey',    'FOREIGN KEY (location_id) REFERENCES stockade.locations(id) ON DELETE SET NULL'],
    ['attachments',   'attachments_user_id_fkey',     'FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE'],
    ['shopping_list', 'shopping_list_user_id_fkey',   'FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE'],
    ['shopping_list', 'shopping_list_product_id_fkey', 'FOREIGN KEY (product_id) REFERENCES stockade.products(id) ON DELETE CASCADE']
  ] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = spec[2] AND conrelid = format('stockade.%I', spec[1])::regclass
    ) THEN
      EXECUTE format('ALTER TABLE stockade.%I ADD CONSTRAINT %I %s', spec[1], spec[2], spec[3]);
    END IF;
  END LOOP;
END
$$;

-- ── updated_at ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION stockade.set_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE TRIGGER items_updated_at
  BEFORE UPDATE ON stockade.items
  FOR EACH ROW EXECUTE FUNCTION stockade.set_updated_at();

CREATE OR REPLACE TRIGGER products_updated_at
  BEFORE UPDATE ON stockade.products
  FOR EACH ROW EXECUTE FUNCTION stockade.set_updated_at();

-- ── RLS ───────────────────────────────────────────────────────────────────
-- As live: one policy per table, no TO clause (PUBLIC) and no WITH CHECK, so
-- USING doubles as the check. 20261012000000_stockade_rls_authenticated.sql
-- narrows them to authenticated.
DO $$
DECLARE
  target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['locations', 'categories', 'items', 'products', 'attachments', 'shopping_list'] LOOP
    EXECUTE format('ALTER TABLE stockade.%I ENABLE ROW LEVEL SECURITY', target);
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'stockade' AND tablename = target AND policyname = 'owner only'
    ) THEN
      EXECUTE format('CREATE POLICY "owner only" ON stockade.%I USING (user_id = auth.uid())', target);
    END IF;
  END LOOP;
END
$$;

-- ── storage ───────────────────────────────────────────────────────────────
-- Photos live at <user id>/<items|products>/<entity id>/<file>
-- (uploadPhoto, apps/stockade/src/lib/shared.ts). There is no UPDATE policy.
-- The bucket's MIME list is the live one; 20260703000000 inserts the bucket
-- with image/* but does nothing when it already exists.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('attachments', 'attachments', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'owner upload') THEN
    CREATE POLICY "owner upload" ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (bucket_id = 'attachments' AND (auth.uid())::text = (storage.foldername(name))[1]);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'owner read') THEN
    CREATE POLICY "owner read" ON storage.objects FOR SELECT TO authenticated
      USING (bucket_id = 'attachments' AND (auth.uid())::text = (storage.foldername(name))[1]);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname = 'owner delete') THEN
    CREATE POLICY "owner delete" ON storage.objects FOR DELETE TO authenticated
      USING (bucket_id = 'attachments' AND (auth.uid())::text = (storage.foldername(name))[1]);
  END IF;
END
$$;

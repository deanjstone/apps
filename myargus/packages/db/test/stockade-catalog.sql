-- Normalised description of the stockade schema and the attachments bucket,
-- one row per object, read only from catalogs. Run against the live project
-- (scripts/stockade-live-catalog.sh) and against the migrations replayed in
-- PGlite (stockade-baseline.test.ts); the two must match.
-- ACLs are sorted: their order depends on grant order, not on what is granted.
WITH t AS (
  SELECT c.oid, c.relname FROM pg_class c
  WHERE c.relnamespace = 'stockade'::regnamespace AND c.relkind = 'r'
)
SELECT kind, name, def FROM (
  SELECT 'schema' AS kind, n.nspname::text AS name,
         concat_ws(' | ', 'owner=' || n.nspowner::regrole::text,
                   (SELECT string_agg(a::text, ',' ORDER BY a::text) FROM unnest(n.nspacl) a)) AS def
  FROM pg_namespace n WHERE n.nspname = 'stockade'

  UNION ALL
  SELECT 'default_acl', d.defaclrole::regrole::text || ':' || d.defaclobjtype::text,
         (SELECT string_agg(a::text, ',' ORDER BY a::text) FROM unnest(d.defaclacl) a)
  FROM pg_default_acl d WHERE d.defaclnamespace = 'stockade'::regnamespace

  UNION ALL
  SELECT 'enum', ty.typname::text,
         (SELECT string_agg(e.enumlabel::text, ',' ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid = ty.oid)
  FROM pg_type ty WHERE ty.typnamespace = 'stockade'::regnamespace AND ty.typtype = 'e'

  UNION ALL
  SELECT 'table', t.relname::text,
         concat_ws(' | ', 'owner=' || c.relowner::regrole::text, 'rls=' || c.relrowsecurity,
                   'force=' || c.relforcerowsecurity,
                   (SELECT string_agg(a::text, ',' ORDER BY a::text) FROM unnest(c.relacl) a))
  FROM t JOIN pg_class c ON c.oid = t.oid

  UNION ALL
  SELECT 'column', t.relname || '.' || lpad(a.attnum::text, 2, '0') || '.' || a.attname,
         concat_ws(' ', format_type(a.atttypid, a.atttypmod),
                   CASE WHEN a.attnotnull THEN 'NOT NULL' END,
                   'DEFAULT ' || pg_get_expr(ad.adbin, ad.adrelid),
                   CASE WHEN a.attidentity <> '' THEN 'IDENTITY ' || a.attidentity::text END,
                   CASE WHEN a.attgenerated <> '' THEN 'GENERATED ' || a.attgenerated::text END)
  FROM t JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
  LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum

  UNION ALL
  SELECT 'constraint', t.relname || '.' || co.conname, pg_get_constraintdef(co.oid)
  FROM t JOIN pg_constraint co ON co.conrelid = t.oid
  -- NOT NULL is a pg_constraint row from Postgres 18 on; the column rows above already carry it.
  WHERE co.contype <> 'n'

  UNION ALL
  SELECT 'index', t.relname || '.' || i.relname, pg_get_indexdef(i.oid)
  FROM t JOIN pg_index x ON x.indrelid = t.oid JOIN pg_class i ON i.oid = x.indexrelid

  UNION ALL
  SELECT 'trigger', t.relname || '.' || tg.tgname, pg_get_triggerdef(tg.oid)
  FROM t JOIN pg_trigger tg ON tg.tgrelid = t.oid AND NOT tg.tgisinternal

  UNION ALL
  SELECT 'function', p.proname::text,
         concat_ws(' | ', 'owner=' || p.proowner::regrole::text,
                   (SELECT string_agg(a::text, ',' ORDER BY a::text) FROM unnest(p.proacl) a),
                   pg_get_functiondef(p.oid))
  FROM pg_proc p WHERE p.pronamespace = 'stockade'::regnamespace

  UNION ALL
  SELECT 'sequence', s.relname::text, 'exists'
  FROM pg_class s WHERE s.relnamespace = 'stockade'::regnamespace AND s.relkind = 'S'

  UNION ALL
  SELECT 'view', v.relname::text, v.relkind::text
  FROM pg_class v WHERE v.relnamespace = 'stockade'::regnamespace AND v.relkind IN ('v', 'm', 'f', 'p')

  UNION ALL
  SELECT 'policy', pol.schemaname || '.' || pol.tablename || '.' || pol.policyname,
         concat_ws(' | ', pol.permissive, pol.roles::text, pol.cmd,
                   'USING ' || pol.qual, 'CHECK ' || pol.with_check)
  FROM pg_policies pol
  WHERE pol.schemaname = 'stockade' OR (pol.schemaname = 'storage' AND pol.tablename = 'objects')

  UNION ALL
  SELECT 'publication', pt.pubname || '.' || pt.tablename, pt.attnames::text
  FROM pg_publication_tables pt WHERE pt.schemaname = 'stockade'

  UNION ALL
  SELECT 'bucket', b.id, concat_ws(' | ', 'public=' || b.public, 'limit=' || b.file_size_limit, b.allowed_mime_types::text)
  FROM storage.buckets b WHERE b.id = 'attachments'
) catalog
ORDER BY kind, name

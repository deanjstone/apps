# Supabase project config outside migrations

Settings on project `project-ref` that SQL migrations cannot express. Re-apply
these by hand if the project is ever recreated or branched.

## PostgREST exposed schemas (`db_schema`)

The Data API only serves schemas listed in `db_schema`. A client created with
`db: { schema: 'stockade' }` (`apps/stockade/src/lib/supabase.ts`) gets `PGRST106` until
`stockade` is in that list — the grants in
`supabase/migrations/20260703000000_stockade_storage_and_grants.sql` are necessary but not
sufficient.

`stockade` was added on 2026-07-02 via the Management API. `plans` must be added when that
migration is applied. `github` was dropped by
`supabase/migrations/20261018000000_drop_github_schema.sql`, so remove it from
the list once that migration is applied. `shell` (`supabase/migrations/20261218000000_shell_quick_links.sql`,
, Home quick links) must be added when that migration is applied. `reader`, `budget` and
`edms` are live and must stay in the list: the Management API `PATCH` replaces the whole value,
so a fixed list drops any schema it leaves out. Schemas that must be present: `public`,
`graphql_public`, `stockade`, `reader`, `budget`, `edms`, `plans`, `shell`.

**Dashboard:** Project Settings → API → Data API settings → Exposed schemas.

**Management API:** read the current list, append the required schemas that are missing, and
`PATCH` the merged value. Never paste a fixed list.

```bash
CURRENT_SCHEMAS=$(curl -s -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  https://api.supabase.com/v1/projects/project-ref/postgrest | jq -r .db_schema)

MERGED_SCHEMAS=$(printf '%s' "$CURRENT_SCHEMAS" | jq -Rr '
  split(",") | map(gsub("^ +| +$"; "")) + ["public","graphql_public","stockade","reader","budget","edms","plans","shell"]
  | map(select(length > 0)) | unique | join(",")')

printf '%s\n' "$MERGED_SCHEMAS"

curl -s -X PATCH -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d "$(jq -n --arg schemas "$MERGED_SCHEMAS" '{db_schema: $schemas}')" \
  https://api.supabase.com/v1/projects/project-ref/postgrest
```

Check the list reads back with every required schema before you rely on it. The `printf` line
shows the merged value before the `PATCH` runs; compare it with the `CURRENT_SCHEMAS` value
first.

## Auth

Passkey and `webauthn_rp_origins` settings are covered in the root `AGENTS.md` (Auth flow).

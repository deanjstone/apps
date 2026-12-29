#!/usr/bin/env bash
# Captures the live stockade catalog into
# packages/db/test/fixtures/stockade-live-catalog.json, which
# stockade-baseline.test.ts compares the replayed migrations against.
# Read-only: one catalog SELECT through the Management API, sent with
# read_only: true. Needs SUPABASE_ACCESS_TOKEN (a Management API PAT).
set -euo pipefail

: "${SUPABASE_ACCESS_TOKEN:?set SUPABASE_ACCESS_TOKEN to a Supabase Management API PAT}"
PROJECT_REF="${PROJECT_REF:?set PROJECT_REF from the environment}"
PACKAGE_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUTPUT="$PACKAGE_DIR/test/fixtures/stockade-live-catalog.json"

response="$(mktemp)"
trap 'rm -f "$response"' EXIT

jq -Rs '{query: ., read_only: true}' < "$PACKAGE_DIR/test/stockade-catalog.sql" \
  | curl -sS --fail-with-body -X POST \
      -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
      -H "Content-Type: application/json" \
      --data @- \
      "https://api.supabase.com/v1/projects/$PROJECT_REF/database/query" > "$response" \
  || { echo "query failed: $(head -c 500 "$response")" >&2; exit 1; }

jq -e 'type == "array" and length > 0' "$response" > /dev/null \
  || { echo "unexpected response: $(head -c 500 "$response")" >&2; exit 1; }
jq '[.[] | {kind, name, def}]' "$response" > "$OUTPUT"
echo "wrote $(jq length "$OUTPUT") objects to $OUTPUT"

#!/usr/bin/env bash
# Stop a deploy that would ship a placeholder instead of a live value.
#
#   scripts/placeholder-check.sh            the deploy config
#   scripts/placeholder-check.sh <path>...  those files or directories, such as a built dist
#
# Names the files only. A bare example.com is allowed: the apps show it as input hint text.
set -euo pipefail

if (($# == 0)); then
  cd "$(dirname "${BASH_SOURCE[0]}")/.."
  set -- deploy.sh links.json apps/shell/public/_redirects \
    apps/{reader,shell,stockade}/src/lib/links.ts \
    workers/{jobs,reader}-api/src/lib/links.ts workers/{jobs,reader}-api/wrangler.toml
fi
for path in "$@"; do
  [[ -e "$path" ]] || { echo "placeholder-check: $path does not exist" >&2; exit 1; }
done

placeholders='[A-Za-z0-9-]\\?\.example\\?\.com|your-project-ref|invented-tailnet|REPLACE_WITH_SUPABASE'
status=0
found="$(grep -rIlE -e "$placeholders" -- "$@")" || status=$?
case "$status" in
  0)
    echo "placeholder-check: FAIL, placeholder values in:" >&2
    echo "$found" >&2
    exit 1
    ;;
  1) echo "placeholder-check: pass" ;;
  *) echo "placeholder-check: could not read the paths" >&2; exit 1 ;;
esac

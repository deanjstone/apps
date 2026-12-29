#!/usr/bin/env bash
# May a push to main skip the work in the Build job because it only touched docs?
# Build runs it as its first step after checkout.
#
# Usage: scripts/ci-docs-only.sh      (from a checkout of the pushed SHA)
# Env:   EVENT_NAME, REF            the workflow's event and ref
#        BEFORE, SHA                the push's before commit and pushed commit
#        GITHUB_REPOSITORY, GH_TOKEN (needs `actions: read`), GITHUB_OUTPUT
#
# Writes `docs_only=true` only when all of these hold, else `docs_only=false`; it always exits 0,
# so a failure here builds in full instead of failing the push:
#   - the run is a push to main (a deploy push, a PR and a manual run never skip);
#   - every file in BEFORE..SHA is a `*.md` file or under the top-level docs/ (a rename counts
#     both its old and new path), and at least one file changed;
#   - main's own CI run of BEFORE was green (scripts/main-check-reuse.sh).
# The last one keeps main's success run of SHA a sound proof for a promotion
# (scripts/main-check-reuse.sh, Release): a docs-only SHA is the tested tree plus docs, and its
# skipped Build never carries a red or unfinished parent forward.
# No test in this repo reads a markdown file or docs/, so a docs-only push cannot change a result.
set -uo pipefail

emit() {
  echo "ci-docs-only: $1 ($2)"
  [[ -z "${GITHUB_OUTPUT:-}" ]] || echo "docs_only=$1" >> "$GITHUB_OUTPUT"
  exit 0
}

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
event="${EVENT_NAME:-}"
ref="${REF:-}"
before="${BEFORE:-}"
sha="${SHA:-}"

[[ "$event" == push && "$ref" == refs/heads/main ]] || emit false "only a push to main can skip, not $event on $ref"
[[ "$before" =~ ^[0-9a-f]{40}$ && "$before" != "0000000000000000000000000000000000000000" ]] \
  || emit false "no usable before commit ('$before')"
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || emit false "no pushed SHA"

git fetch --no-tags --depth=1 origin "$before" 2> /dev/null \
  || emit false "the checkout cannot fetch the before commit $before"
if ! changed=$(git diff --no-renames --name-only "$before" "$sha"); then
  emit false "the push range could not be diffed"
fi
[[ -n "$changed" ]] || emit false "the push changed no files"

if code=$(grep -vE '(\.md$|^docs/)' <<< "$changed"); then
  echo "Not docs:"
  echo "$code"
  emit false "the push changed code or config"
fi

reuse_out=$(mktemp)
trap 'rm -f "$reuse_out"' EXIT
GITHUB_OUTPUT="$reuse_out" "$here/main-check-reuse.sh" "$before" > /dev/null 2>&1 || true
verdict=$(sed -n 's/^verdict=//p' "$reuse_out" | tail -n 1)
[[ "$verdict" == green ]] || emit false "main's run of $before is '${verdict:-unknown}', not green"

echo "Docs-only push; every changed file:"
echo "$changed"
emit true "only docs changed, and main's run of $before was green"

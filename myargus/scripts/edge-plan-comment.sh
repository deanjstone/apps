#!/usr/bin/env bash
# Posts the edge plan (a Markdown file) as ONE comment on a pull request, and updates that same
# comment on the next run. The comment is found by a marker on its first line.
#
# Usage: scripts/edge-plan-comment.sh <owner/repo> <pull request number> <markdown file>
# Env:   GH_BIN (default gh), authenticated by GH_TOKEN. The workflow's token holds `pull-requests: write`.
set -euo pipefail

GH_BIN="${GH_BIN:-gh}"
MARKER='<!-- edge-plan:comment -->'
# GitHub refuses a comment over 65536 characters; stay under it with room for the note.
LIMIT=60000

usage() { echo "usage: $0 <owner/repo> <pull request number> <markdown file>" >&2; exit 2; }
[ "$#" -eq 3 ] || usage
repo="$1" number="$2" plan_file="$3"
[[ "$number" =~ ^[0-9]+$ ]] || { echo "the pull request number must be a number, not '$number'" >&2; exit 2; }
[ -f "$plan_file" ] || { echo "no such plan file: $plan_file" >&2; exit 2; }

body_file="$(mktemp)"
trap 'rm -f "$body_file"' EXIT

plan="$(cat "$plan_file")"
{
  echo "$MARKER"
  if [ "${#plan}" -gt "$LIMIT" ]; then
    echo "${plan:0:$LIMIT}"
    echo
    echo "> The plan was cut to fit a comment. The whole plan is in the job summary and in the stored artifact of this run."
  else
    echo "$plan"
  fi
} > "$body_file"

existing="$("$GH_BIN" api "repos/$repo/issues/$number/comments" --paginate --jq ".[] | select(.body | startswith(\"$MARKER\")) | .id" | sed -n 1p)"

if [ -n "$existing" ]; then
  "$GH_BIN" api -X PATCH "repos/$repo/issues/comments/$existing" -F "body=@$body_file" > /dev/null
  echo "updated the plan comment $existing on #$number"
else
  "$GH_BIN" api "repos/$repo/issues/$number/comments" -F "body=@$body_file" > /dev/null
  echo "posted the plan comment on #$number"
fi

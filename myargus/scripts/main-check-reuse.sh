#!/usr/bin/env bash
# May a promoted SHA rest on main's CI run of the same SHA?
#
# Usage: scripts/main-check-reuse.sh <sha>
# Env:   GITHUB_REPOSITORY (owner/repo), GH_TOKEN (needs `actions: read`),
#        GITHUB_OUTPUT (optional; gets `verdict=<verdict>`)
#
# Looks up every push-triggered `ci.yml` run on `main` for the exact SHA. A pull_request run, a
# run on another branch (the deploy push's own run) or another SHA never counts.
#   green  every run completed with `success`      -> the caller skips the gate it would repeat
#   red    any run completed with anything else    -> exit 1: the SHA failed on main, so a
#                                                     promotion of it fails too
#   none   no run (main skips a push whose subject ends in a `(#N)` squash marker, or the run
#          aged out), a run still going, or the API
#          could not be read                       -> the caller runs the full gate, as before
#
# A main run whose Test step replayed turbo's cache counts as green: a hit means a run
# on this host already passed the same hashed inputs, and scripts/tests/turbo-cache-keys.bats
# guards that those inputs cover what the tests read.
set -uo pipefail

sha="${1:-}"
if [[ -z "$sha" ]]; then
  echo "usage: main-check-reuse.sh <sha>" >&2
  exit 2
fi

repo="${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is not set}"
url="https://api.github.com/repos/$repo/actions/workflows/ci.yml/runs?head_sha=$sha&event=push&branch=main&per_page=100"

emit() {
  echo "main-check-reuse: $sha -> $1 ($2)"
  [[ -z "${GITHUB_OUTPUT:-}" ]] || echo "verdict=$1" >> "$GITHUB_OUTPUT"
}

if ! response=$(curl -fsS \
  -H "Authorization: Bearer ${GH_TOKEN:-}" \
  -H "Accept: application/vnd.github+json" \
  -H "X-GitHub-Api-Version: 2022-11-28" \
  "$url") || ! jq -e '.workflow_runs | type == "array"' <<< "$response" > /dev/null 2>&1; then
  emit none "the runs could not be read; running the full gate"
  exit 0
fi

total=$(jq '.workflow_runs | length' <<< "$response")
red=$(jq '[.workflow_runs[] | select(.status == "completed" and .conclusion != "success")] | length' <<< "$response")
pending=$(jq '[.workflow_runs[] | select(.status != "completed")] | length' <<< "$response")

if (( red > 0 )); then
  emit red "$red of $total main run(s) did not succeed"
  exit 1
fi
if (( total == 0 )); then
  emit none "main has no run for this SHA; running the full gate"
  exit 0
fi
if (( pending > 0 )); then
  emit none "$pending main run(s) not finished; running the full gate"
  exit 0
fi
emit green "$total main run(s), all success; skipping the gate"

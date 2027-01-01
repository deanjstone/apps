#!/usr/bin/env bash
# Decides whether the push a PR merge (rebase or squash) makes to main may skip its CI
# (issue 681, issue 1978). Prints `skip=true|false` to $GITHUB_OUTPUT.
#
# The PR's own run tested the PR head. The merged tip commit holds those files only if main
# did not move after the PR branched. So skip only when BOTH hold:
#   1. the merge commit's tree equals the tree of the head of the PR that merged as it;
#   2. every check run on that head finished (at least one success, none red or running).
# Anything else, an API error included, runs CI in full: this script never fails the job.
#
# Needs: gh and jq on PATH, GH_TOKEN, GITHUB_REPOSITORY, GITHUB_SHA.
# Token permissions: contents, pull-requests and checks read.
set -uo pipefail

output="${GITHUB_OUTPUT:-/dev/stdout}"

decide() {
  printf 'skip=%s\n' "$1" >> "$output"
  echo "pr-merge-push: skip=$1 ($2)"
  exit 0
}

[[ -n "${GITHUB_REPOSITORY:-}" && -n "${GITHUB_SHA:-}" ]] || decide false "GITHUB_REPOSITORY or GITHUB_SHA unset"
repo="$GITHUB_REPOSITORY"
sha="$GITHUB_SHA"

pulls=$(gh api "repos/$repo/commits/$sha/pulls") || decide false "could not list the PRs of $sha"
pr_info=$(jq -r --arg sha "$sha" \
  '[.[] | select(.merged_at != null and .merge_commit_sha == $sha)][0] | if . == null then empty else "\(.head.sha // "")\t\(.merged_at // "")" end' <<< "$pulls") \
  || decide false "could not read the PR list of $sha"
IFS=$'\t' read -r head_sha merged_at <<< "$pr_info"
[[ -n "$head_sha" ]] || decide false "no PR merged as $sha"

merge_commit=$(gh api "repos/$repo/commits/$sha") || decide false "could not read the tree of $sha"
merge_tree=$(jq -r '.commit.tree.sha // empty' <<< "$merge_commit") \
  || decide false "could not read the tree of $sha"
head_commit=$(gh api "repos/$repo/commits/$head_sha") || decide false "could not read the tree of PR head $head_sha"
head_tree=$(jq -r '.commit.tree.sha // empty' <<< "$head_commit") \
  || decide false "could not read the tree of PR head $head_sha"
[[ -n "$merge_tree" && -n "$head_tree" ]] || decide false "a tree sha was empty"
if [[ "$merge_tree" != "$head_tree" ]]; then
  decide false "merge tree $merge_tree differs from the tested PR head tree $head_tree ($head_sha)"
fi

retries="${PR_MERGE_PUSH_RETRIES:-3}"
sleep_secs="${PR_MERGE_PUSH_SLEEP:-10}"
attempt=0
while :; do
  runs=$(gh api "repos/$repo/commits/$head_sha/check-runs?per_page=100") \
    || decide false "could not list the check runs of $head_sha"
  verdict=$(jq -r --arg merged_at "${merged_at:-}" '
    if .total_count != (.check_runs | length) then "more checks than one page"
    elif (.check_runs | length) == 0 then "no checks"
    else
      (
        .check_runs
        | to_entries
        | map(
            .value + {
              _key: (if .value.name != null then "n:" + .value.name else "i:" + (.key | tostring) end),
              _ord: [(.value.id // 0), (.value.started_at // "")]
            }
          )
        | map(select($merged_at == "" or .started_at == null or .started_at <= $merged_at))
        | group_by(._key)
        | map(max_by(._ord))
      ) as $latest
      | if ($latest | length) == 0 then "no checks"
        elif any($latest[]; .status != "completed") then "a check is not finished"
        elif any($latest[]; (.conclusion | IN("success", "skipped", "neutral") | not)) then "a check did not succeed"
        elif any($latest[]; .conclusion == "success") | not then "no check succeeded"
        else "green" end
    end' <<< "$runs") || decide false "could not read the check runs of $head_sha"
  if [[ "$verdict" == "a check is not finished" && "$attempt" -lt "$retries" ]]; then
    attempt=$((attempt + 1))
    echo "pr-merge-push: PR head $head_sha still has an in-progress check; retry $attempt/$retries in ${sleep_secs}s"
    sleep "$sleep_secs"
    continue
  fi
  break
done
[[ "$verdict" == green ]] || decide false "PR head $head_sha: $verdict"

decide true "merge tree equals the tested PR head tree and PR head $head_sha passed"

#!/usr/bin/env bash
# Reports a CI job against its time budget, as the job's own last step, so it
# costs no extra runner. Nothing here is myargus-specific: another repo copies this script and
# writes its own budget file.
#
# Usage: scripts/ci-budget.sh        (a step with `if: always()`, after everything it measures)
# Env:   CI_BUDGET_JOB       the job's display name, as the API lists it (required)
#        CI_BUDGET_FILE      the budget file (default .github/ci-budget.json)
#        CI_BUDGET_ENFORCE=1 an overrun fails the step; unset, it only annotates
#        GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, GH_TOKEN (needs `actions: read`)
#        GITHUB_STEP_SUMMARY (optional; gets the table)
#        CI_BUDGET_TIMINGS   the `<phase><TAB><seconds>` rows scripts/check.sh wrote
#                            (default $RUNNER_TEMP/check-timings.tsv)
#        CI_BUDGET_JOBS_FILE, CI_BUDGET_RUN_FILE, CI_BUDGET_NOW   tests: API answers and the clock
#
# The budget file:
#   { "run_seconds": 120,
#     "jobs": { "<job name>": { "wait_seconds": 10, "setup_seconds": 30,
#                               "setup_ends_at": "<step name>",
#                               "phases": { "<check.sh phase>": 45 }, "steps": { "<step name>": 45 } } } }
# What is measured:
#   run    from the run's start (the push) to now: waiting and every job so far
#   wait   from the job being queued to its runner starting it
#   setup  from the job's start to the start of the step named by setup_ends_at
#   phases each scripts/check.sh phase, from the timings file it wrote on the runner: the sum of
#          its rows, or skipped when it has none. Use these for the gate steps: the API lags the
#          runner by several seconds, so the steps just before this report have no times in it yet
#         
#   steps  a named step's own time from the API, for steps well before the report; a skipped
#          step is reported as skipped, one the API has no times for as missing
# Over budget is a `::warning` annotation and the step passes: every red on main counts toward
# trunk-health, so this fails nothing until main has stayed inside the budget (set
# CI_BUDGET_ENFORCE=1 then). A job with no budget entry or an API that cannot be read is a
# `::notice`, never a failure.
set -uo pipefail

job="${CI_BUDGET_JOB:?CI_BUDGET_JOB is not set}"
budget_file="${CI_BUDGET_FILE:-.github/ci-budget.json}"
summary="${GITHUB_STEP_SUMMARY:-/dev/null}"
level=warning
[[ -n "${CI_BUDGET_ENFORCE:-}" ]] && level=error

give_up() {
  echo "::notice title=CI budget::$1"
  exit 0
}

api() { # <path under the repo>
  curl -fsS \
    -H "Authorization: Bearer ${GH_TOKEN:-}" \
    -H "Accept: application/vnd.github+json" \
    -H "X-GitHub-Api-Version: 2022-11-28" \
    "https://api.github.com/repos/${GITHUB_REPOSITORY:-}/$1"
}

[[ -r "$budget_file" ]] || give_up "no budget file at $budget_file"
budget=$(jq -c --arg job "$job" '.jobs[$job] // empty' "$budget_file" 2> /dev/null)
[[ -n "$budget" ]] || give_up "no budget for the job '$job' in $budget_file"

if [[ -n "${CI_BUDGET_JOBS_FILE:-}" ]]; then
  jobs=$(cat "$CI_BUDGET_JOBS_FILE" 2> /dev/null) || give_up "the jobs could not be read"
  run=$(cat "${CI_BUDGET_RUN_FILE:-/dev/null}" 2> /dev/null) || give_up "the run could not be read"
else
  attempt="${GITHUB_RUN_ATTEMPT:-1}"
  jobs=$(api "actions/runs/${GITHUB_RUN_ID:-}/attempts/$attempt/jobs?per_page=100") || give_up "the jobs could not be read"
  run=$(api "actions/runs/${GITHUB_RUN_ID:-}/attempts/$attempt") || give_up "the run could not be read"
fi
this=$(jq -c --arg job "$job" '[.jobs[] | select(.name == $job)][0] // empty' <<< "$jobs" 2> /dev/null)
[[ -n "$this" ]] || give_up "the API lists no job named '$job'"

now="${CI_BUDGET_NOW:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}"

# One row per budgeted item: name <TAB> seconds or "skipped" or "missing" <TAB> budget.
rows=$(jq -r --argjson budget "$budget" --argjson run "$run" --slurpfile file "$budget_file" --arg now "$now" '
  def secs(a; b): if a == null or b == null then null else ((b | fromdateiso8601) - (a | fromdateiso8601)) end;
  . as $job
  | [ (if $file[0].run_seconds then ["run", secs($run.run_started_at; $now), $file[0].run_seconds] else empty end),
      (if $budget.wait_seconds then ["wait", secs($job.created_at; $job.started_at), $budget.wait_seconds] else empty end),
      (if $budget.setup_seconds and $budget.setup_ends_at then
         ["setup", secs($job.started_at; ([$job.steps[] | select(.name == $budget.setup_ends_at)][0].started_at)), $budget.setup_seconds]
       else empty end),
      (($budget.steps // {}) | to_entries[] | . as $entry
        | ([$job.steps[] | select(.name == $entry.key)][0]) as $step
        | [$entry.key,
           (if $step == null then "missing"
            elif $step.conclusion == "skipped" then "skipped"
            else secs($step.started_at; ($step.completed_at // $now)) end),
           $entry.value]) ]
  | .[] | [.[0], (.[1] // "missing" | tostring), (.[2] | tostring)] | @tsv' <<< "$this" 2> /dev/null) \
  || give_up "the job's timings could not be read"

# Phase rows come from the runner's own clock, not the API.
timings_file="${CI_BUDGET_TIMINGS:-${RUNNER_TEMP:-/nonexistent}/check-timings.tsv}"
while IFS=$'\t' read -r phase limit; do
  [[ -n "$phase" ]] || continue
  took=skipped
  if [[ -r "$timings_file" ]]; then
    total=$(awk -F'\t' -v phase="$phase" '$1 == phase { sum += $2; seen = 1 } END { if (seen) print sum }' "$timings_file")
    [[ -z "$total" ]] || took="$total"
  fi
  rows+=$'\n'"$phase"$'\t'"$took"$'\t'"$limit"
done < <(jq -r '(.phases // {}) | to_entries[] | [.key, (.value | tostring)] | @tsv' <<< "$budget")

{
  echo "### CI budget: $job"
  echo ""
  echo "| item | took | budget | verdict |"
  echo "|---|---|---|---|"
} >> "$summary"

over=0
while IFS=$'\t' read -r name took limit; do
  [[ -n "$name" ]] || continue
  if [[ "$took" == skipped || "$took" == missing ]]; then
    row="| $name | $took | ${limit}s | - |"
  elif (( took > limit )); then
    over=1
    row="| $name | ${took}s | ${limit}s | over |"
    echo "::$level title=CI budget::$name took ${took}s, budget ${limit}s"
  else
    row="| $name | ${took}s | ${limit}s | ok |"
  fi
  # The log gets the table too: the job summary cannot be read through the API.
  echo "$row"
  echo "$row" >> "$summary"
done <<< "$rows"

if [[ "$over" == 1 && "$level" == error ]]; then
  exit 1
fi
exit 0

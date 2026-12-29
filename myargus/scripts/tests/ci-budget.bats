#!/usr/bin/env bats
# scripts/ci-budget.sh reports a CI job against its time budget. It reads the
# run and its jobs from the GitHub API; here both come from fixture files, and the clock is set.

setup() {
  SCRIPT="$BATS_TEST_DIRNAME/../ci-budget.sh"
  FX="$BATS_TEST_DIRNAME/fixtures/ci-budget"
  BUDGET="$BATS_TEST_TMPDIR/budget.json"
  export GITHUB_STEP_SUMMARY="$BATS_TEST_TMPDIR/summary.md"
  : > "$GITHUB_STEP_SUMMARY"
  export CI_BUDGET_JOBS_FILE="$FX/jobs.json" CI_BUDGET_RUN_FILE="$FX/run.json"
  export CI_BUDGET_NOW="2026-11-17T11:25:05Z" CI_BUDGET_JOB="Build" CI_BUDGET_FILE="$BUDGET"
  unset CI_BUDGET_ENFORCE
  cat > "$BUDGET" <<'JSON'
{"run_seconds": 120, "jobs": {"Build": {"wait_seconds": 10, "setup_seconds": 30,
  "setup_ends_at": "Select workspaces", "steps": {"Test (with coverage)": 45, "Lint": 5, "Test scripts (bats)": 15}}}}
JSON
}

@test "a step over its budget is a warning annotation, and the job still passes" {
  run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  [[ "$output" == *"::warning title=CI budget::Test (with coverage) took 90s, budget 45s"* ]]
}

@test "the run so far is measured from the push, waiting included" {
  run bash "$SCRIPT"
  [[ "$output" == *"::warning title=CI budget::run took 142s, budget 120s"* ]]
}

@test "waiting and setup are measured for the job: queue time, then job start to the named step" {
  run bash "$SCRIPT"
  # waited 7s of 10, setup 11:22:51 -> 11:23:09 is 18s of 30: neither is a warning
  [[ "$output" != *"wait took"* ]]
  [[ "$output" != *"setup took"* ]]
  grep -q '| wait | 7s | 10s | ok |' "$GITHUB_STEP_SUMMARY"
  grep -q '| setup | 18s | 30s | ok |' "$GITHUB_STEP_SUMMARY"
}

@test "the summary lists every budgeted item with its time, budget and verdict" {
  run bash "$SCRIPT"
  grep -q '| run | 142s | 120s | over |' "$GITHUB_STEP_SUMMARY"
  grep -q '| Lint | 3s | 5s | ok |' "$GITHUB_STEP_SUMMARY"
  grep -q '| Test (with coverage) | 90s | 45s | over |' "$GITHUB_STEP_SUMMARY"
}

@test "the log carries the same rows as the summary, for anything that reads runs through the API" {
  run bash "$SCRIPT"
  [[ "$output" == *"| Lint | 3s | 5s | ok |"* ]]
  [[ "$output" == *"| run | 142s | 120s | over |"* ]]
}

@test "a step the API still shows as running is timed up to now, not reported missing" {
  # The API lags the runner: the step just before the report had no completed_at on main
  #, so the tests, the largest item, showed as missing.
  lagging="$BATS_TEST_TMPDIR/jobs.json"
  jq '(.jobs[] | select(.name == "Build") | .steps[] | select(.name == "Test (with coverage)")) |= (.status = "in_progress" | .conclusion = null | .completed_at = null)' "$FX/jobs.json" > "$lagging"
  CI_BUDGET_JOBS_FILE="$lagging" run bash "$SCRIPT"
  [[ "$output" == *"| Test (with coverage) | 92s | 45s | over |"* ]]
  [[ "$output" != *"missing"* ]]
}

@test "a step the API does not list at all is missing, never within budget" {
  cat > "$BUDGET" <<'JSON'
{"jobs": {"Build": {"steps": {"No such step": 5}}}}
JSON
  CI_BUDGET_ENFORCE=1 run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  [[ "$output" == *"| No such step | missing | 5s | - |"* ]]
}

@test "phases come from the timings scripts/check.sh wrote, not the API, which lags the last steps" {
  # On main the API had no times yet for Build and Test, the two steps just
  # before the report, so both read missing.
  cat > "$BUDGET" <<'JSON'
{"jobs": {"Build": {"phases": {"scripts": 20, "lint": 5, "build": 25, "test": 45}}}}
JSON
  printf 'lint\t2\nbuild\t7\ntest\t40\ntest\t50\n' > "$BATS_TEST_TMPDIR/timings.tsv"
  CI_BUDGET_TIMINGS="$BATS_TEST_TMPDIR/timings.tsv" run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  [[ "$output" == *"| lint | 2s | 5s | ok |"* ]]
  [[ "$output" == *"| build | 7s | 25s | ok |"* ]]
  # a phase that ran twice counts in full
  [[ "$output" == *"| test | 90s | 45s | over |"* ]]
  [[ "$output" == *"::warning title=CI budget::test took 90s, budget 45s"* ]]
  # a phase with no row did not run
  [[ "$output" == *"| scripts | skipped | 20s | - |"* ]]
}

@test "a skipped step is reported as skipped, never as within budget" {
  run bash "$SCRIPT"
  grep -q '| Test scripts (bats) | skipped | 15s | - |' "$GITHUB_STEP_SUMMARY"
}

@test "CI_BUDGET_ENFORCE=1 turns an overrun into a failure" {
  CI_BUDGET_ENFORCE=1 run bash "$SCRIPT"
  [ "$status" -eq 1 ]
  [[ "$output" == *"::error title=CI budget::Test (with coverage) took 90s, budget 45s"* ]]
}

@test "everything inside budget: no annotation, exit 0, even when enforcing" {
  cat > "$BUDGET" <<'JSON'
{"run_seconds": 600, "jobs": {"Build": {"wait_seconds": 10, "steps": {"Lint": 5}}}}
JSON
  CI_BUDGET_ENFORCE=1 run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  [[ "$output" != *"::warning"* && "$output" != *"::error"* ]]
}

@test "a job with no budget entry, or an unreadable API, is a notice and never a failure" {
  CI_BUDGET_JOB="Nope" CI_BUDGET_ENFORCE=1 run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  [[ "$output" == *"::notice title=CI budget::"* ]]
  CI_BUDGET_JOBS_FILE="$BATS_TEST_TMPDIR/missing.json" CI_BUDGET_ENFORCE=1 run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  [[ "$output" == *"::notice title=CI budget::"* ]]
}


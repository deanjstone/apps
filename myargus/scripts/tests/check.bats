#!/usr/bin/env bats
# scripts/check.sh is the local check an agent runs before every push to main, and the
# commands CI's Build job runs. `pnpm` and `bats` are stubs that
# log their arguments, and the script runs from a throwaway git repo that has an
# origin/main ref, so nothing real builds here.

setup() {
  REPO="$BATS_TEST_TMPDIR/repo"
  LOG="$BATS_TEST_TMPDIR/calls.log"
  mkdir -p "$REPO/scripts" "$BATS_TEST_TMPDIR/bin"
  cp "$BATS_TEST_DIRNAME/../check.sh" "$REPO/scripts/check.sh"
  : > "$LOG"
  cat > "$BATS_TEST_TMPDIR/bin/pnpm" <<'STUB'
#!/usr/bin/env bash
if [[ "$*" == "exec turbo ls --affected --output=json" ]]; then
  printf '%s\n' '> turbo 2.x' "${FAKE_AFFECTED_JSON:-{\"packages\":{\"items\":[]}}}"
  exit 0
fi
echo "pnpm $*" >> "$CALLS_LOG"
[[ "${FAIL_ON:-}" == "$*" ]] && exit 1
exit 0
STUB
  cat > "$BATS_TEST_TMPDIR/bin/bats" <<'STUB'
#!/usr/bin/env bash
echo "bats $* VERIFY_CI_FULL=${VERIFY_CI_FULL:-unset}" >> "$CALLS_LOG"
STUB
  chmod +x "$BATS_TEST_TMPDIR/bin/pnpm" "$BATS_TEST_TMPDIR/bin/bats"
  export CALLS_LOG="$LOG"
  export PATH="$BATS_TEST_TMPDIR/bin:$PATH"
  unset CHECK_SCOPE CHECK_CONCURRENCY CHECK_TEST_CONCURRENCY CHECK_FILTERS CHECK_FORCE CHECK_TEST_ARGS CHECK_BASE CHECK_TIMINGS_FILE RUNNER_TEMP FAIL_ON FAKE_AFFECTED_JSON
  # These cases test the phases, not the host lock (scripts/tests/heavy-lock.bats does): the copied script has no heavy-lock.sh beside it.
  export HEAVY_LOCK_HELD=1

  git -C "$REPO" init -q -b main
  git -C "$REPO" config user.email t@example.com
  git -C "$REPO" config user.name t
  mkdir -p "$REPO/apps/shell" "$REPO/workers/jobs-api"
  echo a > "$REPO/apps/shell/a.ts"
  echo b > "$REPO/workers/jobs-api/b.ts"
  git -C "$REPO" add -A
  git -C "$REPO" commit -q -m "chore: base"
  git -C "$REPO" update-ref refs/remotes/origin/main HEAD
}

run_check() {
  run bash "$REPO/scripts/check.sh" "$@"
}

commit_file() {
  mkdir -p "$REPO/$(dirname "$1")"
  echo "$RANDOM" > "$REPO/$1"
  git -C "$REPO" add -A
  git -C "$REPO" commit -q -m "chore: touch $1"
}

@test "scope all runs every phase in order, and the last line names the commit" {
  CHECK_SCOPE=all run_check
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "${lines[0]}" = "bats scripts/tests VERIFY_CI_FULL=0" ]
  [ "${lines[1]}" = "pnpm exec turbo run lint --concurrency=1 --force" ]
  [ "${lines[2]}" = "pnpm exec turbo run typecheck --filter=@myargus/db --filter=@myargus/edge --filter=@myargus/edge-proxy --filter=@myargus/reader-api --filter=@myargus/jobs-api --filter=@myargus/ops-ui --concurrency=1" ]
  [ "${lines[3]}" = "pnpm exec turbo run build --concurrency=1" ]
  [ "${lines[4]}" = "pnpm exec turbo run test --concurrency=1 -- --maxWorkers=1" ]
  [ "${#lines[@]}" -eq 5 ]
}

@test "the last line of a passing run is check: pass <short sha>" {
  CHECK_SCOPE=all run_check lint
  [ "$status" -eq 0 ]
  [ "${lines[-1]}" = "check: pass $(git -C "$REPO" rev-parse --short HEAD)" ]
}

@test "one named phase runs alone" {
  CHECK_SCOPE=all run_check build
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "$output" = "pnpm exec turbo run build --concurrency=1" ]
}

@test "CHECK_FORCE adds --force to typecheck and test, as CI does" {
  CHECK_SCOPE=all CHECK_FORCE=1 run_check typecheck test
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "${lines[0]}" = "pnpm exec turbo run typecheck --filter=@myargus/db --filter=@myargus/edge --filter=@myargus/edge-proxy --filter=@myargus/reader-api --filter=@myargus/jobs-api --filter=@myargus/ops-ui --concurrency=1 --force" ]
  [ "${lines[1]}" = "pnpm exec turbo run test --concurrency=1 --force -- --maxWorkers=1" ]
}

@test "CHECK_TEST_ARGS reach vitest after --" {
  CHECK_SCOPE=all CHECK_TEST_ARGS="--coverage --maxWorkers=2" run_check test
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "$output" = "pnpm exec turbo run test --concurrency=1 -- --coverage --maxWorkers=2" ]
}

@test "nothing retries the test run: a failed run fails the check once" {
  FAIL_ON="exec turbo run test --concurrency=1 -- --maxWorkers=1" CHECK_SCOPE=all run_check test
  [ "$status" -eq 1 ]
  run grep -c 'turbo run test' "$LOG"
  [ "$output" = 1 ]
}

@test "scope filters passes CHECK_FILTERS to build and test, and typechecks only the selected no-build workspaces" {
  CHECK_SCOPE=filters CHECK_FILTERS="--filter=@myargus/shell --filter=@myargus/jobs-api" run_check build typecheck test
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "${lines[0]}" = "pnpm exec turbo run build --filter=@myargus/shell --filter=@myargus/jobs-api --concurrency=1" ]
  [ "${lines[1]}" = "pnpm exec turbo run typecheck --filter=@myargus/jobs-api --concurrency=1" ]
  [ "${lines[2]}" = "pnpm exec turbo run test --filter=@myargus/shell --filter=@myargus/jobs-api --concurrency=1 -- --maxWorkers=1" ]
}

@test "scope filters with no no-build workspace selected typechecks nothing" {
  CHECK_SCOPE=filters CHECK_FILTERS="--filter=@myargus/shell" run_check typecheck
  [ "$status" -eq 0 ]
  [[ "$output" == *"Nothing to typecheck"* ]]
  run cat "$LOG"
  [ -z "$output" ]
}

@test "a failing phase stops the run, names the phase and exits non-zero" {
  CHECK_SCOPE=all FAIL_ON="exec turbo run build --concurrency=1" run_check lint build test
  [ "$status" -eq 1 ]
  [[ "$output" == *"check: FAIL at build"* ]]
  run cat "$LOG"
  [[ "$output" != *"run test"* ]]
}

@test "an unknown phase is a usage error" {
  run_check bogus
  [ "$status" -eq 2 ]
}

@test "the default scope is affected: only the workspaces turbo lists are built and tested" {
  commit_file apps/shell/changed.ts
  FAKE_AFFECTED_JSON='{"packages":{"items":[{"name":"@myargus/shell"},{"name":"@myargus/reader"}]}}' run_check build test
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "${lines[0]}" = "pnpm exec turbo run build --filter=@myargus/shell --filter=@myargus/reader --concurrency=1" ]
  [ "${lines[1]}" = "pnpm exec turbo run test --filter=@myargus/shell --filter=@myargus/reader --concurrency=1 -- --maxWorkers=1" ]
}

@test "affected scope diffs against origin/main, so unpushed commits are what is checked" {
  commit_file apps/shell/one.ts
  commit_file apps/shell/two.ts
  FAKE_AFFECTED_JSON='{"packages":{"items":[{"name":"@myargus/shell"}]}}' run_check build
  [ "$status" -eq 0 ]
  [[ "$output" == *"affected against origin/main: @myargus/shell"* ]]
}

@test "affected scope with nothing in a workspace changed builds and tests nothing, but still lints" {
  run_check
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "$output" = "pnpm exec turbo run lint --concurrency=1 --force" ]
}

@test "affected scope with a file outside the workspaces changed checks every workspace" {
  commit_file tsconfig.base.json
  run_check build typecheck test
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "${lines[0]}" = "pnpm exec turbo run build --concurrency=1" ]
  [ "${lines[1]}" = "pnpm exec turbo run typecheck --filter=@myargus/db --filter=@myargus/edge --filter=@myargus/edge-proxy --filter=@myargus/reader-api --filter=@myargus/jobs-api --filter=@myargus/ops-ui --concurrency=1" ]
  [ "${lines[2]}" = "pnpm exec turbo run test --concurrency=1 -- --maxWorkers=1" ]
}

@test "a change under edge/ selects the edge engine's workspace, not every workspace" {
  commit_file edge/apps.yaml
  run_check build test
  [ "$status" -eq 0 ]
  [[ "$output" == *"affected against origin/main: @myargus/edge"* ]]
  run cat "$LOG"
  [ "${lines[0]}" = "pnpm exec turbo run build --filter=@myargus/edge --concurrency=1" ]
  [ "${lines[1]}" = "pnpm exec turbo run test --filter=@myargus/edge --concurrency=1 -- --maxWorkers=1" ]
}

@test "a change under edge/ adds the edge workspace to what turbo lists, once" {
  commit_file edge/exposed.yaml
  commit_file apps/shell/changed.ts
  FAKE_AFFECTED_JSON='{"packages":{"items":[{"name":"@myargus/shell"},{"name":"@myargus/edge"}]}}' run_check test
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "${lines[0]}" = "pnpm exec turbo run test --filter=@myargus/edge --filter=@myargus/shell --concurrency=1 -- --maxWorkers=1" ]
}

@test "a change to edge/modules.yaml also selects the shell, which builds its nav from it" {
  commit_file edge/modules.yaml
  run_check test
  [ "$status" -eq 0 ]
  [[ "$output" == *"affected against origin/main: @myargus/edge @myargus/shell"* ]]
  run cat "$LOG"
  [ "${lines[0]}" = "pnpm exec turbo run test --filter=@myargus/edge --filter=@myargus/shell --concurrency=1 -- --maxWorkers=1" ]
}

@test "a change to another file under edge/ does not select the shell" {
  commit_file edge/apps.yaml
  run_check test
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "${lines[0]}" = "pnpm exec turbo run test --filter=@myargus/edge --concurrency=1 -- --maxWorkers=1" ]
}

@test "a change to an app's wrangler config adds the edge workspace, which holds the shared route check" {
  commit_file workers/jobs-api/wrangler.toml
  FAKE_AFFECTED_JSON='{"packages":{"items":[{"name":"@myargus/jobs-api"}]}}' run_check test
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "${lines[0]}" = "pnpm exec turbo run test --filter=@myargus/edge --filter=@myargus/jobs-api --concurrency=1 -- --maxWorkers=1" ]
}

@test "a source change that is not a wrangler config does not add the edge workspace" {
  commit_file workers/jobs-api/index.ts
  FAKE_AFFECTED_JSON='{"packages":{"items":[{"name":"@myargus/jobs-api"}]}}' run_check test
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "${lines[0]}" = "pnpm exec turbo run test --filter=@myargus/jobs-api --concurrency=1 -- --maxWorkers=1" ]
}

@test "a change under edge/ plus a file outside the workspaces still checks every workspace" {
  commit_file edge/modules.yaml
  commit_file tsconfig.base.json
  run_check build
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "$output" = "pnpm exec turbo run build --concurrency=1" ]
}

@test "affected scope runs the bats phase only when scripts/ or a workflow changed" {
  run_check
  run cat "$LOG"
  [[ "$output" != *bats* ]]
  : > "$LOG"
  commit_file scripts/other.sh
  run_check
  run cat "$LOG"
  [[ "$output" == *"bats scripts/tests"* ]]
}

@test "affected scope with no origin/main falls back to every workspace" {
  git -C "$REPO" update-ref -d refs/remotes/origin/main
  run_check build
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "$output" = "pnpm exec turbo run build --concurrency=1" ]
}

@test "CHECK_CONCURRENCY raises the turbo task count for build and typecheck" {
  CHECK_SCOPE=all CHECK_CONCURRENCY=10 run_check build typecheck
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "${lines[0]}" = "pnpm exec turbo run build --concurrency=10" ]
  [[ "${lines[1]}" == *"--concurrency=10" ]]
}

@test "by default one turbo task and one vitest worker at a time, for the small Local host" {
  CHECK_SCOPE=all run_check typecheck build test
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [[ "$output" != *"--concurrency=10"* ]]
  [[ "${lines[0]}" == *"--concurrency=1" ]]
  [ "${lines[1]}" = "pnpm exec turbo run build --concurrency=1" ]
  [ "${lines[2]}" = "pnpm exec turbo run test --concurrency=1 -- --maxWorkers=1" ]
}

@test "an empty CHECK_TEST_ARGS passes nothing to vitest" {
  CHECK_SCOPE=all CHECK_TEST_ARGS="" run_check test
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "$output" = "pnpm exec turbo run test --concurrency=1" ]
}

@test "CHECK_TEST_CONCURRENCY runs that many workspaces' tests at once" {
  CHECK_SCOPE=all CHECK_TEST_CONCURRENCY=4 CHECK_TEST_ARGS="--maxWorkers=2" run_check test
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "$output" = "pnpm exec turbo run test --concurrency=4 -- --maxWorkers=2" ]
}

@test "CHECK_TEST_CONCURRENCY=auto is one workspace per core of the machine" {
  printf '#!/usr/bin/env bash\necho 8\n' > "$BATS_TEST_TMPDIR/bin/nproc"
  chmod +x "$BATS_TEST_TMPDIR/bin/nproc"
  CHECK_SCOPE=all CHECK_TEST_CONCURRENCY=auto run_check test
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "$output" = "pnpm exec turbo run test --concurrency=8 -- --maxWorkers=1" ]
}

@test "a CHECK_TEST_CONCURRENCY that is not a count or auto is a usage error" {
  CHECK_SCOPE=all CHECK_TEST_CONCURRENCY=lots run_check test
  [ "$status" -eq 2 ]
  [[ "$output" == *"CHECK_TEST_CONCURRENCY"* ]]
  [ ! -s "$LOG" ]
}

@test "CHECK_TIMINGS_FILE gets one row per phase that ran, with its seconds, for the CI budget report" {
  timings="$BATS_TEST_TMPDIR/timings.tsv"
  CHECK_SCOPE=all CHECK_TIMINGS_FILE="$timings" run_check lint test
  [ "$status" -eq 0 ]
  run cat "$timings"
  [ "${#lines[@]}" -eq 2 ]
  [[ "${lines[0]}" =~ ^lint$'\t'[0-9]+$ ]]
  [[ "${lines[1]}" =~ ^test$'\t'[0-9]+$ ]]
}

@test "a failing phase is timed too, and with no CHECK_TIMINGS_FILE or RUNNER_TEMP nothing is written" {
  timings="$BATS_TEST_TMPDIR/timings.tsv"
  FAIL_ON="exec turbo run lint --concurrency=1 --force" CHECK_SCOPE=all CHECK_TIMINGS_FILE="$timings" run_check lint
  [ "$status" -eq 1 ]
  [[ "$(cat "$timings")" =~ ^lint$'\t'[0-9]+$ ]]
  rm -f "$timings"
  ( unset RUNNER_TEMP; CHECK_SCOPE=all bash "$REPO/scripts/check.sh" lint )
  [ ! -e "$timings" ]
}

@test "on a runner the timings go to RUNNER_TEMP/check-timings.tsv, appended across steps" {
  RUNNER_TEMP="$BATS_TEST_TMPDIR" CHECK_SCOPE=all run_check lint
  RUNNER_TEMP="$BATS_TEST_TMPDIR" CHECK_SCOPE=all run_check build
  run cut -f1 "$BATS_TEST_TMPDIR/check-timings.tsv"
  [ "$output" = $'lint\nbuild' ]
}

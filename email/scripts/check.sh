#!/usr/bin/env bash
# The local check: what CI runs on every push to main, run before a push
# Lint the whole tree with oxlint (the
# only lint tool in every repo), typecheck the three apps, build them,
# run their unit tests one app at a time (email-worker and email-mcp each start workerd),
# then this repo's own wiring tests. Prints `check: pass <short sha>` on success; any
# failure exits non-zero and names the step. Run it with NODE_OPTIONS=--max-old-space-size=1536
# on a small host.
set -euo pipefail

# The root comes from this script's own path, never the caller's cwd: another repo's
# pre-push gate runs it from its own checkout.
builtin cd "$(dirname "${BASH_SOURCE[0]}")/.."

# One full check at a time per host: two overlapping gates made
# the OOM killer kill agent scopes. The re-exec waits for the host lock (HEAVY_LOCK_TIMEOUT,
# default 3600 s, then exit 75) and runs this script with HEAVY_LOCK_HELD=1 so it does not
# wait again. scripts/heavy-lock.sh is vendored from private-repo.
if [ "${HEAVY_LOCK_HELD:-}" != 1 ]; then
  exec bash "$PWD/scripts/heavy-lock.sh" bash "$PWD/scripts/check.sh" "$@"
fi

# CI sets these from scripts/ci-scope.sh: CHECK_APPS is the space-separated app
# directories whose typecheck, build and tests to run (empty: none), CHECK_REPO=false leaves
# out this repo's own tests. Unset, the whole gate runs: the pre-push check and a full CI run.
scoped=false
apps=()
run_repo=true
if [ "${CHECK_APPS+set}" = set ]; then
  scoped=true
  for app in ${CHECK_APPS}; do
    [[ "$app" =~ ^[a-z][a-z0-9-]*$ && -f "apps/$app/package.json" ]] || {
      echo "check: '$app' is not an app under apps/" >&2
      exit 2
    }
    apps+=("$app")
  done
  [ "${CHECK_REPO:-true}" = false ] && run_repo=false
fi

# The scope is this run's alone: a step that starts another check.sh, or the repo tests that
# spawn it, must see the unscoped gate.
unset CHECK_APPS CHECK_REPO

# Lint is repo-wide and takes seconds, so every scope runs it, the repo-tests-only one included.
total=5
if [ "$scoped" = true ]; then
  total=$((${#apps[@]} * 3 + 1))
  [ "$run_repo" = true ] && total=$((total + 1))
fi

step=0
run_step() {
  local label="$1"
  shift
  step=$((step + 1))
  echo "check: step ${step}/${total} ${label}" >&2
  "$@" || {
    echo "check: FAIL at step ${step}/${total} (${label})" >&2
    exit 1
  }
}

run_step "pnpm lint" pnpm lint

if [ "$scoped" = true ]; then
  for app in "${apps[@]}"; do
    for script_name in typecheck build test; do
      run_step "${app} ${script_name}" pnpm --filter "./apps/${app}" --if-present run "$script_name"
    done
  done
  [ "$run_repo" = true ] && run_step "pnpm test:repo" pnpm test:repo
else
  run_step "pnpm typecheck" pnpm typecheck
  run_step "pnpm build" pnpm build
  run_step "pnpm test" pnpm test
  run_step "pnpm test:repo" pnpm test:repo
fi

echo "check: pass $(git rev-parse --short HEAD)"

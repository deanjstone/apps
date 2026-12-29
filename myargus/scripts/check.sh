#!/usr/bin/env bash
# The check an agent runs before every push to main, and the commands CI's Build job
# runs. One list of steps, so a green local check and a green CI
# run mean the same thing. `pnpm check` runs it.
#
# Usage: scripts/check.sh [phase...]
#   phases, in order: scripts lint typecheck build test
#   no phase: all of them. `scripts` (the bats tests of the CI and deploy scripts) is in the
#   default list only when it applies: scope all, CHECK_SCRIPTS=true, or a change under
#   scripts/ or .github/workflows/.
#
# Scope (CHECK_SCOPE):
#   affected (default)  the workspaces turbo lists as changed against origin/main, with their
#                       dependents, plus @myargus/edge when a file under edge/ (its registry) or a wrangler config changed.
#                       A file outside apps/, packages/, workers/ and edge/ (tsconfig.base.json,
#                       a workflow) selects every workspace, because turbo cannot see it. No
#                       origin/main to compare with selects every workspace too. Turbo's cache
#                       answers an unchanged workspace at once, so a re-run is quick.
#   all                 every workspace.
#   filters             exactly CHECK_FILTERS ("--filter=a --filter=b"; empty = every workspace).
#                       CI's PR runs use it with the filters its Select step worked out.
#
# Other knobs, set by CI and by a person who wants to match it:
#   CHECK_FORCE=1             --force on typecheck and test (lint always forces: its turbo inputs
#                             do not cover workers/, so a cache hit could report a pass nothing checked)
#   CHECK_CONCURRENCY         turbo tasks at a time for typecheck and build (default 1: the Local host
#                             has about 5 GB, and parallel vite, tsc and esbuild runs starve it; CI's
#                             Build job sets 2, so at most two tsc run on the shared self-hosted runner).
#   TSC_BUILDINFO_DIR         where scripts/tsc-build.sh keeps each app's .tsbuildinfo between runs;
#                             CI sets it on self-hosted runners. Unset, tsc keeps it in the app.
#   CHECK_TEST_CONCURRENCY    workspaces whose tests run at once (default 1). A count, or `auto` for
#                             one per core. CI's Build job sets `auto` on a Blacksmith runner: on
#                             8 vCPU the nine workspaces took 23s in parallel against 53s one at a
#                             time. On 2 vCPU it changes nothing, and on a shared host it
#                             starves the others, so the default stays 1.
#   CHECK_TEST_ARGS           passed to vitest after `--` (coverage, timeouts, worker count; default
#                             --maxWorkers=1, CI sets 2 for its 4-core runner)
#   CHECK_TIMINGS_FILE        gets `<phase><TAB><seconds>` for each phase that ran, appended, for
#                             scripts/ci-budget.sh. Default on a runner:
#                             $RUNNER_TEMP/check-timings.tsv. Unset and off a runner, nothing is written.
#   CHECK_SCRIPTS=true        include the scripts phase in the default list
#   CHECK_BASE                the ref the affected scope compares with (default origin/main)
#
# The last line of a passing run is `check: pass <short sha>`. A failure names the phase and
# exits non-zero.
set -uo pipefail

builtin cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 2

# One full check at a time per host: two overlapping gates made
# the OOM killer kill agent scopes. The re-exec waits for the host lock (HEAVY_LOCK_TIMEOUT,
# default 3600 s, then exit 75) and runs this script with HEAVY_LOCK_HELD=1 so it does not
# wait again. scripts/heavy-lock.sh is vendored from privaterepo.
if [ "${HEAVY_LOCK_HELD:-}" != 1 ]; then
  exec bash "$PWD/scripts/heavy-lock.sh" bash "$PWD/scripts/check.sh" "$@"
fi

NO_BUILD_WORKSPACES=(@myargus/db @myargus/edge @myargus/edge-proxy @myargus/reader-api @myargus/jobs-api @myargus/ops-ui)
# The registry files in edge/ belong to this workspace: turbo sees only packages in apps/,
# packages/ and workers/, so a change under edge/ selects it here. So does a change to any
# app's wrangler config: the shared route check in this workspace reads them all.
EDGE_WORKSPACE=@myargus/edge
# The shell builds its nav and mount check from edge/modules.yaml, so a change to that one file
# selects the shell too: a module line with no mount fails the shell's tests.
MODULES_WORKSPACE=@myargus/shell
ALL_PHASES=(scripts lint typecheck build test)

scope="${CHECK_SCOPE:-affected}"
filters="${CHECK_FILTERS:-}"
base="${CHECK_BASE:-origin/main}"
concurrency="${CHECK_CONCURRENCY:-1}"
test_concurrency="${CHECK_TEST_CONCURRENCY:-1}"
test_args_text="${CHECK_TEST_ARGS---maxWorkers=1}"
changed=""
nothing_selected=0

case "$scope" in
  all) filters="" ;;
  filters) ;;
  affected) ;;
  *) echo "check: unknown CHECK_SCOPE '$scope' (affected, all or filters)" >&2; exit 2 ;;
esac

if [[ "$test_concurrency" == auto ]]; then
  test_concurrency=$(nproc)
fi
if [[ ! "$test_concurrency" =~ ^[1-9][0-9]*$ ]]; then
  echo "check: CHECK_TEST_CONCURRENCY must be a count or auto, not '${CHECK_TEST_CONCURRENCY:-}'" >&2
  exit 2
fi

# The files this push would change, for the affected scope.
resolve_affected() {
  local merge_base names
  if ! merge_base=$(git merge-base "$base" HEAD 2>/dev/null); then
    echo "check: no $base to compare with, checking every workspace" >&2
    filters=""
    changed="scripts/"
    return
  fi
  changed=$(git diff --name-only "$merge_base")
  if [[ -n "$changed" ]] && grep -qvE '^(apps|packages|workers|edge)/' <<< "$changed"; then
    echo "check: files outside the workspaces changed, checking every workspace" >&2
    filters=""
    return
  fi
  names=$(TURBO_SCM_BASE="$merge_base" pnpm exec turbo ls --affected --output=json \
    | sed -n '/^{/,$p' | jq -r '.packages.items[].name')
  if grep -qE '^edge/|(^|/)wrangler\.(toml|json|jsonc)$' <<< "$changed"; then
    names=$(printf '%s\n%s\n' "$names" "$EDGE_WORKSPACE" | awk 'NF' | sort -u)
  fi
  if grep -qE '^edge/modules\.yaml$' <<< "$changed"; then
    names=$(printf '%s\n%s\n' "$names" "$MODULES_WORKSPACE" | awk 'NF' | sort -u)
  fi
  if [[ -z "$names" ]]; then
    nothing_selected=1
    echo "check: nothing in a workspace changed against $base" >&2
    return
  fi
  filters=$(awk 'NF { printf "%s--filter=%s", (n++ ? " " : ""), $0 }' <<< "$names")
  echo "check: affected against $base: ${filters//--filter=/}" >&2
}

if [[ "$scope" == affected ]]; then
  resolve_affected
elif [[ "$scope" == all ]]; then
  changed="scripts/"
fi

phases=("$@")
if [[ ${#phases[@]} -eq 0 ]]; then
  for phase in "${ALL_PHASES[@]}"; do
    if [[ "$phase" == scripts ]] \
      && [[ "${CHECK_SCRIPTS:-}" != true ]] \
      && ! grep -qE '^(scripts|\.github/workflows)/' <<< "$changed"; then
      continue
    fi
    phases+=("$phase")
  done
fi

force=()
[[ -n "${CHECK_FORCE:-}" ]] && force=(--force)
# shellcheck disable=SC2206
filter_args=($filters)

run_phase() {
  case "$1" in
    scripts)
      # The self-hosted runners have bats from apt; elsewhere, fetch the same version.
      # VERIFY_CI_FULL stays off: its extra case re-runs the whole CI job (install, lint, build,
      # test), doubling it. Set to 0, not unset, so a local VERIFY_CI_FULL=1 run does not recurse.
      if command -v bats > /dev/null; then
        VERIFY_CI_FULL=0 bats scripts/tests
      else
        VERIFY_CI_FULL=0 pnpm dlx bats@1.10.0 scripts/tests
      fi
      ;;
    lint)
      pnpm exec turbo run lint --concurrency=1 --force
      ;;
    typecheck)
      # `build` is `scripts/tsc-build.sh && vite build`, which already typechecks every app, so only the
      # workspaces without a build script are typechecked on their own.
      [[ "$nothing_selected" == 0 ]] || { echo "Nothing to typecheck."; return 0; }
      local targets=() name
      for name in "${NO_BUILD_WORKSPACES[@]}"; do
        if [[ -z "$filters" || " $filters " == *" --filter=$name "* ]]; then
          targets+=("--filter=$name")
        fi
      done
      [[ ${#targets[@]} -gt 0 ]] || { echo "Nothing to typecheck."; return 0; }
      pnpm exec turbo run typecheck "${targets[@]}" --concurrency="$concurrency" "${force[@]}"
      ;;
    build)
      [[ "$nothing_selected" == 0 ]] || { echo "Nothing to build."; return 0; }
      pnpm exec turbo run build "${filter_args[@]}" --concurrency="$concurrency"
      ;;
    test)
      [[ "$nothing_selected" == 0 ]] || { echo "Nothing to test."; return 0; }
      local test_args=()
      # shellcheck disable=SC2206
      [[ -z "$test_args_text" ]] || test_args=(-- ${test_args_text})
      pnpm exec turbo run test "${filter_args[@]}" --concurrency="$test_concurrency" "${force[@]}" "${test_args[@]}"
      ;;
    *)
      echo "check: unknown phase '$1' (scripts, lint, typecheck, build, test)" >&2
      exit 2
      ;;
  esac
}

for phase in "${phases[@]}"; do
  case "$phase" in
    scripts | lint | typecheck | build | test) ;;
    *) echo "check: unknown phase '$phase' (scripts, lint, typecheck, build, test)" >&2; exit 2 ;;
  esac
done

timings_file="${CHECK_TIMINGS_FILE:-${RUNNER_TEMP:+$RUNNER_TEMP/check-timings.tsv}}"

for phase in "${phases[@]}"; do
  echo "check: $phase" >&2
  phase_start=$(date +%s)
  run_phase "$phase"
  phase_exit=$?
  [[ -z "$timings_file" ]] || printf '%s\t%s\n' "$phase" "$(( $(date +%s) - phase_start ))" >> "$timings_file"
  if [[ "$phase_exit" -ne 0 ]]; then
    echo "check: FAIL at $phase" >&2
    exit 1
  fi
done

if [[ -n "$(git status --porcelain)" ]]; then
  echo "check: note: the working tree has uncommitted changes; this result is not for HEAD alone" >&2
fi
echo "check: pass $(git rev-parse --short HEAD)"

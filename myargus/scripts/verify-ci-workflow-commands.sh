#!/usr/bin/env bash
# Regression test for issue 137: runs each `run:` command declared in the
# `build` job's steps of .github/workflows/ci.yml and asserts they exit 0.
#
# Reproduces the pnpm `--if-present` positional-flag bug (turbo rejects the
# flag when the script already exists) if it's ever reintroduced.
#
# Usage: scripts/verify-ci-workflow-commands.sh [workflow-file]
#
# Each step's `run:` is executed whole with `bash -e`, as Actions does, so a
# multi-line `run: |` block keeps its if/for structure. The step's
# `env:` is exported, and every `${{ … }}` expression is dropped, so a step
# runs as it would on a main push with no PR context: an empty
# `steps.scope.outputs.filters` means "every workspace". GITHUB_OUTPUT,
# GITHUB_ENV, GITHUB_STEP_SUMMARY and RUNNER_TEMP point at a scratch directory, and
# so does the turbo host cache (TURBO_HOST_CACHE_ROOT,). Step `if:`
# conditions are not evaluated: every step runs.
set -uo pipefail

workflow="${1:-.github/workflows/ci.yml}"
if [[ "$workflow" != /* ]]; then
  workflow="$PWD/$workflow"
fi
cd "$(dirname "$0")/.." || exit 2
[[ -f "$workflow" ]] || { echo "No such workflow: $workflow" >&2; exit 2; }

JOB="build"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

failures=0

strip_expressions() {
  sed -E 's/\$\{\{[^}]*\}\}//g' <<< "$1"
}

indent_of() {
  local leading="${1%%[![:space:]]*}"
  echo "${#leading}"
}

# Strips matching surrounding quotes from a YAML scalar.
unquote() {
  local value="$1"
  if [[ "$value" =~ ^\"(.*)\"$ || "$value" =~ ^\'(.*)\'$ ]]; then
    value="${BASH_REMATCH[1]}"
  fi
  printf '%s' "$value"
}

run_step() {
  local name="$1" cmd="$2"
  shift 2
  [[ -n "$cmd" ]] || return 0
  : > "$scratch/output"
  : > "$scratch/summary"
  mkdir -p "$scratch/tmp"
  echo "=== ${name}: ${cmd%%$'\n'*}$([[ "$cmd" == *$'\n'* ]] && echo " …") ==="
  : > "$scratch/env"
  if env "$@" GITHUB_OUTPUT="$scratch/output" GITHUB_STEP_SUMMARY="$scratch/summary" \
    GITHUB_ENV="$scratch/env" TURBO_HOST_CACHE_ROOT="$scratch/turbo" \
    RUNNER_TEMP="$scratch/tmp" bash -e -c "$cmd"; then
    echo "--- PASS: ${name}"
  else
    echo "--- FAIL: ${name} (command: ${cmd%%$'\n'*})"
    failures=$((failures + 1))
  fi
}

mapfile -t lines < "$workflow"

in_jobs=0 job_indent=-1 job="" in_steps=0 item_indent=-1
step_name="" step_cmd="" step_env=()
in_step=0

flush_step() {
  if [[ "$in_step" -eq 1 ]]; then
    run_step "${step_name:-(unnamed step)}" "$step_cmd" "${step_env[@]}"
  fi
  in_step=0 step_name="" step_cmd="" step_env=()
}

i=0
while [[ "$i" -lt "${#lines[@]}" ]]; do
  line="${lines[$i]}"
  i=$((i + 1))
  [[ "$line" =~ ^[[:space:]]*(#.*)?$ ]] && continue
  indent=$(indent_of "$line")

  if [[ "$indent" -eq 0 ]]; then
    flush_step
    in_steps=0
    [[ "$line" =~ ^jobs: ]] && in_jobs=1 || in_jobs=0
    continue
  fi
  [[ "$in_jobs" -eq 1 ]] || continue

  if [[ "$job_indent" -lt 0 ]]; then
    job_indent="$indent"
  fi
  if [[ "$indent" -eq "$job_indent" && "$line" =~ ^[[:space:]]*([A-Za-z0-9_-]+):[[:space:]]*$ ]]; then
    flush_step
    job="${BASH_REMATCH[1]}" in_steps=0 item_indent=-1
    continue
  fi
  [[ "$job" == "$JOB" ]] || continue

  if [[ "$line" =~ ^[[:space:]]*steps:[[:space:]]*$ ]]; then
    flush_step
    in_steps=1 item_indent=-1
    continue
  fi
  [[ "$in_steps" -eq 1 ]] || continue

  if [[ "$line" =~ ^([[:space:]]*)-[[:space:]]+(.*)$ ]] &&
    { [[ "$item_indent" -lt 0 ]] || [[ "$indent" -eq "$item_indent" ]]; }; then
    flush_step
    item_indent="$indent" in_step=1
    # Re-parse the rest of the line as a key at the step's key indent.
    line="${BASH_REMATCH[1]}  ${BASH_REMATCH[2]}"
    indent=$((item_indent + 2))
  elif [[ "$indent" -le "$item_indent" ]]; then
    flush_step
    in_steps=0
    continue
  fi
  [[ "$in_step" -eq 1 && "$indent" -eq $((item_indent + 2)) ]] || continue

  if [[ "$line" =~ ^[[:space:]]*name:[[:space:]]*(.+)$ ]]; then
    step_name=$(unquote "${BASH_REMATCH[1]}")
  elif [[ "$line" =~ ^[[:space:]]*run:[[:space:]]*([|>][-+]?)?[[:space:]]*(.*)$ ]]; then
    if [[ -z "${BASH_REMATCH[1]}" ]]; then
      step_cmd=$(strip_expressions "${BASH_REMATCH[2]}")
      continue
    fi
    # Block scalar: every following line indented deeper than the key (or
    # blank) belongs to it, with the first line's indent removed.
    block="" block_indent=-1
    while [[ "$i" -lt "${#lines[@]}" ]]; do
      next="${lines[$i]}"
      if [[ "$next" =~ ^[[:space:]]*$ ]]; then
        block+=$'\n'
        i=$((i + 1))
        continue
      fi
      next_indent=$(indent_of "$next")
      [[ "$next_indent" -gt "$indent" ]] || break
      [[ "$block_indent" -ge 0 ]] || block_indent="$next_indent"
      block+="${next:$block_indent}"$'\n'
      i=$((i + 1))
    done
    step_cmd=$(strip_expressions "$block")
  elif [[ "$line" =~ ^[[:space:]]*env:[[:space:]]*$ ]]; then
    while [[ "$i" -lt "${#lines[@]}" ]]; do
      next="${lines[$i]}"
      if [[ "$next" =~ ^[[:space:]]*(#.*)?$ ]]; then
        i=$((i + 1))
        continue
      fi
      [[ $(indent_of "$next") -gt "$indent" ]] || break
      i=$((i + 1))
      if [[ "$next" =~ ^[[:space:]]*([A-Za-z_][A-Za-z0-9_]*):[[:space:]]*(.*)$ ]]; then
        key="${BASH_REMATCH[1]}"
        value=$(strip_expressions "${BASH_REMATCH[2]}")
        # A block-scalar value (`>-`, `|`) is an expression in this repo's
        # workflows; its continuation lines are skipped like any deeper line.
        [[ "$value" =~ ^[|\>][-+]?[[:space:]]*$ ]] && value=""
        step_env+=("${key}=$(unquote "$(sed -E 's/[[:space:]]+$//' <<< "$value")")")
      fi
    done
  fi
done
flush_step

echo
if [[ "$failures" -gt 0 ]]; then
  echo "FAILED: ${failures} ${JOB} step command(s) failed"
  exit 1
fi

echo "All ${workflow##*/} ${JOB} step commands passed"

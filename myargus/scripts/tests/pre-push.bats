#!/usr/bin/env bats
# scripts/hooks/pre-push is the fast check git runs before every push: lint the
# changed files, typecheck the affected workspaces. `pnpm` is a stub that logs its arguments
# and the hook runs in a throwaway repo with an origin/main ref, so nothing real is checked.

setup() {
  REPO="$BATS_TEST_TMPDIR/repo"
  LOG="$BATS_TEST_TMPDIR/calls.log"
  mkdir -p "$REPO/scripts/hooks" "$BATS_TEST_TMPDIR/bin"
  cp "$BATS_TEST_DIRNAME/../hooks/pre-push" "$REPO/scripts/hooks/pre-push"
  : > "$LOG"
  cat > "$BATS_TEST_TMPDIR/bin/pnpm" <<'STUB'
#!/usr/bin/env bash
echo "pnpm $* [base=${TURBO_SCM_BASE:+set}]" >> "$CALLS_LOG"
[[ -n "${FAIL_ON:-}" && "$*" == *"$FAIL_ON"* ]] && exit 1
exit 0
STUB
  chmod +x "$BATS_TEST_TMPDIR/bin/pnpm"
  export CALLS_LOG="$LOG"
  export PATH="$BATS_TEST_TMPDIR/bin:$PATH"
  unset PRE_PUSH_BASE FAIL_ON TURBO_SCM_BASE TURBO_SCM_HEAD

  git -C "$REPO" init -q -b main
  git -C "$REPO" config user.email t@example.com
  git -C "$REPO" config user.name t
  mkdir -p "$REPO/apps/shell/src" "$REPO/docs"
  echo a > "$REPO/apps/shell/src/a.ts"
  echo gone > "$REPO/apps/shell/src/gone.ts"
  echo d > "$REPO/docs/d.md"
  git -C "$REPO" add -A
  git -C "$REPO" commit -q -m "chore: base"
  git -C "$REPO" update-ref refs/remotes/origin/main HEAD
}

commit_file() {
  mkdir -p "$REPO/$(dirname "$1")"
  echo "$RANDOM" > "$REPO/$1"
  git -C "$REPO" add -A
  git -C "$REPO" commit -q -m "chore: touch $1"
}

# push [sha]: run the hook as git does for a push of HEAD (or the given sha) to main.
push() {
  local sha="${1:-$(git -C "$REPO" rev-parse HEAD)}"
  run bash -c 'cd "$1" && echo "refs/heads/x $2 refs/heads/main 1111111111111111111111111111111111111111" | scripts/hooks/pre-push' _ "$REPO" "$sha"
}

@test "a changed source file is linted by name and its workspace typechecked" {
  commit_file apps/shell/src/a.ts
  push
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "${lines[0]}" = "pnpm exec oxlint --type-aware --no-error-on-unmatched-pattern apps/shell/src/a.ts [base=]" ]
  [ "${lines[1]}" = "pnpm exec turbo run typecheck --affected --concurrency=1 --output-logs=errors-only [base=set]" ]
  [ "${#lines[@]}" -eq 2 ]
}

@test "the last line of a passing run is pre-push: pass in <N>s" {
  commit_file apps/shell/src/a.ts
  push
  [[ "${lines[-1]}" =~ ^pre-push:\ pass\ in\ [0-9]+s$ ]]
}

@test "a lint failure blocks the push and names the step" {
  commit_file apps/shell/src/a.ts
  FAIL_ON="oxlint" push
  [ "$status" -eq 1 ]
  [[ "${lines[-1]}" == "pre-push: FAIL at lint"* ]]
  run grep -c turbo "$LOG"
  [ "$output" = 0 ]
}

@test "a typecheck failure blocks the push and names the step" {
  commit_file apps/shell/src/a.ts
  FAIL_ON="typecheck" push
  [ "$status" -eq 1 ]
  [[ "${lines[-1]}" == "pre-push: FAIL at typecheck"* ]]
}

@test "a docs-only push runs nothing" {
  commit_file docs/d.md
  push
  [ "$status" -eq 0 ]
  [ ! -s "$LOG" ]
}

@test "a deleted file is not handed to the linter, and its workspace is still typechecked" {
  git -C "$REPO" rm -q apps/shell/src/gone.ts
  git -C "$REPO" commit -q -m "chore: delete"
  push
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "${#lines[@]}" -eq 1 ]
  [[ "${lines[0]}" == "pnpm exec turbo run typecheck --affected"* ]]
}

@test "a change to the lint or type setup checks the whole repo, not only the changed files" {
  for file in oxlint.config.ts pnpm-lock.yaml tsconfig.base.json apps/shell/package.json tools/oxlint/rule.mjs; do
    : > "$LOG"
    commit_file "$file"
    push
    [ "$status" -eq 0 ]
    run cat "$LOG"
    [ "${lines[0]}" = "pnpm exec oxlint --type-aware . [base=]" ] || { echo "$file: ${lines[0]}"; return 1; }
    [ "${lines[1]}" = "pnpm exec turbo run typecheck --concurrency=1 --output-logs=errors-only [base=]" ] || { echo "$file: ${lines[1]}"; return 1; }
    git -C "$REPO" update-ref refs/remotes/origin/main HEAD
  done
}

@test "every unpushed commit counts, not only the last one" {
  commit_file apps/shell/src/a.ts
  commit_file docs/d.md
  push
  run cat "$LOG"
  [ "${lines[0]}" = "pnpm exec oxlint --type-aware --no-error-on-unmatched-pattern apps/shell/src/a.ts [base=]" ]
}

@test "with no origin/main to compare with, everything is checked" {
  git -C "$REPO" update-ref -d refs/remotes/origin/main
  push
  [ "$status" -eq 0 ]
  run cat "$LOG"
  [ "${lines[0]}" = "pnpm exec oxlint --type-aware . [base=]" ]
}

@test "deleting a remote branch checks nothing" {
  push 0000000000000000000000000000000000000000
  [ "$status" -eq 0 ]
  [ ! -s "$LOG" ]
}

@test "pnpm install wires the hook: the root prepare script points core.hooksPath at scripts/hooks" {
  run jq -r '.scripts.prepare' "$BATS_TEST_DIRNAME/../../package.json"
  [[ "$output" == *"git config core.hooksPath scripts/hooks"* ]]
  [ -x "$BATS_TEST_DIRNAME/../hooks/pre-push" ]
}

#!/usr/bin/env bats
# Tests for scripts/promote.sh, the deploy-branch promotion.
# Each test builds a throwaway origin; nothing touches the real remote.

setup() {
  SCRIPT="$BATS_TEST_DIRNAME/../promote.sh"
  WORK="$(mktemp -d)"
  export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
  unset GITHUB_ACTIONS
  git init -q --bare -b main "$WORK/origin.git"
  git clone -q "$WORK/origin.git" "$WORK/repo" 2> /dev/null
  cd "$WORK/repo"
  git commit -q --allow-empty -m one
  git commit -q --allow-empty -m two
  git push -q origin HEAD:main
  ONE="$(git rev-parse HEAD~1)"
  TWO="$(git rev-parse HEAD)"
}

teardown() {
  rm -rf "$WORK"
}

remote_deploy() {
  git ls-remote "$WORK/origin.git" refs/heads/deploy | cut -f1
}

@test "the first promotion creates deploy at a main SHA" {
  run bash "$SCRIPT" "$ONE"
  [ "$status" -eq 0 ]
  [ "$(remote_deploy)" = "$ONE" ]
  [[ "$output" == *"creating deploy"* ]]
}

@test "a later promotion fast-forwards deploy and lists what ships" {
  bash "$SCRIPT" "$ONE"
  run bash "$SCRIPT" main
  [ "$status" -eq 0 ]
  [ "$(remote_deploy)" = "$TWO" ]
  [[ "$output" == *"two"* ]]
}

@test "a SHA not on main is refused" {
  git checkout -q -b side
  git commit -q --allow-empty -m side
  git push -q origin side
  run bash "$SCRIPT" "$(git rev-parse HEAD)"
  [ "$status" -eq 1 ]
  [[ "$output" == *"not on origin/main"* ]]
  [ -z "$(remote_deploy)" ]
}

@test "moving deploy backwards is refused: rollback is a revert on main" {
  bash "$SCRIPT" "$TWO"
  run bash "$SCRIPT" "$ONE"
  [ "$status" -eq 1 ]
  [[ "$output" == *"not a fast-forward"* ]]
  [[ "$output" == *"git revert"* ]]
  [ "$(remote_deploy)" = "$TWO" ]
}

@test "promoting the SHA deploy already holds is a no-op" {
  bash "$SCRIPT" "$TWO"
  run bash "$SCRIPT" "$TWO"
  [ "$status" -eq 0 ]
  [[ "$output" == *"already"* ]]
}

@test "--dry-run prints the push and changes nothing" {
  run bash "$SCRIPT" --dry-run "$TWO"
  [ "$status" -eq 0 ]
  [[ "$output" == *"git push origin $TWO:refs/heads/deploy"* ]]
  [ -z "$(remote_deploy)" ]
}

@test "inside GitHub Actions it refuses: a GITHUB_TOKEN push triggers no deploy workflow" {
  GITHUB_ACTIONS=true run bash "$SCRIPT" "$TWO"
  [ "$status" -eq 1 ]
  [[ "$output" == *"GITHUB_TOKEN"* ]]
  [ -z "$(remote_deploy)" ]
}

@test "no argument prints usage" {
  run bash "$SCRIPT"
  [ "$status" -eq 2 ]
  [[ "$output" == *"usage"* ]]
}

@test "an unknown ref fails" {
  run bash "$SCRIPT" no-such-ref
  [ "$status" -eq 1 ]
  [ -z "$(remote_deploy)" ]
}

# --- the skip-CI marker guard ---------------------------------
# GitHub runs no push workflow when the head commit of a push carries the skip-CI marker
# (a bracketed skip/no-ci phrase, or a "skip-checks: true" trailer), and the release bot
# adds one to its version commit. Promoting such a commit moves deploy and deploys nothing.
# The markers are built from parts so this file never carries the literal token.

marker() {
  printf "[%s]" "$1"
}

commit_on_main() {
  git commit -q --allow-empty -m "$1"
  git push -q origin HEAD:main
  git rev-parse HEAD
}

@test "a marker commit is refused, in every spelling GitHub honours" {
  local phrase
  for phrase in "skip ci" "ci skip" "no ci" "skip actions" "actions skip" "SKIP CI"; do
    sha="$(commit_on_main "chore(release): 1.0.0 $(marker "$phrase")")"
    run bash "$SCRIPT" "$sha"
    [ "$status" -eq 1 ]
    [[ "$output" == *"carries the skip-CI marker"* ]]
    [ -z "$(remote_deploy)" ]
  done
}

@test "a skip-checks trailer is refused too" {
  sha="$(commit_on_main "$(printf "chore: release\n\nskip-checks: true")")"
  run bash "$SCRIPT" "$sha"
  [ "$status" -eq 1 ]
  [[ "$output" == *"carries the skip-CI marker"* ]]
  [ -z "$(remote_deploy)" ]
}

@test "the refusal says why: GitHub runs no workflow for such a push" {
  sha="$(commit_on_main "chore(release): 1.0.0 $(marker "skip ci")")"
  run bash "$SCRIPT" "$sha"
  [ "$status" -eq 1 ]
  [[ "$output" == *"GitHub runs no workflow for a push whose head commit carries the marker"* ]]
}

@test "the refusal names the parent as the SHA to promote instead" {
  bash "$SCRIPT" "$ONE"
  sha="$(commit_on_main "chore(release): 1.0.0 $(marker "skip ci")")"
  run bash "$SCRIPT" "$sha"
  [ "$status" -eq 1 ]
  [[ "$output" == *"scripts/promote.sh $TWO"* ]]
  [ "$(remote_deploy)" = "$ONE" ]
}

@test "the suggestion walks past two stacked marker commits" {
  bash "$SCRIPT" "$ONE"
  commit_on_main "chore(release): 1.0.0 $(marker "skip ci")" > /dev/null
  sha="$(commit_on_main "chore(release): 1.0.1 $(marker "ci skip")")"
  run bash "$SCRIPT" "$sha"
  [ "$status" -eq 1 ]
  [[ "$output" == *"scripts/promote.sh $TWO"* ]]
}

@test "a marker commit directly above the deploy tip: nothing deployable, no suggestion" {
  bash "$SCRIPT" "$TWO"
  sha="$(commit_on_main "chore(release): 1.0.0 $(marker "skip ci")")"
  run bash "$SCRIPT" "$sha"
  [ "$status" -eq 1 ]
  [[ "$output" == *"no deployable commit ahead of deploy"* ]]
  [[ "$output" != *"Run instead"* ]]
  [ "$(remote_deploy)" = "$TWO" ]
}

@test "stacked marker commits above the deploy tip: nothing deployable" {
  bash "$SCRIPT" "$TWO"
  commit_on_main "chore(release): 1.0.0 $(marker "skip ci")" > /dev/null
  sha="$(commit_on_main "chore(release): 1.0.1 $(marker "skip ci")")"
  run bash "$SCRIPT" "$sha"
  [ "$status" -eq 1 ]
  [[ "$output" == *"no deployable commit ahead of deploy"* ]]
}

@test "with no deploy branch and only marker history, nothing is deployable" {
  git checkout -q --orphan fresh
  git rm -rq --cached . 2> /dev/null || true
  git commit -q --allow-empty -m "chore(release): 0.1.0 $(marker "skip ci")"
  git push -q --no-verify --force origin HEAD:main
  sha="$(git rev-parse HEAD)"
  run bash "$SCRIPT" "$sha"
  [ "$status" -eq 1 ]
  [[ "$output" == *"no deployable commit ahead of deploy"* ]]
  [ -z "$(remote_deploy)" ]
}

@test "an ordinary commit still promotes" {
  sha="$(commit_on_main "feat: something")"
  run bash "$SCRIPT" "$sha"
  [ "$status" -eq 0 ]
  [ "$(remote_deploy)" = "$sha" ]
}

@test "a marker in a commit below the head of the range does not block" {
  bash "$SCRIPT" "$ONE"
  commit_on_main "chore(release): 1.0.0 $(marker "skip ci")" > /dev/null
  sha="$(commit_on_main "feat: after the release")"
  run bash "$SCRIPT" "$sha"
  [ "$status" -eq 0 ]
  [ "$(remote_deploy)" = "$sha" ]
}

@test "--dry-run refuses a marker commit too" {
  sha="$(commit_on_main "chore(release): 1.0.0 $(marker "skip ci")")"
  run bash "$SCRIPT" --dry-run "$sha"
  [ "$status" -eq 1 ]
  [[ "$output" == *"carries the skip-CI marker"* ]]
  [[ "$output" == *"scripts/promote.sh $TWO"* ]]
  [[ "$output" != *"would run"* ]]
  [ -z "$(remote_deploy)" ]
}

#!/usr/bin/env bats
# deploy.sh refuses a manual deploy unless the checkout is exactly what the
# deploy branch holds. `deploy.sh verify` is a read-only
# health check and stays unguarded. wrangler and pnpm are stubbed: nothing deploys.

setup() {
  DEPLOY_SH="$BATS_TEST_DIRNAME/../../deploy.sh"
  WORK="$(mktemp -d)"
  export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
  mkdir -p "$WORK/bin"
  printf '#!/bin/sh\necho "STUB $(basename "$0") $*" >> "%s/calls"\n' "$WORK" > "$WORK/bin/wrangler"
  chmod +x "$WORK/bin/wrangler"
  export PATH="$WORK/bin:$PATH"

  git init -q --bare -b main "$WORK/origin.git"
  git clone -q "$WORK/origin.git" "$WORK/repo" 2> /dev/null
  cd "$WORK/repo"
  cp "$DEPLOY_SH" deploy.sh
  mkdir -p workers/reader-api scripts
  # The placeholder check has its own tests; here it is a stub that records the call.
  printf 'echo "STUB placeholder-check" >> "%s/calls"\nexit "${PLACEHOLDER_EXIT:-0}"\n' "$WORK" > scripts/placeholder-check.sh
  git add deploy.sh scripts && git commit -q -m one
  git push -q origin HEAD:main
}

teardown() {
  rm -rf "$WORK"
}

@test "with no deploy branch a manual deploy is refused" {
  run ./deploy.sh reader-api
  [ "$status" -eq 1 ]
  [[ "$output" == *"origin/deploy"* ]]
  [ ! -e "$WORK/calls" ]
}

@test "a checkout ahead of deploy is refused" {
  git push -q origin HEAD:deploy
  git commit -q --allow-empty -m two
  run ./deploy.sh reader-api
  [ "$status" -eq 1 ]
  [[ "$output" == *"scripts/promote.sh"* ]]
  [ ! -e "$WORK/calls" ]
}

@test "a dirty checkout at deploy is refused" {
  git push -q origin HEAD:deploy
  echo "# local edit" >> deploy.sh
  run ./deploy.sh reader-api
  [ "$status" -eq 1 ]
  [[ "$output" == *"uncommitted"* ]]
  [ ! -e "$WORK/calls" ]
}

@test "every deploying app is guarded" {
  local app
  for app in shell stockade reader-api; do
    run ./deploy.sh "$app"
    [ "$status" -eq 1 ] || { echo "unguarded: $app"; return 1; }
  done
  [ ! -e "$WORK/calls" ]
}

@test "a clean checkout at origin/deploy deploys" {
  git push -q origin HEAD:deploy
  run ./deploy.sh reader-api
  [ "$status" -eq 0 ]
  grep -q "STUB wrangler deploy" "$WORK/calls"
}

@test "a placeholder in the deploy config stops the deploy" {
  git push -q origin HEAD:deploy
  PLACEHOLDER_EXIT=1 run ./deploy.sh reader-api
  [ "$status" -eq 1 ]
  ! grep -q "wrangler" "$WORK/calls"
}

@test "verify is not guarded" {
  run ./deploy.sh verify no-such-target
  [[ "$output" != *"origin/deploy"* ]]
  [[ "$output" == *"Unknown verify target"* ]]
}

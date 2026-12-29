#!/usr/bin/env bats
# scripts/bws-env.sh reads deploy values by key name on the host. bws is faked.

setup() {
  SCRIPT="$BATS_TEST_DIRNAME/../bws-env.sh"
  export HOME="$BATS_TEST_TMPDIR/home" PATH="$BATS_TEST_TMPDIR/bin:$PATH"
  mkdir -p "$HOME" "$BATS_TEST_TMPDIR/bin"
  printf '#!/usr/bin/env bash\necho %s\n' "'[{\"key\":\"A_KEY\",\"value\":\"VALUE-a\"}]'" > "$BATS_TEST_TMPDIR/bin/bws"
  chmod +x "$BATS_TEST_TMPDIR/bin/bws"
  echo 'BWS_ACCESS_TOKEN=fake' > "$HOME/.bws_token"
  unset BWS_ACCESS_TOKEN GITHUB_ACTIONS
}

@test "the command gets the value under the asked name, and not the access token" {
  run bash "$SCRIPT" A_KEY=WANTED -- bash -c '[ "$WANTED" = VALUE-a ] && [ -z "${BWS_ACCESS_TOKEN:-}" ] && echo ok'
  [ "$status" -eq 0 ]
  [ "$output" = ok ]
}

@test "a missing key stops before the command, naming the key and no value" {
  run bash "$SCRIPT" A_KEY NO_KEY -- echo ran
  [ "$status" -eq 1 ]
  [[ "$output" == *NO_KEY* ]]
  [[ "$output" != *VALUE-* && "$output" != *ran* ]]
}

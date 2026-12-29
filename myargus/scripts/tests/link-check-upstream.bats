#!/usr/bin/env bats
# The vendored link check reads links.json from the registry this repo vendors from,
# deanjstone/frontend at v3.44.1 (Refs ). These tests read the script; nothing fetches.

setup() {
  SCRIPT="$BATS_TEST_DIRNAME/../link-check.sh"
}

@test "the default upstream URL points at the public frontend registry" {
  run grep -n 'upstream=' "$SCRIPT"
  [ "$status" -eq 0 ]
  [[ "$output" == *"https://raw.githubusercontent.com/deanjstone/frontend/main/registry/links/links.json"* ]]
}

@test "the upstream URL is a direct raw GitHub URL for the public frontend registry" {
  run grep -n 'raw.githubusercontent.com/deanjstone/frontend/main/registry/links/links.json' "$SCRIPT"
  [ "$status" -eq 0 ]
}

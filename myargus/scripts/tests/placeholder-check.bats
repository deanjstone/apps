#!/usr/bin/env bats
# scripts/placeholder-check.sh: a deploy never ships a placeholder for a live value.

setup() {
  CHECK="$BATS_TEST_DIRNAME/../placeholder-check.sh"
  ROOT="$BATS_TEST_DIRNAME/../.."
}

@test "the committed deploy config holds no placeholder" {
  run bash "$CHECK"
  [ "$status" -eq 0 ]
}

@test "each placeholder form fails and names the file, not the value" {
  for value in 'zone = "app.example.com"' 'app\.example\.com' 'https://your-project-ref.supabase.co' \
    'host.invented-tailnet.ts.net' 'REPLACE_WITH_SUPABASE_ANON_KEY'; do
    printf '%s\n' "$value" > "$BATS_TEST_TMPDIR/config"
    run bash "$CHECK" "$BATS_TEST_TMPDIR/config"
    [ "$status" -eq 1 ]
    [[ "$output" == *"$BATS_TEST_TMPDIR/config"* ]]
    [[ "$output" != *"$value"* ]]
  done
}

@test "a bare example.com in input hint text passes" {
  printf '%s\n' 'placeholder="you@example.com" or https://example.com/article' > "$BATS_TEST_TMPDIR/bundle.js"
  run bash "$CHECK" "$BATS_TEST_TMPDIR/bundle.js"
  [ "$status" -eq 0 ]
}

@test "a missing path fails closed" {
  run bash "$CHECK" "$BATS_TEST_TMPDIR/absent"
  [ "$status" -eq 1 ]
}


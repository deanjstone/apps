#!/usr/bin/env bats
# A turbo cache that outlives the job must never hit on a build whose inputs
# changed. These read turbo's own dry-run hash inputs, so they fail if an input turbo
# cannot see by itself stops being declared. Needs `pnpm install` first.

setup() {
  ROOT="$BATS_TEST_DIRNAME/../.."
  cd "$ROOT"
  [ -d node_modules/turbo ] || skip "run pnpm install first"
  DRY="$(pnpm exec turbo run build --dry=json 2> /dev/null)"
}

@test "tsconfig.base.json is a global input: every app's build extends it" {
  run jq -e '.globalCacheInputs.files | has("tsconfig.base.json")' <<< "$DRY"
  [ "$status" -eq 0 ]
}

@test "the shell's build hashes edge/modules.yaml, which its nav bundles" {
  run jq -e '[.tasks[] | select(.task == "build" and .package == "@myargus/shell") | .inputs | keys[] | select(. == "../../edge/modules.yaml" or . == "edge/modules.yaml")] | length > 0' <<< "$DRY"
  [ "$status" -eq 0 ]
}

@test "every app's build hashes the VITE_* values Vite inlines" {
  run jq -e '[.tasks[] | select(.task == "build" and (.package | test("shell|reader|stockade"))) | .environmentVariables.specified.env | index("VITE_*")] | all(. != null)' <<< "$DRY"
  [ "$status" -eq 0 ]
}

# The test task is cached by content on PRs and main, so its hash must cover every
# file a test reads, inside its workspace or not. A deploy push and release.yml force it.
test_dry() {
  pnpm exec turbo run test --dry=json 2> /dev/null
}

@test "each workspace's test hashes the repo files its tests read outside it, and only those" {
  TEST_DRY="$(test_dry)"
  # <package> <key pattern that must be hashed> <key pattern that must not be>
  while read -r pkg want unwanted; do
    run jq -e --arg pkg "@myargus/$pkg" --arg want "$want" '[.tasks[] | select(.task == "test" and .package == $pkg) | .inputs | keys[] | select(test($want))] | length > 0' <<< "$TEST_DRY"
    [ "$status" -eq 0 ] || { echo "$pkg test does not hash $want"; return 1; }
    run jq -e --arg pkg "@myargus/$pkg" --arg bad "$unwanted" '[.tasks[] | select(.task == "test" and .package == $pkg) | .inputs | keys[] | select(test($bad))] | length == 0' <<< "$TEST_DRY"
    [ "$status" -eq 0 ] || { echo "$pkg test hashes $unwanted, more than it reads"; return 1; }
  done <<'LIST'
db        supabase/migrations/        packages/db/src/
stockade  src/lib/notesExport.test.ts supabase/
shell     packages/db/src/            supabase/
shell     edge/modules.yaml           supabase/
edge      docs/new-app-recipe.md      supabase/
shell     deploy.sh                   supabase/
LIST
}

@test "no test reads a repo file its turbo test inputs leave out (guard)" {
  run node "$BATS_TEST_DIRNAME/fixtures/test-reads-outside-inputs.mjs" "$ROOT" <<< "$(test_dry)"
  [ "$status" -eq 0 ]
  [ -z "$output" ] || { echo "a test reads a file outside its turbo inputs; add it to turbo.json test.inputs:"; echo "$output"; return 1; }
}

@test "the guard reports a read that is not an input (fixture: a test reading a sibling workspace file)" {
  fixture="$BATS_TEST_TMPDIR/fx"
  mkdir -p "$fixture/apps/a/src" "$fixture/apps/b/src"
  echo '{}' > "$fixture/apps/a/package.json"
  echo 'export const x = 1' > "$fixture/apps/b/src/x.ts"
  echo "import { readFileSync } from 'node:fs'; readFileSync(new URL('../../b/src/x.ts', import.meta.url))" > "$fixture/apps/a/src/a.test.ts"
  dry='{"tasks":[{"task":"test","package":"a","directory":"apps/a","inputs":{"src/a.test.ts":"h"}}]}'
  run node "$BATS_TEST_DIRNAME/fixtures/test-reads-outside-inputs.mjs" "$fixture" <<< "$dry"
  [ "$output" = "a: src/a.test.ts reads apps/b/src/x.ts" ]
  dry='{"tasks":[{"task":"test","package":"a","directory":"apps/a","inputs":{"src/a.test.ts":"h","../b/src/x.ts":"h"}}]}'
  run node "$BATS_TEST_DIRNAME/fixtures/test-reads-outside-inputs.mjs" "$fixture" <<< "$dry"
  [ -z "$output" ]
}

@test "the guard reports a workspace dependency with no build script whose src is not hashed (fixture)" {
  fixture="$BATS_TEST_TMPDIR/dep"
  mkdir -p "$fixture/apps/a" "$fixture/packages/lib/src"
  echo '{"dependencies":{"@x/lib":"workspace:*"}}' > "$fixture/apps/a/package.json"
  echo '{"name":"@x/lib","scripts":{}}' > "$fixture/packages/lib/package.json"
  echo 'export const y = 1' > "$fixture/packages/lib/src/index.ts"
  dry='{"tasks":[{"task":"test","package":"a","directory":"apps/a","inputs":{"package.json":"h"}},{"task":"test","package":"@x/lib","directory":"packages/lib","inputs":{"package.json":"h"}}]}'
  run node "$BATS_TEST_DIRNAME/fixtures/test-reads-outside-inputs.mjs" "$fixture" <<< "$dry"
  [ "$output" = "a: depends on @x/lib, whose src/ is not hashed" ]
}

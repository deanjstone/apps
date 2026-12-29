#!/usr/bin/env bats
# Every workflow a push to `deploy` triggers has a workflow-level concurrency block with
# cancel-in-progress: false, so two promotions in quick succession never run a deploy twice
# or cancel one midway. scripts/check-deploy-concurrency.py
# is a copy of privaterepo's; ci.yml opts out with a `# deploy-concurrency-exempt:` comment
# because it deploys nothing and its per-commit group lets Release reuse each run.
# Needs PyYAML, which the other workflow tests here already use.

setup() {
  ROOT="$BATS_TEST_DIRNAME/../.."
  LINT="$ROOT/scripts/check-deploy-concurrency.py"
}

@test "the lint fails a deploy-push workflow with no concurrency block" {
  local dir="$BATS_TEST_TMPDIR/wf"
  mkdir -p "$dir"
  printf '%s\n' 'name: Deploy' 'on:' '  push:' '    branches: [deploy]' 'jobs:' '  go:' '    runs-on: ubuntu-latest' '    steps:' '      - run: true' > "$dir/deploy.yml"
  run python3 -I "$LINT" "$dir"
  [ "$status" -eq 1 ]
  [[ "$output" == *"no workflow-level concurrency block"* ]]
}

#!/usr/bin/env bats
# scripts/main-check-reuse.sh decides whether a promoted SHA may rest on main's CI run of the
# same SHA. The GitHub API is a stub `curl` that answers with a canned run list
# and records the URL it was asked for; nothing leaves the machine.

setup() {
  SCRIPT="$BATS_TEST_DIRNAME/../main-check-reuse.sh"
  STUBS="$BATS_TEST_TMPDIR/stubs"
  mkdir -p "$STUBS"
  RESPONSE="$BATS_TEST_TMPDIR/response.json"
  ASKED="$BATS_TEST_TMPDIR/asked"
  OUT="$BATS_TEST_TMPDIR/github-output"
  : > "$OUT"
  cat > "$STUBS/curl" <<'EOF'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$ASKED"
[[ -z "${CURL_FAIL:-}" ]] || exit 22
cat "$RESPONSE"
EOF
  chmod +x "$STUBS/curl"
  export PATH="$STUBS:$PATH" RESPONSE ASKED
  export GITHUB_REPOSITORY=deanjstone/apps GITHUB_OUTPUT="$OUT" GH_TOKEN=token
  SHA=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
}

# runs <status:conclusion>...: a run list, "completed:success" or "in_progress:" per run.
runs() {
  local items=() pair
  for pair in "$@"; do
    items+=("$(jq -cn --arg s "${pair%%:*}" --arg c "${pair#*:}" '{status: $s, conclusion: (if $c == "" then null else $c end)}')")
  done
  printf '%s\n' "${items[@]:-}" | jq -s --argjson n "$#" '{total_count: $n, workflow_runs: (if $n == 0 then [] else . end)}' > "$RESPONSE"
}

verdict() { sed -n 's/^verdict=//p' "$OUT"; }

@test "one green main run for the SHA: green, so the gate is skipped" {
  runs completed:success
  run "$SCRIPT" "$SHA"
  [ "$status" -eq 0 ]
  [ "$(verdict)" = green ]
}

@test "every main run green: green" {
  runs completed:success completed:success
  run "$SCRIPT" "$SHA"
  [ "$status" -eq 0 ]
  [ "$(verdict)" = green ]
}

@test "a red main run fails, even beside a green one" {
  runs completed:success completed:failure
  run "$SCRIPT" "$SHA"
  [ "$status" -eq 1 ]
  [ "$(verdict)" = red ]
}

@test "a cancelled main run fails" {
  runs completed:cancelled
  run "$SCRIPT" "$SHA"
  [ "$status" -eq 1 ]
  [ "$(verdict)" = red ]
}

@test "red wins over a run still in progress" {
  runs in_progress: completed:failure
  run "$SCRIPT" "$SHA"
  [ "$status" -eq 1 ]
  [ "$(verdict)" = red ]
}

@test "no main run for the SHA (main skipped the push, or it aged out): none, so the full gate runs" {
  runs
  run "$SCRIPT" "$SHA"
  [ "$status" -eq 0 ]
  [ "$(verdict)" = none ]
}

@test "a main run still in progress is not reused: none" {
  runs completed:success in_progress:
  run "$SCRIPT" "$SHA"
  [ "$status" -eq 0 ]
  [ "$(verdict)" = none ]
}

@test "an API failure falls back to the full gate, never to a skipped one" {
  runs completed:success
  CURL_FAIL=1 run "$SCRIPT" "$SHA"
  [ "$status" -eq 0 ]
  [ "$(verdict)" = none ]
}

@test "it asks only for push runs of ci.yml on main for that exact SHA" {
  runs completed:success
  run "$SCRIPT" "$SHA"
  asked="$(cat "$ASKED")"
  [[ "$asked" == *"repos/deanjstone/apps/actions/workflows/ci.yml/runs"* ]]
  [[ "$asked" == *"head_sha=$SHA"* ]]
  [[ "$asked" == *"event=push"* ]]
  [[ "$asked" == *"branch=main"* ]]
}

@test "a missing SHA argument is an error" {
  run "$SCRIPT"
  [ "$status" -eq 2 ]
}

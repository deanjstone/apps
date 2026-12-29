#!/usr/bin/env bats
# scripts/edge-plan-comment.sh: posts the plan as ONE comment on a pull request and
# updates it in place on the next push. A fake `gh` records every call; nothing reaches GitHub.

setup() {
  SCRIPT="$BATS_TEST_DIRNAME/../edge-plan-comment.sh"
  PLAN="$BATS_TEST_TMPDIR/plan.md"
  printf '## Edge plan\n\n**1 create**\n' > "$PLAN"
  LOG="$BATS_TEST_TMPDIR/gh.log"
  BODIES="$BATS_TEST_TMPDIR/bodies"
  mkdir -p "$BODIES"
  FAKE_GH="$BATS_TEST_TMPDIR/gh"
  cat > "$FAKE_GH" <<'EOF'
#!/usr/bin/env bash
# Records the call; answers a comment listing with $EXISTING_COMMENT_ID, and keeps each posted body.
printf '%s\n' "$*" >> "$GH_LOG"
for arg in "$@"; do
  case "$arg" in
    body=@*) cp "${arg#body=@}" "$GH_BODIES/$(wc -l < "$GH_LOG").md" ;;
  esac
done
case "$*" in
  *"--paginate"*) [ -z "${EXISTING_COMMENT_ID:-}" ] || echo "$EXISTING_COMMENT_ID" ;;
esac
EOF
  chmod +x "$FAKE_GH"
  export GH_BIN="$FAKE_GH" GH_LOG="$LOG" GH_BODIES="$BODIES"
}

@test "with no earlier comment it creates one, led by the marker that finds it next time" {
  run bash "$SCRIPT" deanjstone/apps 42 "$PLAN"

  [ "$status" -eq 0 ]
  grep -q 'api repos/deanjstone/apps/issues/42/comments --paginate' "$LOG"
  grep -qE '^api repos/deanjstone/apps/issues/42/comments -F body=@' "$LOG"
  ! grep -q -- '-X PATCH' "$LOG"
  body="$(cat "$BODIES"/*.md)"
  [ "$(head -n1 <<< "$body")" = "<!-- edge-plan:comment -->" ]
  [[ "$body" == *"**1 create**"* ]]
}

@test "with an earlier comment it updates that comment and creates no second one" {
  EXISTING_COMMENT_ID=987654 run bash "$SCRIPT" deanjstone/apps 42 "$PLAN"

  [ "$status" -eq 0 ]
  grep -qE '^api -X PATCH repos/deanjstone/apps/issues/comments/987654 -F body=@' "$LOG"
  [ "$(grep -c 'issues/42/comments -F body=@' "$LOG")" -eq 0 ]
}

@test "it only ever lists comments and creates or updates its own" {
  EXISTING_COMMENT_ID=1 run bash "$SCRIPT" deanjstone/apps 42 "$PLAN"

  ! grep -qiE 'DELETE|issues/42/labels|merge|close' "$LOG"
}

@test "a plan over the comment size limit is cut, with a note that says where the rest is" {
  head -c 70000 /dev/zero | tr '\0' 'x' > "$BATS_TEST_TMPDIR/big.md"

  run bash "$SCRIPT" deanjstone/apps 42 "$BATS_TEST_TMPDIR/big.md"

  [ "$status" -eq 0 ]
  body="$(cat "$BODIES"/*.md)"
  [ "${#body}" -lt 65536 ]
  [[ "$body" == *"cut to fit a comment"* ]]
  [[ "$body" == *"job summary"* ]]
}

@test "it fails with a usage line when an argument is missing or the file does not exist" {
  run bash "$SCRIPT" deanjstone/apps 42
  [ "$status" -eq 2 ]
  [[ "$output" == *"usage:"* ]]

  run bash "$SCRIPT" deanjstone/apps 42 "$BATS_TEST_TMPDIR/missing.md"
  [ "$status" -eq 2 ]
  [[ "$output" == *"missing.md"* ]]
}

@test "the pull request number must be a number" {
  run bash "$SCRIPT" deanjstone/apps "4;2" "$PLAN"

  [ "$status" -eq 2 ]
  [ ! -e "$LOG" ]
}

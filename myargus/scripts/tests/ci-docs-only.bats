#!/usr/bin/env bats
# scripts/ci-docs-only.sh decides whether a push to main may skip the Build job.
# It says yes only when every file in the push is a markdown file or under docs/, AND main's own
# run of the commit before the push was green: then the pushed tree is a tested tree plus docs, so
# main's success run of the new SHA still means "this SHA is tested" for the promotion's reuse
# proof (scripts/main-check-reuse.sh). A deploy push and a PR never skip.
# The checkout is a throwaway git repo; the GitHub API is a stub `curl` that answers the run list.

setup() {
  SCRIPT="$BATS_TEST_DIRNAME/../ci-docs-only.sh"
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
  export EVENT_NAME=push REF=refs/heads/main
  runs completed:success
}

# runs <status:conclusion>...: main's runs of the commit before the push.
runs() {
  local items=() pair
  for pair in "$@"; do
    items+=("$(jq -cn --arg s "${pair%%:*}" --arg c "${pair#*:}" '{status: $s, conclusion: (if $c == "" then null else $c end)}')")
  done
  printf '%s\n' "${items[@]:-}" | jq -s --argjson n "$#" '{total_count: $n, workflow_runs: (if $n == 0 then [] else . end)}' > "$RESPONSE"
}

# push_of <path>...: a checkout of a repo whose origin has commit one, then a second commit that
# writes each <path>; sets BEFORE and SHA the way a push event would.
push_of() {
  local origin="$BATS_TEST_TMPDIR/origin" path
  rm -rf "$origin" "$BATS_TEST_TMPDIR/repo"
  git init -q "$origin" && git -C "$origin" config user.email t@t && git -C "$origin" config user.name t
  mkdir -p "$origin/apps/a" "$origin/docs"
  echo 1 > "$origin/apps/a/x.ts"; echo 1 > "$origin/docs/old.md"
  git -C "$origin" add -A; git -C "$origin" commit -qm one
  BEFORE=$(git -C "$origin" rev-parse HEAD)
  for path in "$@"; do
    mkdir -p "$origin/$(dirname "$path")"
    echo 2 > "$origin/$path"
  done
  git -C "$origin" add -A; git -C "$origin" commit -q --allow-empty -m two
  SHA=$(git -C "$origin" rev-parse HEAD)
  git clone -q --depth=1 "file://$origin" "$BATS_TEST_TMPDIR/repo"
  export BEFORE SHA
}

docs_only() { sed -n 's/^docs_only=//p' "$OUT"; }

go() { : > "$OUT"; ( cd "$BATS_TEST_TMPDIR/repo" && "$SCRIPT" ); }

@test "a push of markdown and docs/ files only, after a green main run: docs-only" {
  push_of docs/new.md README.md apps/a/NOTES.md docs/diagram.png
  run go
  [ "$status" -eq 0 ]
  [ "$(docs_only)" = true ]
}

@test "one code file in the push: not docs-only" {
  push_of docs/new.md apps/a/x.ts
  run go
  [ "$status" -eq 0 ]
  [ "$(docs_only)" = false ]
}

@test "a workflow or a script is never docs: the CI that gates the repo always runs" {
  push_of docs/new.md .github/workflows/ci.yml
  run go
  [ "$(docs_only)" = false ]
  push_of scripts/check.sh
  run go
  [ "$(docs_only)" = false ]
}

@test "only a top-level docs/ counts, so a lookalike directory is code" {
  push_of apps/a/docs/x.ts
  run go
  [ "$(docs_only)" = false ]
  push_of docsx/y.ts
  run go
  [ "$(docs_only)" = false ]
}

@test "moving a code file into docs/ is not docs-only: the old path is a change too" {
  push_of docs/x.md
  git -C "$BATS_TEST_TMPDIR/origin" mv apps/a/x.ts docs/moved.md
  git -C "$BATS_TEST_TMPDIR/origin" commit -qm move
  SHA=$(git -C "$BATS_TEST_TMPDIR/origin" rev-parse HEAD)
  rm -rf "$BATS_TEST_TMPDIR/repo"; git clone -q --depth=1 "file://$BATS_TEST_TMPDIR/origin" "$BATS_TEST_TMPDIR/repo"
  export SHA
  run go
  [ "$(docs_only)" = false ]
}

@test "a push that changes nothing is not docs-only: there is no saving to take" {
  push_of
  run go
  [ "$(docs_only)" = false ]
}

@test "a red main run of the commit before: not docs-only, so the red is not carried to a new SHA" {
  push_of docs/new.md
  runs completed:failure
  run go
  [ "$status" -eq 0 ]
  [ "$(docs_only)" = false ]
}

@test "no main run of the commit before: not docs-only" {
  push_of docs/new.md
  runs
  run go
  [ "$(docs_only)" = false ]
}

@test "a main run of the commit before still going: not docs-only" {
  push_of docs/new.md
  runs in_progress:
  run go
  [ "$(docs_only)" = false ]
}

@test "main's runs cannot be read: not docs-only" {
  push_of docs/new.md
  CURL_FAIL=1 run go
  [ "$status" -eq 0 ]
  [ "$(docs_only)" = false ]
}

@test "the lookup asks about the commit before the push, not the pushed SHA" {
  push_of docs/new.md
  run go
  grep -q "head_sha=$BEFORE" "$ASKED"
  ! grep -q "head_sha=$SHA" "$ASKED"
}

@test "a push to deploy never skips, even when it is docs-only" {
  push_of docs/new.md
  REF=refs/heads/deploy run go
  [ "$(docs_only)" = false ]
}

@test "a pull request never skips" {
  push_of docs/new.md
  EVENT_NAME=pull_request REF=refs/pull/9/merge run go
  [ "$(docs_only)" = false ]
}

@test "a workflow_dispatch or schedule run never skips" {
  push_of docs/new.md
  EVENT_NAME=workflow_dispatch run go
  [ "$(docs_only)" = false ]
}

@test "no usable before commit (a new branch, or one the checkout cannot fetch): not docs-only" {
  push_of docs/new.md
  BEFORE=0000000000000000000000000000000000000000 run go
  [ "$(docs_only)" = false ]
  BEFORE=1111111111111111111111111111111111111111 run go
  [ "$(docs_only)" = false ]
  BEFORE= run go
  [ "$(docs_only)" = false ]
}

@test "it never fails the job: every answer exits 0 and writes docs_only exactly once" {
  push_of docs/new.md
  run go
  [ "$status" -eq 0 ]
  [ "$(grep -c '^docs_only=' "$OUT")" -eq 1 ]
}

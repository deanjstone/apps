#!/usr/bin/env bats
# tsc-build.sh runs an app's typecheck incrementally and, when TSC_BUILDINFO_DIR is set
# (CI on a self-hosted runner), keeps the .tsbuildinfo on the host between JIT jobs.
# Run: bats scripts/tests

setup() {
  SCRIPT="$BATS_TEST_DIRNAME/../tsc-build.sh"
  WORK="$(mktemp -d)"
  APP="$WORK/ws/apps/shell"
  HOST="$WORK/host/node-22"
  mkdir -p "$APP"
  # Fake tsc: records its arguments and what it found in the buildinfo, then writes the
  # buildinfo the way tsc does. FAKE_TSC_EXIT makes it fail.
  mkdir -p "$WORK/bin"
  cat > "$WORK/bin/tsc" <<'FAKE'
#!/usr/bin/env bash
echo "$*" > "$FAKE_TSC_LOG"
if [[ -f tsconfig.tsbuildinfo ]]; then
  echo "found: $(cat tsconfig.tsbuildinfo)" >> "$FAKE_TSC_LOG"
else
  echo "found: nothing" >> "$FAKE_TSC_LOG"
fi
echo "written-by-tsc" > tsconfig.tsbuildinfo
exit "${FAKE_TSC_EXIT:-0}"
FAKE
  chmod +x "$WORK/bin/tsc"
  export PATH="$WORK/bin:$PATH"
  export FAKE_TSC_LOG="$WORK/tsc.log"
  unset TSC_BUILDINFO_DIR
  cd "$APP"
}

teardown() {
  rm -rf "$WORK"
}

@test "runs tsc incrementally with the buildinfo next to the tsconfig" {
  run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  grep -qx -- '--incremental --tsBuildInfoFile tsconfig.tsbuildinfo' <(head -n1 "$FAKE_TSC_LOG")
}

@test "with no host directory it touches nothing outside the app (local runs and check.sh)" {
  run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  [ ! -e "$HOST" ]
  [ -f tsconfig.tsbuildinfo ]
}

@test "restores the host copy before tsc runs" {
  mkdir -p "$HOST"
  echo "from-host" > "$HOST/shell.tsbuildinfo"
  TSC_BUILDINFO_DIR="$HOST" run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  grep -qx 'found: from-host' "$FAKE_TSC_LOG"
  [[ "$output" == *"restored"* ]]
}

@test "a first run with an empty host directory starts cold and still passes" {
  TSC_BUILDINFO_DIR="$HOST" run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  grep -qx 'found: nothing' "$FAKE_TSC_LOG"
  [[ "$output" == *"cold"* ]]
}

@test "creates the host directory when it does not exist yet" {
  TSC_BUILDINFO_DIR="$HOST" run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  [ -d "$HOST" ]
}

@test "saves the buildinfo tsc wrote back to the host, one file per app" {
  TSC_BUILDINFO_DIR="$HOST" run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  grep -qx 'written-by-tsc' "$HOST/shell.tsbuildinfo"
  [ "$(find "$HOST" -type f | wc -l)" -eq 1 ]
}

@test "two apps keep separate buildinfo files" {
  mkdir -p "$WORK/ws/apps/reader"
  TSC_BUILDINFO_DIR="$HOST" run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  cd "$WORK/ws/apps/reader"
  TSC_BUILDINFO_DIR="$HOST" run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  [ -f "$HOST/shell.tsbuildinfo" ]
  [ -f "$HOST/reader.tsbuildinfo" ]
}

@test "leaves no temporary file in the host directory" {
  TSC_BUILDINFO_DIR="$HOST" run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  [ -z "$(find "$HOST" -type f -not -name '*.tsbuildinfo')" ]
}

@test "a failing tsc fails the build and does not overwrite the host copy" {
  mkdir -p "$HOST"
  echo "good" > "$HOST/shell.tsbuildinfo"
  FAKE_TSC_EXIT=2 TSC_BUILDINFO_DIR="$HOST" run bash "$SCRIPT"
  [ "$status" -eq 2 ]
  grep -qx 'good' "$HOST/shell.tsbuildinfo"
}

@test "an unusable host directory warns and still typechecks (the cache is an optimisation)" {
  touch "$WORK/blocker"
  TSC_BUILDINFO_DIR="$WORK/blocker/node-22" run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  [[ "$output" == *"tsc-build:"* ]]
  [[ "$output" == *"cannot"* ]]
  [ -f "$FAKE_TSC_LOG" ]
}

@test "an unusable host directory does not hide a type error" {
  touch "$WORK/blocker"
  FAKE_TSC_EXIT=2 TSC_BUILDINFO_DIR="$WORK/blocker/node-22" run bash "$SCRIPT"
  [ "$status" -eq 2 ]
}

@test "reports the tsc time so a run's log shows what the cache saved" {
  TSC_BUILDINFO_DIR="$HOST" run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  [[ "$output" =~ tsc-build:\ shell\ cold\ in\ [0-9]+\.[0-9]s ]]
}

@test "passes extra arguments to tsc" {
  run bash "$SCRIPT" -p tsconfig.app.json
  [ "$status" -eq 0 ]
  head -n1 "$FAKE_TSC_LOG" | grep -q -- '-p tsconfig.app.json'
}

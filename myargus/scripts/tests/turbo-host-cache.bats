#!/usr/bin/env bats
# turbo-host-cache.sh points turbo at a cache directory on the runner host, outside
# the JIT runner's throwaway _work. Run: bats scripts/tests

setup() {
  SCRIPT="$BATS_TEST_DIRNAME/../turbo-host-cache.sh"
  WORK="$(mktemp -d)"
  export GITHUB_ENV="$WORK/github-env"
  : > "$GITHUB_ENV"
  export TURBO_HOST_CACHE_ROOT="$WORK/cache/turbo"
  # Fake node: the script asks it for the major version, so a Node bump never reuses a build.
  cat > "$WORK/node" <<'FAKE'
#!/usr/bin/env bash
echo "${FAKE_NODE_MAJOR:-22}"
FAKE
  chmod +x "$WORK/node"
  export PATH="$WORK:$PATH"
}

teardown() {
  rm -rf "$WORK"
}

@test "creates the cache directory and exports it as TURBO_CACHE_DIR" {
  run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  [ -d "$TURBO_HOST_CACHE_ROOT/node-22" ]
  grep -qx "TURBO_CACHE_DIR=$TURBO_HOST_CACHE_ROOT/node-22" "$GITHUB_ENV"
}

@test "a different Node major gets its own directory, so a Node bump never hits an old build" {
  FAKE_NODE_MAJOR=24 run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  grep -qx "TURBO_CACHE_DIR=$TURBO_HOST_CACHE_ROOT/node-24" "$GITHUB_ENV"
  ! grep -q "node-22" "$GITHUB_ENV"
}

@test "bounds the cache by size and age so it cannot fill the host disk" {
  run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  grep -qE '^TURBO_CACHE_MAX_SIZE=[0-9.]+(MB|GB)$' "$GITHUB_ENV"
  grep -qE '^TURBO_CACHE_MAX_AGE=[0-9]+[smhdw]$' "$GITHUB_ENV"
}

@test "size and age limits can be overridden" {
  TURBO_HOST_CACHE_MAX_SIZE=500MB TURBO_HOST_CACHE_MAX_AGE=3d run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  grep -qx "TURBO_CACHE_MAX_SIZE=500MB" "$GITHUB_ENV"
  grep -qx "TURBO_CACHE_MAX_AGE=3d" "$GITHUB_ENV"
}

@test "is idempotent: a second run leaves the directory and succeeds" {
  bash "$SCRIPT"
  touch "$TURBO_HOST_CACHE_ROOT/node-22/keep"
  run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  [ -e "$TURBO_HOST_CACHE_ROOT/node-22/keep" ]
}

@test "fails loudly without GITHUB_ENV rather than silently caching in _work" {
  unset GITHUB_ENV
  run bash "$SCRIPT"
  [ "$status" -ne 0 ]
  [[ "$output" == *"GITHUB_ENV"* ]]
}

@test "fails loudly when the root cannot be created" {
  touch "$WORK/blocker"
  TURBO_HOST_CACHE_ROOT="$WORK/blocker/turbo" run bash "$SCRIPT"
  [ "$status" -ne 0 ]
  [[ "$output" == *"cannot create"* ]]
  [ ! -s "$GITHUB_ENV" ]
}

@test "defaults the root under HOME, not under the workspace" {
  unset TURBO_HOST_CACHE_ROOT
  HOME="$WORK/home" run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  grep -qx "TURBO_CACHE_DIR=$WORK/home/.cache/turbo/myargus/node-22" "$GITHUB_ENV"
}

# The typecheck's .tsbuildinfo files live beside turbo's cache, under the same caps.

@test "exports TSC_BUILDINFO_DIR next to turbo's cache and creates it" {
  run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  [ -d "$TURBO_HOST_CACHE_ROOT/tsbuildinfo/node-22" ]
  grep -qx "TSC_BUILDINFO_DIR=$TURBO_HOST_CACHE_ROOT/tsbuildinfo/node-22" "$GITHUB_ENV"
}

@test "the tsbuildinfo directory is per Node major too" {
  FAKE_NODE_MAJOR=24 run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  grep -qx "TSC_BUILDINFO_DIR=$TURBO_HOST_CACHE_ROOT/tsbuildinfo/node-24" "$GITHUB_ENV"
}

@test "the tsbuildinfo directory defaults under HOME, not the workspace" {
  unset TURBO_HOST_CACHE_ROOT
  HOME="$WORK/home" run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  grep -qx "TSC_BUILDINFO_DIR=$WORK/home/.cache/turbo/myargus/tsbuildinfo/node-22" "$GITHUB_ENV"
}

@test "drops tsbuildinfo files older than the age cap and keeps newer ones" {
  dir="$TURBO_HOST_CACHE_ROOT/tsbuildinfo/node-22"
  mkdir -p "$dir"
  echo old > "$dir/old.tsbuildinfo"
  echo new > "$dir/new.tsbuildinfo"
  touch -d '20 days ago' "$dir/old.tsbuildinfo"
  TURBO_HOST_CACHE_MAX_AGE=14d run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  [ ! -e "$dir/old.tsbuildinfo" ]
  [ -e "$dir/new.tsbuildinfo" ]
}

@test "drops the oldest tsbuildinfo files until the directory fits the size cap" {
  dir="$TURBO_HOST_CACHE_ROOT/tsbuildinfo/node-22"
  mkdir -p "$dir"
  for name in a b c; do head -c 600000 /dev/zero > "$dir/$name.tsbuildinfo"; done
  touch -d '3 hours ago' "$dir/a.tsbuildinfo"
  touch -d '2 hours ago' "$dir/b.tsbuildinfo"
  touch -d '1 hour ago' "$dir/c.tsbuildinfo"
  TURBO_HOST_CACHE_MAX_SIZE=1MB run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  [ ! -e "$dir/a.tsbuildinfo" ]
  [ ! -e "$dir/b.tsbuildinfo" ]
  [ -e "$dir/c.tsbuildinfo" ]
}

@test "pruning never touches turbo's own cache directory" {
  turbo_dir="$TURBO_HOST_CACHE_ROOT/node-22"
  mkdir -p "$turbo_dir"
  echo entry > "$turbo_dir/entry.tar.zst"
  touch -d '40 days ago' "$turbo_dir/entry.tar.zst"
  run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  [ -e "$turbo_dir/entry.tar.zst" ]
}

@test "fails loudly when the tsbuildinfo directory cannot be created" {
  mkdir -p "$TURBO_HOST_CACHE_ROOT"
  touch "$TURBO_HOST_CACHE_ROOT/tsbuildinfo"
  run bash "$SCRIPT"
  [ "$status" -ne 0 ]
  [[ "$output" == *"cannot create"* ]]
  [ ! -s "$GITHUB_ENV" ]
}

@test "reads a fractional size cap like 1.5GB" {
  TURBO_HOST_CACHE_MAX_SIZE=1.5GB run bash "$SCRIPT"
  [ "$status" -eq 0 ]
  grep -qx "TURBO_CACHE_MAX_SIZE=1.5GB" "$GITHUB_ENV"
}

@test "an unreadable size or age override stops the job rather than disabling a cap" {
  TURBO_HOST_CACHE_MAX_SIZE=lots run bash "$SCRIPT"
  [ "$status" -ne 0 ]
  [[ "$output" == *"cannot read the size"* ]]
  TURBO_HOST_CACHE_MAX_AGE=forever run bash "$SCRIPT"
  [ "$status" -ne 0 ]
  [[ "$output" == *"cannot read the age"* ]]
}

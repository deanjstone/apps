#!/usr/bin/env bash
# Points turbo's cache at a directory on the runner host, outside the workspace.
#
# A self-hosted JIT runner is throwaway: its _work directory, and turbo's default
# .turbo/cache inside it, is deleted after every job, so every Build starts cold.
# The runner's HOME is the host user's, so a directory under it survives the job.
#
# Writes TURBO_CACHE_DIR, TURBO_CACHE_MAX_SIZE, TURBO_CACHE_MAX_AGE and TSC_BUILDINFO_DIR
# to $GITHUB_ENV for the steps that follow. Run it on self-hosted runners only: a
# GitHub-hosted runner is just as throwaway, with nowhere to keep the cache.
#
# The directory is per Node major version. Turbo hashes the task's files and
# environment but not the Node binary, so a Node bump would otherwise hit a build
# made by the old one.
#
# The size cap is what keeps this from filling the host disk: turbo evicts the
# oldest entries from the cache directory at the start of each run.
#
# TSC_BUILDINFO_DIR is the same idea for the typecheck: a directory beside turbo's,
# per Node major, where scripts/tsc-build.sh keeps each app's .tsbuildinfo so `tsc` re-checks
# only what changed. Turbo does not manage it, so this script applies the same two caps to
# it: it deletes files older than the age cap, then the oldest files until the directory
# fits the size cap. It is one file per app (a few hundred KB each), so the caps are a guard,
# not something a normal run reaches.
#
# Overrides (tests and one-off tuning): TURBO_HOST_CACHE_ROOT, TURBO_HOST_CACHE_MAX_SIZE,
# TURBO_HOST_CACHE_MAX_AGE.
#
# Usage: scripts/turbo-host-cache.sh
set -euo pipefail

: "${GITHUB_ENV:?GITHUB_ENV is not set: this script exports the cache settings to later steps}"

root="${TURBO_HOST_CACHE_ROOT:-${HOME:?HOME is not set}/.cache/turbo/myargus}"
max_size="${TURBO_HOST_CACHE_MAX_SIZE:-1GB}"
max_age="${TURBO_HOST_CACHE_MAX_AGE:-14d}"

node_major=$(node -p 'process.versions.node.split(".")[0]')
dir="${root}/node-${node_major}"
tsc_dir="${root}/tsbuildinfo/node-${node_major}"

# Turbo's size and age format ("1GB", "14d") as bytes and minutes. Fails on anything else,
# so a typo in an override stops the job instead of silently disabling a cap.
to_bytes() {
  local value="${1,,}" number unit
  number="${value%%[a-z]*}"
  unit="${value#"$number"}"
  case "$unit" in
    kb) awk -v n="$number" 'BEGIN { printf "%d", n * 1000 }' ;;
    mb) awk -v n="$number" 'BEGIN { printf "%d", n * 1000 * 1000 }' ;;
    gb) awk -v n="$number" 'BEGIN { printf "%d", n * 1000 * 1000 * 1000 }' ;;
    *) echo "turbo-host-cache: cannot read the size '$1' (use KB, MB or GB)" >&2; return 1 ;;
  esac
}

to_minutes() {
  local value="${1,,}" number unit
  number="${value%%[a-z]*}"
  unit="${value#"$number"}"
  case "$unit" in
    s) awk -v n="$number" 'BEGIN { printf "%d", n / 60 }' ;;
    m) awk -v n="$number" 'BEGIN { printf "%d", n }' ;;
    h) awk -v n="$number" 'BEGIN { printf "%d", n * 60 }' ;;
    d) awk -v n="$number" 'BEGIN { printf "%d", n * 60 * 24 }' ;;
    w) awk -v n="$number" 'BEGIN { printf "%d", n * 60 * 24 * 7 }' ;;
    *) echo "turbo-host-cache: cannot read the age '$1' (use s, m, h, d or w)" >&2; return 1 ;;
  esac
}

max_bytes=$(to_bytes "$max_size") || exit 1
max_minutes=$(to_minutes "$max_age") || exit 1

for wanted in "$dir" "$tsc_dir"; do
  if ! mkdir -p "$wanted"; then
    echo "turbo-host-cache: cannot create ${wanted}" >&2
    exit 1
  fi
done

find "$tsc_dir" -maxdepth 1 -type f -mmin "+${max_minutes}" -delete
total=$(find "$tsc_dir" -maxdepth 1 -type f -printf '%s\n' | awk '{ sum += $1 } END { print sum + 0 }')
while (( total > max_bytes )); do
  oldest=$(find "$tsc_dir" -maxdepth 1 -type f -printf '%T@ %p\n' | sort -n | head -n1 | cut -d' ' -f2-)
  [[ -n "$oldest" ]] || break
  total=$(( total - $(stat -c %s "$oldest") ))
  rm -f "$oldest"
done

{
  echo "TURBO_CACHE_DIR=${dir}"
  echo "TURBO_CACHE_MAX_SIZE=${max_size}"
  echo "TURBO_CACHE_MAX_AGE=${max_age}"
  echo "TSC_BUILDINFO_DIR=${tsc_dir}"
} >> "$GITHUB_ENV"

echo "turbo cache: ${dir} (max ${max_size}, ${max_age})"
echo "tsbuildinfo: ${tsc_dir} (max ${max_size}, ${max_age})"

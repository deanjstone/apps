#!/usr/bin/env bash
# The typecheck at the head of an app's `build` script: `tsc` run incrementally, with its
# .tsbuildinfo kept on the host between CI jobs when TSC_BUILDINFO_DIR is set.
#
# A self-hosted JIT runner's _work is deleted after every job, so every Build re-checked each
# app's files from nothing: tsc was 370 of the 816 task-seconds in a cold Build.
# scripts/turbo-host-cache.sh exports TSC_BUILDINFO_DIR, a directory under the host user's
# home. This script copies the app's buildinfo in before tsc runs and back after it passes,
# so tsc re-checks only the files that changed and what depends on them.
#
# Why that is safe: incremental tsc compares each file's content hash, the compiler options
# and the TypeScript version recorded in the buildinfo with the program it is about to
# check. A stale, truncated or unreadable file costs a full check, never a missed error
# (tsc ignores a buildinfo it cannot parse). It does not use `tsc -b`: that would first
# compare file times, and a restored buildinfo is newer than a fresh checkout.
# The buildinfo stays next to the tsconfig, so the paths it records are relative to the
# app and hold whatever directory a runner checks out into. release.yml sets no
# TSC_BUILDINFO_DIR, so a release gate checks from nothing.
#
# The host copy is written only after tsc passes, through a temporary file and a rename,
# so a job that fails or is cancelled midway never leaves a half-written file for the next.
# With no TSC_BUILDINFO_DIR (local runs, scripts/check.sh) it touches nothing outside the app.
# A host directory that cannot be used is a warning, not a failure: the cache is an
# optimisation and tsc still runs.
#
# The log line `tsc-build: <app> restored|cold in N.Ns (max RSS N MB)` shows what each run
# got. Arguments are passed on to tsc.
#
# Usage: run from an app directory, as `../../scripts/tsc-build.sh` in its `build` script.
set -uo pipefail

buildinfo=tsconfig.tsbuildinfo
app=$(basename "$PWD")
host_dir="${TSC_BUILDINFO_DIR:-}"
host_file=""
state=cold

if [[ -n "$host_dir" ]]; then
  if mkdir -p "$host_dir" 2> /dev/null; then
    host_file="${host_dir}/${app}.tsbuildinfo"
  else
    echo "tsc-build: cannot create ${host_dir}; checking without the host cache" >&2
  fi
fi

if [[ -n "$host_file" && -f "$host_file" ]]; then
  if cp "$host_file" "$buildinfo"; then
    state=restored
  else
    echo "tsc-build: cannot read ${host_file}; checking from nothing" >&2
    rm -f "$buildinfo"
  fi
fi

timer=()
if [[ -x /usr/bin/time ]]; then
  rss_file=$(mktemp)
  timer=(/usr/bin/time -f '%M' -o "$rss_file")
fi

start=$(date +%s.%N)
"${timer[@]}" tsc --incremental --tsBuildInfoFile "$buildinfo" "$@"
tsc_exit=$?
elapsed=$(awk -v start="$start" -v end="$(date +%s.%N)" 'BEGIN { printf "%.1f", end - start }')

rss=""
if [[ -n "${rss_file:-}" ]]; then
  [[ -s "$rss_file" ]] && rss=" (max RSS $(( $(tail -n1 "$rss_file") / 1024 )) MB)"
  rm -f "$rss_file"
fi
echo "tsc-build: ${app} ${state} in ${elapsed}s${rss}"

if [[ "$tsc_exit" -eq 0 && -n "$host_file" && -f "$buildinfo" ]]; then
  tmp="${host_file}.$$.tmp"
  if cp "$buildinfo" "$tmp" 2> /dev/null && mv -f "$tmp" "$host_file" 2> /dev/null; then
    :
  else
    rm -f "$tmp"
    echo "tsc-build: cannot save ${host_file}; the next run starts from nothing" >&2
  fi
fi

exit "$tsc_exit"

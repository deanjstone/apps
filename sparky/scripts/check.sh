#!/usr/bin/env bash
# The local check, the same steps CI runs on every push to main. Run it before each push.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=1536}"
pnpm install --frozen-lockfile
pnpm check
echo "check: pass"

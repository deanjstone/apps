#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

SUPABASE_REF="project-ref"

# App roots come from links.json through the bash twin of links.ts, never a typed host.
app_url() {
  bash "$REPO_ROOT/scripts/links.sh" url "$1"
}

# True when links.json puts the app behind Cloudflare Access (`access: true`).
app_gated() {
  jq -e --arg id "$1" '.entries[] | select(.id == $id) | .access == true' "${LINKS_JSON:-$REPO_ROOT/links.json}" >/dev/null
}

# An app behind Access answers an anonymous request with a 302 to the Access login, so its title,
# bundle and env cannot be read from here. A 302 whose Location is on cloudflareaccess.com proves
# the route is live and Access sits in front; it cannot prove which build is behind it.
verify_gated() {
  local url="$1"
  local probe code location host
  echo ""
  echo "==> Verifying $url (behind Access) ..."
  probe=$(curl -s -o /dev/null -w "%{http_code} %{redirect_url}" "$url")
  code="${probe%% *}"
  location="${probe#* }"
  if [[ "$code" != "302" ]]; then
    echo "FAIL: HTTP $code (expected a 302 to the Access login)" >&2
    return 1
  fi
  host="${location#*://}"
  host="${host%%[/?#]*}"
  if [[ "$host" != *.cloudflareaccess.com ]]; then
    echo "FAIL: 302 to '$host', not the Access login" >&2
    return 1
  fi
  echo "  [ok] HTTP 302 to the Access login ($host)"
}

# verify_app <registry id> <title> [check_env]: the full check, or the Access check when gated.
verify_app() {
  local id="$1"
  shift
  if app_gated "$id"; then
    verify_gated "$(app_url "$id")"
  else
    verify "$(app_url "$id")" "$@"
  fi
}

verify() {
  local url="$1"
  local expected_title="$2"
  local check_env="${3:-true}"

  echo ""
  echo "==> Verifying $url ..."

  # 1. HTTP status
  local status
  status=$(curl -s -o /dev/null -w "%{http_code}" "$url")
  if [[ "$status" != 2* ]]; then
    echo "FAIL: HTTP status $status (expected 2xx)" >&2
    return 1
  fi
  echo "  [ok] HTTP $status"

  # 2. Correct title
  local body
  body=$(curl -s "$url")
  local actual_title
  actual_title=$(echo "$body" | grep -oP '(?<=<title>)[^<]+' || true)
  if [[ "$actual_title" != "$expected_title" ]]; then
    echo "FAIL: title is '$actual_title' (expected '$expected_title')" >&2
    return 1
  fi
  echo "  [ok] title '$actual_title'"

  # 3. JS bundle reachable
  local bundle_path
  bundle_path=$(echo "$body" | grep -oP '(?<=<script type="module" crossorigin src=")[^"]+' | head -1 || true)
  if [[ -z "$bundle_path" ]]; then
    echo "FAIL: no JS bundle found in HTML" >&2
    return 1
  fi
  # Resolve path to full URL
  local bundle_url
  if [[ "$bundle_path" == http* ]]; then
    bundle_url="$bundle_path"
  elif [[ "$bundle_path" == /* ]]; then
    local origin
    origin=$(echo "$url" | grep -oP '^https?://[^/]+')
    bundle_url="${origin}${bundle_path}"
  else
    bundle_url="${url%/}/${bundle_path}"
  fi
  local bundle_status bundle_ct
  bundle_status=$(curl -s -o /dev/null -w "%{http_code}" "$bundle_url")
  bundle_ct=$(curl -s -I "$bundle_url" | grep -i '^content-type:' | head -1 || true)
  if [[ "$bundle_status" != 2* ]]; then
    echo "FAIL: JS bundle $bundle_url returned HTTP $bundle_status" >&2
    return 1
  fi
  if echo "$bundle_ct" | grep -qi 'text/html'; then
    echo "FAIL: JS bundle content-type is HTML ($bundle_ct)" >&2
    return 1
  fi
  echo "  [ok] JS bundle reachable ($bundle_status)"

  # 4. Env vars embedded
  if [[ "$check_env" == "true" ]]; then
    # Download to a file: a shell variable mangles bytes (NUL stripping),
    # and curl | grep -q trips pipefail via SIGPIPE when grep exits early.
    local bundle_file
    bundle_file=$(mktemp)
    curl -s "$bundle_url" -o "$bundle_file"
    if ! grep -q "$SUPABASE_REF" "$bundle_file"; then
      rm -f "$bundle_file"
      echo "FAIL: Supabase project ref not found in JS bundle — env vars likely missing" >&2
      return 1
    fi
    rm -f "$bundle_file"
    echo "  [ok] env vars embedded"
  fi
}

# knowledge is a module of the shell bundle, so /knowledge/ answers with the shell's own page.
verify_knowledge_path() {
  verify_app knowledge "myargus"
}

# jobs is a module of the shell bundle, so /jobs/ answers with the shell's own page.
verify_jobs_path() {
  verify_app jobs "myargus"
}

verify_shell() {
  verify_app shell "myargus"
  verify_app reader "Read · myargus" "false"
  echo "  [ok] cross-app reader check passed"
  verify_knowledge_path
  echo "  [ok] cross-app knowledge check passed"
  verify_jobs_path
  echo "  [ok] cross-app jobs check passed"
}

verify_stockade() {
  verify_app stockade "Stockade"
}

# A manual deploy ships only what the deploy branch holds: the
# checkout's HEAD must be origin/deploy, with no uncommitted changes. Production
# moves by promotion (scripts/promote.sh); this keeps a manual run in step with it.
require_deploy_checkout() {
  local deploy_sha head_sha
  deploy_sha="$(git -C "$REPO_ROOT" ls-remote origin refs/heads/deploy | cut -f1)"
  if [[ -z "$deploy_sha" ]]; then
    echo "Refusing to deploy: origin/deploy does not exist (or origin is unreachable)." >&2
    exit 1
  fi
  head_sha="$(git -C "$REPO_ROOT" rev-parse HEAD)"
  if [[ "$head_sha" != "$deploy_sha" ]]; then
    echo "Refusing to deploy: HEAD is $head_sha but origin/deploy is $deploy_sha." >&2
    echo "Promote first (scripts/promote.sh <sha>), then deploy from a checkout of deploy:" >&2
    echo "  git fetch origin deploy && git switch --detach origin/deploy" >&2
    exit 1
  fi
  if [[ -n "$(git -C "$REPO_ROOT" status --porcelain --untracked-files=no)" ]]; then
    echo "Refusing to deploy: the checkout has uncommitted changes." >&2
    exit 1
  fi
}

APP="${1:-shell}"

case "$APP" in
  shell|stockade|reader-api)
    require_deploy_checkout
    # Never ship a placeholder for a live value.
    bash "$REPO_ROOT/scripts/placeholder-check.sh"
    ;;
esac

case "$APP" in
  shell)
    echo "==> Building apps/shell..."
    (cd "$REPO_ROOT" && pnpm --filter @myargus/shell build)
    echo "==> Building apps/reader..."
    (cd "$REPO_ROOT" && pnpm --filter @myargus/reader build)
    echo "==> Merging reader into shell dist at /reader/..."
    mkdir -p "$REPO_ROOT/apps/shell/dist/reader"
    cp -r "$REPO_ROOT/apps/reader/dist/." "$REPO_ROOT/apps/shell/dist/reader/"
    bash "$REPO_ROOT/scripts/placeholder-check.sh" "$REPO_ROOT/apps/shell/dist"
    echo "==> Deploying to Cloudflare Pages (myargus)..."
    wrangler pages deploy "$REPO_ROOT/apps/shell/dist" --project-name myargus --branch main
    verify_shell
    ;;
  stockade)
    echo "==> Building apps/stockade..."
    (cd "$REPO_ROOT" && pnpm --filter @myargus/stockade build)
    bash "$REPO_ROOT/scripts/placeholder-check.sh" "$REPO_ROOT/apps/stockade/dist"
    echo "==> Deploying to Cloudflare Pages (stockade)..."
    wrangler pages deploy "$REPO_ROOT/apps/stockade/dist" --project-name stockade --branch main
    verify_stockade
    ;;
  reader-api)
    echo "==> Deploying reader-api worker..."
    cd "$REPO_ROOT/workers/reader-api"
    wrangler deploy
    ;;
  verify)
    TARGET="${2:-shell}"
    case "$TARGET" in
      shell)    verify_shell ;;
      knowledge|knowledge-path) verify_knowledge_path ;;
      jobs) verify_jobs_path ;;
      stockade)  verify_stockade ;;
      *)
        echo "Unknown verify target: $TARGET. Valid options: shell, knowledge, knowledge-path, jobs, stockade"
        exit 1
        ;;
    esac
    ;;
  *)
    echo "Unknown app: $APP. Valid options: shell, stockade, reader-api, verify"
    exit 1
    ;;
esac

echo "==> Done."

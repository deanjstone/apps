#!/usr/bin/env bash
# Runs one command with values read from Bitwarden Secrets Manager (BWS) as environment variables
# The Worker deploy workflows use it for the Cloudflare
# values, so no workflow is handed a Secrets Manager token: the deploy host reads its own.
#
#   bash scripts/bws-env.sh KEY[=VARIABLE] ... -- command [args...]
#
# Each KEY is a BWS key (`MYARGUS_CF_API_TOKEN`); VARIABLE is the name the command sees
# (default: KEY), so one key can be CLOUDFLARE_API_TOKEN for one step and another key the same
# variable for the next. The token comes from BWS_ACCESS_TOKEN, or the file ~/.bws_token
# (`BWS_ACCESS_TOKEN=...`), and reaches bws by environment only: `--access-token` would show it in
# the process list. It is not passed on to the command.
#
# Fails closed: a key that is missing, empty or present twice, or a bws failure, exits 1 before the
# command runs, naming the key and never a value. Under GitHub Actions each value is registered
# with ::add-mask:: first, so the runner redacts it from every later log line.
# Exit: the command's own status; 1 a value could not be read; 2 a malformed call.
set -euo pipefail

export PATH="${PATH}:${HOME:-/nonexistent}/.local/bin"

die() { echo "bws-env: $*" >&2; exit 1; }
usage() { echo "usage: $0 KEY[=VARIABLE] ... -- command [args...]" >&2; exit 2; }

keys=()
variables=()
while [ "$#" -gt 0 ] && [ "$1" != "--" ]; do
  spec="$1"
  key="${spec%%=*}"
  variable="${spec#*=}"
  [ "$spec" != "$key" ] || variable="$key"
  [[ "$key" =~ ^[A-Z][A-Z0-9_]*$ && "$variable" =~ ^[A-Z][A-Z0-9_]*$ ]] || usage
  keys+=("$key")
  variables+=("$variable")
  shift
done
[ "$#" -ge 2 ] && [ "$1" = "--" ] && [ "${#keys[@]}" -gt 0 ] || usage
shift

command -v bws > /dev/null 2>&1 || die "bws is not installed"
command -v jq > /dev/null 2>&1 || die "jq is not installed"

if [ -z "${BWS_ACCESS_TOKEN:-}" ]; then
  token_file="${HOME:-/nonexistent}/.bws_token"
  if [ -r "$token_file" ]; then
    # The token file is a dotenv file (BWS_ACCESS_TOKEN=...); load it, never read its contents as a token.
    # shellcheck source=/dev/null
    BWS_ACCESS_TOKEN=$(. "$token_file" > /dev/null 2>&1 && printf '%s' "${BWS_ACCESS_TOKEN:-}") || BWS_ACCESS_TOKEN=""
  fi
fi
[ -n "${BWS_ACCESS_TOKEN:-}" ] || die "BWS_ACCESS_TOKEN is not set and ~/.bws_token has none"
export BWS_ACCESS_TOKEN

listing=$(bws secret list -o json 2> /dev/null) || die "could not read Secrets Manager (bws secret list failed)"
jq -e 'type == "array"' <<< "$listing" > /dev/null 2>&1 || die "bws did not return a JSON array of secrets"

exports=()
for i in "${!keys[@]}"; do
  key="${keys[$i]}"
  matches=$(jq --arg k "$key" '[.[] | select(.key == $k)] | length' <<< "$listing")
  [ "$matches" -ne 0 ] || die "no Secrets Manager secret named $key"
  [ "$matches" -eq 1 ] || die "the Secrets Manager key $key is present more than once"
  value=$(jq -r --arg k "$key" '.[] | select(.key == $k) | (.value // "") | select(type == "string")' <<< "$listing")
  [[ "$value" =~ [^[:space:]] ]] || die "the Secrets Manager key $key is empty"
  [[ "$value" != *$'\n'* ]] || die "the Secrets Manager key $key spans more than one line"
  [ "${GITHUB_ACTIONS:-}" != true ] || echo "::add-mask::$value"
  exports+=("${variables[$i]}=$value")
done
unset listing value

# The command sees the values and not the access token.
exec env -u BWS_ACCESS_TOKEN "${exports[@]}" "$@"

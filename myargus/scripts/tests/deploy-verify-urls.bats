#!/usr/bin/env bats
# deploy.sh builds its verify URLs from links.json through scripts/links.sh, never from a
# hand-written host. curl is stubbed: it records each URL and answers with a
# page that fails the title check, so the run stops after the first request.

setup() {
  REPO="$BATS_TEST_DIRNAME/../.."
  WORK="$(mktemp -d)"
  mkdir -p "$WORK/bin" "$WORK/repo/scripts"
  cp "$REPO/deploy.sh" "$WORK/repo/deploy.sh"
  cp "$REPO/scripts/links.sh" "$WORK/repo/scripts/links.sh"
  cp "$REPO/links.json" "$WORK/repo/links.json"
  cat > "$WORK/bin/curl" <<STUB
#!/bin/sh
for arg in "\$@"; do case "\$arg" in http*) echo "\$arg" >> "$WORK/urls" ;; esac; done
case "\$*" in *http_code*) printf 200 ;; *) printf '<title>x</title>' ;; esac
STUB
  chmod +x "$WORK/bin/curl"
  export PATH="$WORK/bin:$PATH"
}

teardown() {
  rm -rf "$WORK"
}

@test "verify jobs asks for the jobs app root from the registry" {
  run "$WORK/repo/deploy.sh" verify jobs
  [ "$status" -eq 1 ]
  [ "$(head -1 "$WORK/urls")" = "$("$REPO/scripts/links.sh" url jobs)" ]
}

@test "verify knowledge asks for the knowledge app root from the registry" {
  run "$WORK/repo/deploy.sh" verify knowledge
  [ "$status" -eq 1 ]
  [ "$(head -1 "$WORK/urls")" = "$("$REPO/scripts/links.sh" url knowledge)" ]
}

@test "verify stockade asks for the stockade app root from the registry" {
  run "$WORK/repo/deploy.sh" verify stockade
  [ "$status" -eq 1 ]
  [ "$(head -1 "$WORK/urls")" = "$("$REPO/scripts/links.sh" url stockade)" ]
}

@test "verify shell asks for the shell app root from the registry" {
  run "$WORK/repo/deploy.sh" verify shell
  [ "$status" -eq 1 ]
  [ "$(head -1 "$WORK/urls")" = "$("$REPO/scripts/links.sh" url shell)" ]
}

# An app behind Cloudflare Access (links.json `access: true`) answers an anonymous request with a
# 302 to the Access login, so title, bundle and env cannot be read. The check takes that redirect
# as "up" and asks for nothing else.
gated_curl() {
  cat > "$WORK/bin/curl" <<STUB
#!/bin/sh
for arg in "\$@"; do case "\$arg" in http*) echo "\$arg" >> "$WORK/urls" ;; esac; done
case "\$*" in *redirect_url*) printf '%s %s' "\$GATED_STATUS" "\$GATED_LOCATION" ;; *http_code*) printf 200 ;; *) printf '<title>x</title>' ;; esac
STUB
  chmod +x "$WORK/bin/curl"
}

@test "an Access-gated app passes on a 302 to the Access login" {
  gated_curl
  GATED_STATUS=302 GATED_LOCATION="https://team.cloudflareaccess.com/cdn-cgi/access/login/example.invalid?kid=1" \
    run "$WORK/repo/deploy.sh" verify jobs
  [ "$status" -eq 0 ]
  [[ "$output" == *"behind Access"* ]]
}

@test "an Access-gated app fails on a 302 to somewhere else" {
  gated_curl
  GATED_STATUS=302 GATED_LOCATION="https://example.com/login" run "$WORK/repo/deploy.sh" verify jobs
  [ "$status" -eq 1 ]
  [[ "$output" == *"not the Access login"* ]]
}

@test "an Access-gated app fails on a lookalike host" {
  gated_curl
  GATED_STATUS=302 GATED_LOCATION="https://cloudflareaccess.com.evil.test/x" run "$WORK/repo/deploy.sh" verify jobs
  [ "$status" -eq 1 ]
}

@test "an Access-gated app fails when the origin is down" {
  gated_curl
  GATED_STATUS=522 GATED_LOCATION="" run "$WORK/repo/deploy.sh" verify jobs
  [ "$status" -eq 1 ]
  [[ "$output" == *"HTTP 522"* ]]
}

@test "verify shell checks every gated app and the ungated stockade app is not gated" {
  gated_curl
  GATED_STATUS=302 GATED_LOCATION="https://team.cloudflareaccess.com/x" run "$WORK/repo/deploy.sh" verify shell
  [ "$status" -eq 0 ]
  [ "$(wc -l < "$WORK/urls")" -eq 4 ]
  GATED_STATUS=302 GATED_LOCATION="https://team.cloudflareaccess.com/x" run "$WORK/repo/deploy.sh" verify stockade
  [ "$status" -eq 1 ]
}

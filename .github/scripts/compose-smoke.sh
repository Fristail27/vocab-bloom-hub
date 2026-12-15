#!/usr/bin/env bash
# docker compose smoke test (issue #316): the stack from docker-compose.yml is
# up; check the probes, the public API, the login page, and that the admin
# login over plain http sets a cookie without the `secure` flag (the cookie
# follows the request scheme, so a proxy with TLS gets a secure one).
#
# Needs ADMIN_USERNAME / ADMIN_PASSWORD (read from .env when not exported)
# and curl + openssl + python3 (the PBKDF2 of the login hash). Ports: SERVER_PORT / FRONT_PORT / SITE_PORT (the compose
# defaults 3240 / 3241 / 3242); the website checks run when the `site` profile is on.
set -euo pipefail
# A body piped into grep is read to the end (`grep >/dev/null`, never `grep -q`):
# with pipefail, `grep -q` quitting at the first match makes curl fail with EPIPE
# on a body it has not finished writing — the sitemap check flaked on that

ENV_FILE="${ENV_FILE:-.env}"
# empty when the variable is not in the file: grep's exit status must not stop the script (set -e)
env_value() { { grep -E "^$1=" "$ENV_FILE" 2>/dev/null || true; } | tail -1 | cut -d= -f2-; }
ADMIN_USERNAME="${ADMIN_USERNAME:-$(env_value ADMIN_USERNAME)}"
ADMIN_PASSWORD="${ADMIN_PASSWORD:-$(env_value ADMIN_PASSWORD)}"
SERVER_URL="http://localhost:${SERVER_PORT:-$(env_value SERVER_PORT)}"
FRONT_URL="http://localhost:${FRONT_PORT:-$(env_value FRONT_PORT)}"
SITE_URL="http://localhost:${SITE_PORT:-$(env_value SITE_PORT)}"
SERVER_URL="${SERVER_URL%:}"; FRONT_URL="${FRONT_URL%:}"; SITE_URL="${SITE_URL%:}"
[ "$SERVER_URL" = "http://localhost" ] && SERVER_URL="http://localhost:3240"
[ "$FRONT_URL" = "http://localhost" ] && FRONT_URL="http://localhost:3241"
[ "$SITE_URL" = "http://localhost" ] && SITE_URL="http://localhost:3242"

fail() { echo "::error::$1"; exit 1; }
http_status() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

wait_for() {
  local seconds="$1" what="$2"; shift 2
  local waited=0
  until "$@"; do
    [ "$waited" -ge "$seconds" ] && fail "$what did not happen within ${seconds}s"
    sleep 2; waited=$((waited + 2))
  done
  echo "ok: $what (${waited}s)"
}

# --- probes and the public API
wait_for 120 "readiness ($SERVER_URL/api/ready = 200)" test "$(http_status "$SERVER_URL/api/ready")" = 200
[ "$(curl -sf "$SERVER_URL/api/ready")" = '{"status":"ok"}' ] || fail "unexpected /api/ready body"
curl -sf "$SERVER_URL/api/health" | grep >/dev/null '"status":"ok"' || fail "/api/health is not ok"
[ "$(http_status "$SERVER_URL/api/v1/datasets")" = 200 ] || fail "/api/v1/datasets is not 200"
echo "ok: probes and /api/v1/datasets"

# --- the frontend renders the login page (server-side rendering talks to the API through API_INTERNAL_URL)
wait_for 60 "login page ($FRONT_URL/en/login = 200)" test "$(http_status "$FRONT_URL/en/login")" = 200
[ "$(http_status -L "$FRONT_URL/")" = 200 ] || fail "/ does not reach the login page"

# the security headers every installation must send (issue #479)
has_header() { curl -s -D - -o /dev/null "$1" | grep -i >/dev/null "^$2"; }
has_header "$FRONT_URL/en/login" 'x-frame-options: DENY' || fail "the admin UI does not send X-Frame-Options: DENY"
has_header "$FRONT_URL/en/login" 'x-content-type-options: nosniff' || fail "the admin UI does not send X-Content-Type-Options"
has_header "$SERVER_URL/api/v1/datasets" 'x-content-type-options: nosniff' || fail "the server does not send X-Content-Type-Options"
echo "ok: security headers"

# --- admin login over plain http: a one-time HMAC proof (docs/authentication.md)
# mirrors hashLoginString (apps/server/core/utils/crypto): PBKDF2-SHA256,
# 600k iterations, deterministic per-user salt (issue #344)
pbkdf2() {
  python3 -c 'import hashlib, sys; print(hashlib.pbkdf2_hmac("sha256", sys.argv[1].encode(), sys.argv[2].encode(), 600000).hex())' "$1" "$2"
}
login_hash="$(pbkdf2 "$ADMIN_PASSWORD" "vocab-bloom-hub-login:$ADMIN_USERNAME")"
salt="$(openssl rand -hex 16)"
slot=$(( $(date +%s) / 60 ))
proof="$(printf '%s' "$slot:$salt" | openssl dgst -sha256 -mac HMAC -macopt "key:$login_hash" -r | cut -d' ' -f1)"
headers="$(curl -s -D - -o /dev/null -H 'Content-Type: application/json' \
  -d "{\"hash\":\"$proof\",\"salt\":\"$salt\"}" "$SERVER_URL/api/auth/login")"
echo "$headers" | grep >/dev/null '^HTTP/[0-9.]* 20[01]' || fail "login failed: $(echo "$headers" | head -1)"
cookie="$(echo "$headers" | grep -i '^set-cookie: bearer=' || true)"
[ -n "$cookie" ] || fail "login did not set the bearer cookie"
echo "$cookie" | grep -i >/dev/null 'httponly' || fail "bearer cookie is not HttpOnly"
if echo "$cookie" | grep -i >/dev/null 'secure'; then fail "bearer cookie is Secure over plain http — the login could never work here"; fi
echo "ok: admin login over http sets an HttpOnly, non-secure cookie"

# --- with the cookie, the admin API answers
token="$(echo "$cookie" | sed -E 's/^[Ss]et-[Cc]ookie: bearer=([^;]*).*/\1/')"
[ "$(http_status -H "Cookie: bearer=$token" "$SERVER_URL/api/settings/all")" = 200 ] || fail "admin API refused the cookie"
echo "ok: admin API accepts the cookie"

# --- the same through the frontend origin: without a reverse proxy the browser
# calls /api under the page origin and Next.js forwards it to the server
salt="$(openssl rand -hex 16)"
proof="$(printf '%s' "$slot:$salt" | openssl dgst -sha256 -mac HMAC -macopt "key:$login_hash" -r | cut -d' ' -f1)"
headers="$(curl -s -D - -o /dev/null -H 'Content-Type: application/json' \
  -d "{\"hash\":\"$proof\",\"salt\":\"$salt\"}" "$FRONT_URL/api/auth/login")"
echo "$headers" | grep >/dev/null '^HTTP/[0-9.]* 20[01]' || fail "login through the frontend origin failed: $(echo "$headers" | head -1)"
echo "$headers" | grep -i >/dev/null '^set-cookie: bearer=' || fail "login through the frontend origin set no bearer cookie"
[ "$(http_status -H "Cookie: bearer=$token" "$FRONT_URL/api/en/dictionary/import/status")" = 200 ] || fail "admin API through the frontend origin refused the cookie"
[ "$(http_status "$FRONT_URL/api/v1/datasets")" = 200 ] || fail "/api/v1/datasets through the frontend origin is not 200"
echo "ok: /api on the frontend origin reaches the server"

# --- the website (profile `site`, issue #277): static pages, and the API through its origin
if echo ",$(env_value COMPOSE_PROFILES)," | grep >/dev/null ',site,'; then
  wait_for 60 "website ($SITE_URL/en = 200)" test "$(http_status "$SITE_URL/en")" = 200
  [ "$(http_status "$SITE_URL/en/docs/deployment/docker")" = 200 ] || fail "a documentation page is not 200"
  [ "$(http_status "$SITE_URL/en/api")" = 200 ] || fail "the API reference is not 200"
  [ "$(http_status "$SITE_URL/en/playground")" = 200 ] || fail "the playground is not 200"
  has_header "$SITE_URL/en" 'x-content-type-options: nosniff' || fail "the website does not send X-Content-Type-Options"
  has_header "$SITE_URL/en" 'x-frame-options: SAMEORIGIN' || fail "the website does not send X-Frame-Options"
  [ "$(http_status "$SITE_URL/api/v1/datasets")" = 200 ] || fail "/api/v1/datasets through the site origin is not 200"
  # an empty dictionary: the word index renders, a headword is a clean 404
  [ "$(http_status "$SITE_URL/en/word")" = 200 ] || fail "the word index is not 200"
  [ "$(http_status "$SITE_URL/en/word/run")" = 404 ] || fail "a missing headword is not a 404"
  # the public origin is baked in at build time (NEXT_PUBLIC_SITE_URL → the build
  # argument of apps/site/Dockerfile): when .env names one, the prerendered
  # files must carry it instead of the development default
  PUBLIC_ORIGIN="$(env_value NEXT_PUBLIC_SITE_URL)"
  if [ -n "$PUBLIC_ORIGIN" ]; then
    curl -sf "$SITE_URL/robots.txt" | grep >/dev/null "$PUBLIC_ORIGIN/sitemap.xml" || fail "robots.txt does not name $PUBLIC_ORIGIN"
    curl -sf "$SITE_URL/sitemap.xml" | grep >/dev/null "<loc>$PUBLIC_ORIGIN/" || fail "sitemap.xml does not list $PUBLIC_ORIGIN"
    curl -sf "$SITE_URL/en" | grep >/dev/null "rel=\"canonical\" href=\"$PUBLIC_ORIGIN/en\"" || fail "the canonical link of /en is not under $PUBLIC_ORIGIN"
    curl -sf "$SITE_URL/robots.txt" "$SITE_URL/sitemap.xml" | grep >/dev/null 'localhost:3020' && fail "the development origin leaked into robots.txt / sitemap.xml"
    echo "ok: the website is built for $PUBLIC_ORIGIN"
  fi
  echo "ok: the website renders and reaches the API"
fi

echo "compose smoke test passed"

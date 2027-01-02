#!/bin/bash
# PHONE-PASS — the real app against a pretend database. From the repo root: bash scripts/phone-pass/start.sh [log-dir]
# TURBO=1 is several times quicker but needs a real node_modules folder (it will not follow a symlink out of the repo).
# A script that opens /dashboard or /pos MUST make its browser context with bypassCSP: true. The app's own security header lets a page talk
# to *.supabase.co only, so without it the browser refuses the pretend database, no business loads and the dashboard has nothing to draw.
# BUILT=1 builds the app the way Vercel does and serves that: about 10 minutes to start, light after that, and the truest test. SKIP_BUILD=1 serves the last build.
# No key is set, so nothing can be sent, charged or looked up. Ctrl-C stops both.
# DDL=drafts adds the schema files that are drafted and not applied (scripts/phone-pass/ddl-drafts.mjs); nothing set = as production is today.
# SHOP=big starts it with the 35-person store (scripts/phone-pass/big-shop.mjs) instead of the small cafe.
set -u
L=${1:-$(mktemp -d)}; echo "logs in $L"
node scripts/phone-pass/fake-supabase.mjs ${FAKE_PORT:-54399} > "$L/fake.log" 2>&1 & F=$!
trap 'kill $F 2>/dev/null' EXIT
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:${FAKE_PORT:-54399} NEXT_PUBLIC_SUPABASE_ANON_KEY=stub SUPABASE_SERVICE_ROLE_KEY=stub
export NEXT_PUBLIC_APP_URL=http://127.0.0.1:${APP_PORT:-3199} NEXT_TELEMETRY_DISABLED=1 NODE_OPTIONS=--max-old-space-size=3072 TZ=UTC
export MANAGER_TOKEN_SECRET=phone-pass-stub-secret-0000000000 STAFF_PIN_PEPPER=stub CRON_SECRET=stub KV_REST_API_URL=http://127.0.0.1:${FAKE_PORT:-54399}/__limiter KV_REST_API_TOKEN=stub
# The dev server keeps every compiled page in memory; when it runs out it is started again (the disk cache is kept).
# The pretend shop must never reach the real text service.
export NODE_OPTIONS="${NODE_OPTIONS:-} --require $PWD/scripts/phone-pass/fake-sms.cjs"
if [ -n "${BUILT:-}" ]; then
  if [ -z "${SKIP_BUILD:-}" ]; then BENCH_BUILD=1 NODE_OPTIONS=--max-old-space-size=${ARIA_BUILD_HEAP_MB:-7400} node node_modules/next/dist/bin/next build > "$L/build.log" 2>&1 || { echo "build failed, see $L/build.log"; exit 1; }; fi
  while true; do node node_modules/next/dist/bin/next start -p ${APP_PORT:-3199} -H 127.0.0.1 >> "$L/next.log" 2>&1; echo "restarted $(date +%T)" >> "$L/start.log"; sleep 2; done
fi
while true; do node node_modules/next/dist/bin/next dev ${TURBO:+--turbo} -p ${APP_PORT:-3199} -H 127.0.0.1 >> "$L/next.log" 2>&1; echo "restarted $(date +%T)" >> "$L/start.log"; sleep 2; done

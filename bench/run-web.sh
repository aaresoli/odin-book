#!/usr/bin/env bash
# Page-load benchmark: builds the API and SPA, serves the SPA like nginx does, runs
# bench/web-bench.mjs on a throttled phone profile.
#   bench/run-web.sh <label>
# SAME_ORIGIN=1 builds the SPA with a relative API URL and proxies /api through the static server.
set -euo pipefail
source "$(dirname "$0")/lib.sh"
start_api
if [ "${SAME_ORIGIN:-}" = 1 ]; then API_URL_FOR_SPA=""; export PROXY_API=http://127.0.0.1:3100; else API_URL_FOR_SPA=http://127.0.0.1:3100; fi
(cd "$ROOT/odin-book-frontend" && { [ "${SKIP_WEB_BUILD:-}" = 1 ] || VITE_API_URL="$API_URL_FOR_SPA" VITE_TOKEN=odin_book_token npx vite build >/dev/null; })
node "$ROOT/bench/static-server.mjs" "$ROOT/odin-book-frontend/dist" 4173 >/dev/null & pids+=($!)
sleep 0.5
POST_ID=$(psql_bench "select p.id from \"Post\" p where p.\"parentId\" is null and p.\"deletedAt\" is null order by p.\"replyCount\" desc, p.id limit 1")
POST_HANDLE=$(psql_bench "select u.handler from \"Post\" p join \"User\" u on u.id=p.\"authorId\" where p.id='$POST_ID'")
TOKEN=$(mint_token maya_codes) POST_PATH="/$POST_HANDLE/status/$POST_ID" WEB_URL=http://127.0.0.1:4173 \
  node "$ROOT/bench/web-bench.mjs" "${1:-run}"

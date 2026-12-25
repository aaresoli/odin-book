#!/usr/bin/env bash
# API benchmark: builds and starts the API (see lib.sh), runs bench/api-bench.mjs.
#   bench/run-api.sh <label>            e.g. bench/run-api.sh baseline
#   DB_DELAY=0 bench/run-api.sh local   (no injected DB latency)
set -euo pipefail
source "$(dirname "$0")/lib.sh"
start_api
API_URL=http://127.0.0.1:3100 node "$ROOT/bench/api-bench.mjs" "${1:-run}"

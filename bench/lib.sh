# Shared helpers for the bench runners (sourced).
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export JWT_SECRET=bench-secret-bench-secret-bench-secret-0123456789
export DB_DELAY=${DB_DELAY:-1}
export REDIS_DELAY=${REDIS_DELAY:-0.5}
mkdir -p "$ROOT/bench/.out"
pids=()
cleanup() { kill "${pids[@]}" 2>/dev/null || true; wait 2>/dev/null || true; }
trap cleanup EXIT

# Builds (unless SKIP_BUILD=1) and starts the API on :3100 in production mode, behind latency
# proxies that emulate a datacenter network (DB_DELAY / REDIS_DELAY ms each way).
start_api() {
  (cd "$ROOT/odin-book-backend" && { [ "${SKIP_BUILD:-}" = 1 ] || npm run --silent build; })
  docker exec odin-book-bench-redis redis-cli FLUSHALL >/dev/null
  node "$ROOT/bench/latency-proxy.mjs" 5434 127.0.0.1:5433 "$DB_DELAY" >/dev/null & pids+=($!)
  node "$ROOT/bench/latency-proxy.mjs" 6381 127.0.0.1:6380 "$REDIS_DELAY" >/dev/null & pids+=($!)
  (cd "$ROOT/odin-book-backend" && NODE_ENV=production PORT=3100 TRUST_PROXY=true LOG_LEVEL=${LOG_LEVEL:-info} \
    CLIENT_URL=http://127.0.0.1:4173 \
    DATABASE_URL="postgresql://odin_book:odin_book@127.0.0.1:5434/odin_book_bench${DB_PARAMS:-}" \
    REDIS_URL=redis://127.0.0.1:6381 \
    exec node --import ./dist/odin-book-backend/src/instrument.js dist/odin-book-backend/src/server.js) \
    >"$ROOT/bench/.out/api.log" 2>&1 &
  pids+=($!)
  for _ in $(seq 1 100); do
    curl -sf http://127.0.0.1:3100/health/ready >/dev/null && break
    sleep 0.1
  done
  if ! curl -sf http://127.0.0.1:3100/health/ready >/dev/null; then
    tail -n 20 "$ROOT/bench/.out/api.log" >&2
    return 1
  fi
}

psql_bench() { docker exec odin-book-bench-postgres psql -U odin_book -d odin_book_bench -At -c "$1"; }

# Prints a session JWT for a seeded handle.
mint_token() {
  local row
  row=$(psql_bench "select id||'|'||\"tokenVersion\" from \"User\" where handler='$1'")
  (cd "$ROOT/odin-book-backend" && node -e "
    const jwt=require('jsonwebtoken');const [id,tv]=process.argv[1].split('|');
    console.log(jwt.sign({tv:+tv},process.env.JWT_SECRET,{subject:id,issuer:'odin-book',audience:'odin-book-web',expiresIn:'2h'}))" "$row")
}

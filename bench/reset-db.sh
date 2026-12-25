#!/usr/bin/env bash
# Rebuild the bench database from scratch: migrations, showcase seed, scale dataset.
set -euo pipefail
cd "$(dirname "$0")/../odin-book-backend"
export DATABASE_URL=postgresql://odin_book:odin_book@localhost:5433/odin_book_bench
docker exec odin-book-bench-postgres psql -q -U odin_book -d odin_book_bench -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
npx prisma migrate deploy >/dev/null
npm run --silent db:seed >/dev/null
docker exec -i odin-book-bench-postgres psql -q -U odin_book -d odin_book_bench -v ON_ERROR_STOP=1 < ../bench/scale-seed.sql >/dev/null
docker exec odin-book-bench-postgres psql -q -U odin_book -d odin_book_bench -c 'CREATE EXTENSION IF NOT EXISTS pg_stat_statements;'
docker exec odin-book-bench-postgres psql -U odin_book -d odin_book_bench -c "select relname, n_live_tup from pg_stat_user_tables order by 2 desc"

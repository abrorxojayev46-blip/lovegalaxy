#!/usr/bin/env bash
# Applies every migration in supabase/migrations to a throw-away local Postgres that mimics a fresh
# Supabase database (tests/db/supabase-stub.sql), then runs tests/db/*.test.sql.
# Needs PostgreSQL 15+ server binaries (initdb, pg_ctl) and psql. Touches no real database.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
[ -x "$PGBIN/initdb" ] || { echo "PostgreSQL server binaries not found (set PGBIN)"; exit 1; }

WORK="$(mktemp -d /tmp/lovegalaxy-db.XXXXXX)"
PORT="${PGPORT_TEST:-54329}"
RUN=()
if [ "$(id -u)" = "0" ]; then chown -R postgres "$WORK"; RUN=(runuser -u postgres --); fi

cleanup() { "${RUN[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT

"${RUN[@]}" "$PGBIN/initdb" -D "$WORK/data" -U postgres --auth=trust >/dev/null
"${RUN[@]}" "$PGBIN/pg_ctl" -D "$WORK/data" -o "-p $PORT -k $WORK -c listen_addresses=''" -l "$WORK/log" -w start >/dev/null

PSQL=(psql -X -q -v ON_ERROR_STOP=1 -h "$WORK" -p "$PORT" -U postgres -d postgres)

"${PSQL[@]}" -f "$ROOT/tests/db/supabase-stub.sql"
for m in "$ROOT"/supabase/migrations/*.sql; do
  echo "migrate  $(basename "$m")"
  "${PSQL[@]}" -f "$m"
done
for t in "$ROOT"/tests/db/*.test.sql; do
  echo "test     $(basename "$t")"
  "${PSQL[@]}" -t -A -f "$t" 2>&1 | grep -v "^$" | sed -e 's/^psql:[^ ]* NOTICE:  /  /'
done

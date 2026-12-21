#!/usr/bin/env bash
# Use in a clean checkout of either revision. Reads only from an isolated local test database.
set -euo pipefail
umask 077
root=$(git rev-parse --show-toplevel)
here=$(cd "$(dirname "$(realpath "$0")")" && pwd)
cd "$root/apps/api"
out=$(mktemp -d)
echo "Results: $out"
pw=$(openssl rand -hex 24)
id=$(docker run -d --rm --tmpfs /var/lib/postgresql/data:rw,size=4400m \
  --cpus 1.5 --memory 5500m -p 127.0.0.1::5432 -e POSTGRES_PASSWORD="$pw" \
  postgres:17-alpine@sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32 \
  -c max_connections=60 -c shared_buffers=128MB -c work_mem=4MB -c shared_preload_libraries=pg_stat_statements)
trap 'docker stop -t 3 "$id" >/dev/null' EXIT
for _ in {1..45}; do
  if docker exec "$id" pg_isready -h 127.0.0.1 -U postgres -q; then break; fi
  sleep 1
done
sql() { docker exec -i "$id" psql -XqAt -U postgres -vON_ERROR_STOP=1; }
port=$(docker inspect --format '{{(index (index .NetworkSettings.Ports "5432/tcp") 0).HostPort}}' "$id")
[[ $port =~ ^[0-9]+$ ]]
export DATABASE_URL="postgresql://postgres:$pw@127.0.0.1:$port/postgres"
unset DATABASE_URL_FILE
pnpm exec prisma migrate deploy >"$out/migrations"
lo=1
for hi in 0 1000 10000 50000 100000; do
  if (( hi )); then
    sql >"$out/$hi.load" <<SQL
INSERT INTO "User"(id,"updatedAt") SELECT 'u'||i,now() FROM generate_series($lo,$hi)i;
INSERT INTO "Subscription"(id,"userId",revision,"nextBoundaryAt") SELECT 's'||i,'u'||i,1,now()+interval '3 days' FROM generate_series($lo,$hi)i;
INSERT INTO "DesiredAssignment"(id,"subscriptionId",revision,enabled,reason,"createdAt") SELECT 'd'||i,'s'||i,1,false,'PERIOD_BOUNDARY',now() FROM generate_series($lo,$hi)i;
explain(analyze,buffers,wal,timing off) INSERT INTO "FulfillmentJob"(id,"assignmentId",status,"nextAttemptAt") SELECT 'j'||i,'d'||i,'CONFIRMED',now()+interval '1 day' FROM generate_series($lo,$hi)i;
explain(analyze,buffers,wal,timing off) INSERT INTO "NotificationOutbox"(id,payload,"expiresAt","dueAt") SELECT 'm'||i,repeat('x',512),now()+interval '1 day',now()+interval '1 hour' FROM generate_series($lo,$hi)i;
ANALYZE;
SQL
  fi
  lo=$((hi + 1))
  docker exec "$id" cat /sys/fs/cgroup/cpu.stat >"$out/$hi.before"
  env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test REMNAWAVE_ENABLED=false DATABASE_URL="$DATABASE_URL" \
    COOKIE_SECRET="$(openssl rand -hex 24)" JWT_SECRET="$(openssl rand -hex 24)" CYCLES="${CYCLES:-40}" \
    node --require tsx/cjs <"$here/probe.cjs" >"$out/$hi.jsonl"
  docker exec "$id" cat /sys/fs/cgroup/cpu.stat >"$out/$hi.after"
done
# Measure deadline lag on local publications after all read-path samples.
env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test REMNAWAVE_ENABLED=false DATABASE_URL="$DATABASE_URL" \
  COOKIE_SECRET="$(openssl rand -hex 24)" JWT_SECRET="$(openssl rand -hex 24)" DEADLINES=1 \
  node --require tsx/cjs <"$here/probe.cjs" >"$out/deadlines.json"

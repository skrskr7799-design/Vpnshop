#!/usr/bin/env bash
# Use in a clean checkout of either revision. Reads only from an isolated local test database.
set -euo pipefail
umask 077
mode=${1:-hot}
profile=${2:-quick}
case "$mode" in history|isolation|upgrade|api|waits|idle|connections|scale|stack|physical|capacity|growth|ten|integrated|smtp|restart|live|mail-review|scheduling|hot|paused|mixed|observations|wal|pool|memory|heartbeat|recovery) ;; *) exit 2 ;; esac
case "$profile" in quick|full) ;; *) exit 2 ;; esac
root=$(git rev-parse --show-toplevel)
here=$(cd "$(dirname "$(realpath "$0")")" && pwd)
cd "$root/apps/api"
out=$(mktemp -d)
echo "Results: $out"
pw=$(openssl rand -hex 24)
launch=()
mounts=()
if [[ $mode == physical ]]; then
  mounts=(--tmpfs /lab:rw,size=3300m,mode=1777)
  launch=(-c summarize_wal=on -c archive_mode=on -c 'archive_command=mkdir -p /lab/archive && cp %p /lab/archive/%f')
fi
volume=4400
if [[ $mode == ten ]]; then volume=5200; launch=(-c max_wal_size=128MB); fi
if [[ $mode == restart ]]; then
  # Keep tmpfs mounted across one clean postmaster restart.
  launch=(sh -c 'docker-entrypoint.sh postgres "$@" & wait "$!"; sleep 5; exec docker-entrypoint.sh postgres "$@"' lab)
fi
id=$(docker run -d --rm "${mounts[@]}" --tmpfs /var/lib/postgresql/data:rw,size=${volume}m \
  --cpus 1.5 --memory 5500m -p 127.0.0.1::5432 -e POSTGRES_PASSWORD="$pw" \
  postgres:17-alpine@sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32 \
  "${launch[@]}" -c max_connections=60 -c shared_buffers=128MB -c work_mem=4MB -c shared_preload_libraries=pg_stat_statements)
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
lab=(env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test REMNAWAVE_ENABLED=false DATABASE_URL="$DATABASE_URL"
  COOKIE_SECRET="$(openssl rand -hex 24)" JWT_SECRET="$(openssl rand -hex 24)" PROFILE="$profile")
probe() { "${lab[@]}" "$@" node --require tsx/cjs <"$here/probe.cjs"; }
seed() {
  local lo=$1 hi=$2
  sql <<SQL
INSERT INTO "User"(id,"updatedAt") SELECT 'u'||i,now() FROM generate_series($lo,$hi)i;
INSERT INTO "Subscription"(id,"userId",revision,"nextBoundaryAt") SELECT 's'||i,'u'||i,1,now()+interval '3 days' FROM generate_series($lo,$hi)i;
INSERT INTO "DesiredAssignment"(id,"subscriptionId",revision,enabled,reason,"createdAt") SELECT 'd'||i,'s'||i,1,false,'PERIOD_BOUNDARY',now() FROM generate_series($lo,$hi)i;
explain(analyze,buffers,wal,timing off) INSERT INTO "FulfillmentJob"(id,"assignmentId",status,"nextAttemptAt") SELECT 'j'||i,'d'||i,'CONFIRMED',now()+interval '1 day' FROM generate_series($lo,$hi)i;
explain(analyze,buffers,wal,timing off) INSERT INTO "NotificationOutbox"(id,payload,"expiresAt","dueAt") SELECT 'm'||i,repeat('x',512),now()+interval '1 day',now()+interval '1 hour' FROM generate_series($lo,$hi)i;
ANALYZE;
SQL
}
size=1000
[[ $profile == full ]] && size=50000
case "$mode" in
  ten) source "$here/observations.sh" ;;
  history|isolation|upgrade|api|waits|idle|connections|scale|physical|stack|capacity|growth)
    for role in public admin worker billing notifications backup monitor; do
      echo "CREATE ROLE mzt_$role" | sql
    done
    sql < "$root/ops/db/grants.sql"
    case "$mode" in
      history|isolation|upgrade|api|waits|idle|connections|scale|capacity|physical) source "$here/$mode.sh" ;;
      growth) source "$here/integrated.sh" ;;
      stack)
        source "$here/growth.sh"
        seed_growth
        "${lab[@]}" DATABASE_URL="postgresql://mzt_monitor:$pw@127.0.0.1:$port/postgres" \
          python3 "$here/stack.py" "$id" "$out" "$profile" >"$out/stack.jsonl" ;;
    esac ;;
  integrated) source "$here/integrated.sh" ;;
  smtp|live|mail-review|scheduling)
    sql <<SQL
INSERT INTO "User"(id,"updatedAt") SELECT gen_random_uuid(),now() FROM generate_series(1,110);
INSERT INTO "Subscription"(id,"userId",revision,"nextBoundaryAt") SELECT id,id,1,now()+interval '3 days' FROM "User";
INSERT INTO "DesiredAssignment"(id,"subscriptionId",revision,enabled,reason,"createdAt") SELECT id,id,1,false,'PERIOD_BOUNDARY',now() FROM "Subscription";
INSERT INTO "FulfillmentJob"(id,"assignmentId",status,"completedAt","nextAttemptAt") SELECT id,id,'CONFIRMED',now(),now()+interval '1 day' FROM "DesiredAssignment";
SQL
    echo "CREATE TABLE rm01_disposable (id int)" | sql
    if [[ $mode == live ]]; then
      sql <<SQL
INSERT INTO "PanelBinding"("subscriptionId","panelInstance",origin,username,marker,"confirmedRevision","confirmedAt")
SELECT id,'lab','https://lab.invalid','stg_'||replace(id,'-',''),'vpnshop:lab:'||id,1,now() FROM "Subscription";
SQL
      base=0e0ce318df270def50885047888a9c466c83f136
      reviewed=76e558a1c47950e76ad095b6c7da92732e7017a9
      for tag in base reviewed; do
        mkdir "$out/$tag"
        git -C "$root" archive "${!tag}:apps/api" src package.json | tar -x -C "$out/$tag"
        ln -s "$PWD/node_modules" "$out/$tag/node_modules"
      done
      for round in 1 2 3; do
        order=(base reviewed candidate)
        if [[ $round == 2 ]]; then order=(reviewed candidate base); fi
        if [[ $round == 3 ]]; then order=(candidate base reviewed); fi
        for tag in "${order[@]}"; do
          (if [[ $tag != candidate ]]; then cd "$out/$tag"; fi
           "${lab[@]}" TAG="$tag" ROUND="$round" node --require tsx/cjs <"$here/live.cjs") | tee -a "$out/live.jsonl"
        done
        if [[ $profile == quick ]]; then break; fi
      done
      exit 0
    fi
    if [[ $mode == smtp ]]; then lab+=(PACED=1 LARGE_ONLY="${LARGE_ONLY:-}"); mode=mail-review; fi
    "${lab[@]}" MAIL_QUEUE_KEY="$(openssl rand -base64 32)" node --require tsx/cjs <"$here/$mode.cjs" | tee "$out/timing.jsonl" ;;
  hot)
    lo=1
    sizes=(0 1000)
    if [[ $profile == full ]]; then sizes+=(10000 50000 100000); fi
    for hi in "${sizes[@]}"; do
      if (( hi )); then seed "$lo" "$hi" >"$out/$hi.load"; fi
      lo=$((hi + 1))
      docker exec "$id" cat /sys/fs/cgroup/cpu.stat >"$out/$hi.before"
      probe CYCLES="${CYCLES:-40}" >"$out/$hi.jsonl"
      docker exec "$id" cat /sys/fs/cgroup/cpu.stat >"$out/$hi.after"
    done ;;
  memory)
    seed 1 "$size" >"$out/seed.log"
    for tag in base approved; do
      rev=d0ccd13f77d123083b11ca2e39964e2aa98f39f9
      if [[ $tag == approved ]]; then rev=86e150391fa4b54b1a00e46ac8aa9e1979ea1681; fi
      mkdir "$out/$tag"
      git -C "$root" archive "$rev:apps/api" src package.json | tar -x -C "$out/$tag"
      ln -s "$PWD/node_modules" "$out/$tag/node_modules"
    done
    rounds=1
    if [[ $profile == full ]]; then rounds=3; fi
    for ((i=1;i<=rounds;i++)); do
      order=(base approved candidate)
      if (( i == 2 )); then order=(approved candidate base); fi
      if (( i == 3 )); then order=(candidate base approved); fi
      for tag in "${order[@]}"; do
        (if [[ $tag != candidate ]]; then cd "$out/$tag"; fi
         "${lab[@]}" node --require tsx/cjs <"$here/memory.cjs") >"$out/$tag-$i.jsonl"
      done
    done ;;
  observations) source "$here/observations.sh" ;;
  heartbeat) source "$here/heartbeat.sh" ;;
  wal)
    seed 1 "$size" >"$out/writes.log"
    echo "SELECT indexrelname,pg_relation_size(indexrelid) FROM pg_stat_user_indexes ORDER BY 1" | sql >"$out/indexes"
    ;;
  mixed|pool)
    if [[ $mode == mixed ]]; then
      seed 1 "$size" >"$out/seed.log"
      echo "CREATE TABLE rm01_disposable (id int)" | sql
    fi
    "${lab[@]}" MODE="$mode" node --require tsx/cjs <"$here/queues.cjs" >"$out/$mode.jsonl" ;;
  restart)
    echo "CREATE TABLE rm01_disposable (id int)" | sql
    "${lab[@]}" RESTART="$out" node --require tsx/cjs <"$here/paused.cjs" >"$out/restart.jsonl" &
    consumer=$!
    for _ in {1..60}; do
      if [[ -e $out/ready ]]; then break; fi
      sleep 1
    done
    test -e "$out/ready"
    docker exec -u postgres "$id" pg_ctl -D /var/lib/postgresql/data -m fast -w stop
    wait "$consumer" ;;
  paused) echo "CREATE TABLE rm01_disposable (id int)" | sql; "${lab[@]}" node --require tsx/cjs <"$here/paused.cjs" >"$out/paused.jsonl" ;;
  recovery) probe DEADLINES=1 >"$out/deadlines.json" ;;
esac

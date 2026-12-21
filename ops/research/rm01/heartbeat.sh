# Use the actual worker, a local port and a lock spanning two timer periods.
port=$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
"${lab[@]}" WORKER_HEALTH_PORT="$port" node --import tsx src/worker.ts >"$out/worker.log" 2>&1 &
worker_pid=$!
trap 'kill -TERM "$worker_pid" 2>/dev/null || true; docker stop -t 3 "$id" >/dev/null' EXIT
for _ in {1..30}; do
  if curl -fs "http://127.0.0.1:$port/ready" >"$out/ready"; then break; fi
  sleep 1
done
grep -q '"ready":true' "$out/ready"
sql >"$out/waiters" <<'SQL'
BEGIN;
LOCK TABLE "WorkerHeartbeat" IN ACCESS EXCLUSIVE MODE;
SELECT pg_sleep(32);
SELECT count(*) FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE '%WorkerHeartbeat%';
COMMIT;
SQL
kill -TERM "$worker_pid"
wait "$worker_pid"
trap 'docker stop -t 3 "$id" >/dev/null' EXIT
echo 'SELECT ready FROM "WorkerHeartbeat" ORDER BY "observedAt" DESC LIMIT 1' | sql >"$out/final"
grep -qx f "$out/final"

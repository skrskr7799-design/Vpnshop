"""Generate psql input only for the seeded smoke DB, or validate and summarize its JSON stream."""
import json
from pathlib import Path
import statistics
import sys

repeats = 20
names = ["view", "clock", "upsert", "empty-prune", "stale-prune"]


def explain(query):
    print("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)", query + ";")


def generate():
    print("""BEGIN;
SET LOCAL ROLE mzt_monitor;
DO $$ DECLARE m record; BEGIN
  IF current_user <> 'mzt_monitor' OR has_table_privilege('"Payment"', 'SELECT')
    OR has_table_privilege('"FulfillmentJob"', 'SELECT') THEN RAISE EXCEPTION 'monitor grants'; END IF;
  SELECT * INTO STRICT m FROM mzt_operational_metrics;
  IF (m.queue_depth,m.payment_backlog,m.unallocated_captures,m.panel_drift)
    IS DISTINCT FROM (5000::bigint,500::bigint,250::bigint,50::bigint)
    OR NOT (m.oldest_ready_seconds >= 300 AND m.oldest_ready_seconds < 3600)
    THEN RAISE EXCEPTION 'metric regression'; END IF;
END $$;""")
    for _ in range(repeats):
        explain("SELECT * FROM mzt_operational_metrics")
    print("RESET ROLE; SET LOCAL ROLE mzt_worker;")
    source = Path("apps/api/src/modules/fulfillment/worker-heartbeat.ts").read_text()
    upsert, = [s for s in source.split("`")[1::2] if 'INSERT INTO "WorkerHeartbeat"' in s]
    upsert = upsert.replace("${heartbeatId}", "'rte7-test'").replace("${ready}", "true")
    upsert = upsert.replace("${observedAt}", ":'stamp'::timestamp")
    for _ in range(repeats):
        explain("SELECT clock_timestamp() AT TIME ZONE 'UTC' AS now")
        # Separate successive indexed timestamps, outside the timed statements.
        print(r"""DO $$ BEGIN PERFORM pg_sleep(0.002); END $$;
SELECT date_trunc('milliseconds',clock_timestamp() AT TIME ZONE 'UTC') AS stamp \gset""")
        explain(upsert)
        print(r"""SELECT "observedAt" - interval '24 hours' AS cutoff
          FROM "WorkerHeartbeat" WHERE id='rte7-test' \gset""")
        # Same strict cutoff and role, no ORM/network timing in these plans.
        prune = """DELETE FROM "WorkerHeartbeat" WHERE "observedAt" < :'cutoff'::timestamp"""
        explain(prune)
        print("""INSERT INTO "WorkerHeartbeat"(id,"observedAt",ready)
          SELECT 'rte7-test-'||i,:'cutoff'::timestamp - interval '1 day',false FROM generate_series(1,8) i;""")
        explain(prune)
        print("""DO $$ BEGIN IF EXISTS (SELECT 1 FROM "WorkerHeartbeat" WHERE id LIKE 'rte7-test-%')
          THEN RAISE EXCEPTION 'prune failed'; END IF; END $$;""")
    print("ROLLBACK;")


def report(path):
    data = Path(path).read_text().strip()
    records = {key: [] for key in names}
    for name in names[:1]*repeats + names[1:]*repeats:
        (row,), end = json.JSONDecoder().raw_decode(data)
        records[name].append(row)
        data = data[end:].lstrip()
    assert not data
    for name, rows in records.items():
        plans = [r["Plan"] for r in rows]
        med = statistics.median
        values = [med(r["Execution Time"] for r in rows)]
        values.extend(med(p[k] for p in plans) for k in ("Shared Hit Blocks", "Shared Read Blocks", "Temp Written Blocks"))
        print(f"::notice title={name} execution ms, hits, reads, temp::{values}")


if sys.argv[1] == "generate":
    generate()
else:
    report(sys.argv[1])

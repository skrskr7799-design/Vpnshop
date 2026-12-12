"""Isolated RTE-06 experiment. No ambient database or production secrets."""
import argparse
import base64
import json
import math
import os
from pathlib import Path
import secrets
import subprocess as sp
import tempfile
import time
import urllib.request

import psycopg

parser = argparse.ArgumentParser()
parser.add_argument("scenario", choices=["idle", "rare", "busy", "scheduled", "backlog"])
parser.add_argument("variant", choices=["baseline", "candidate"])
parser.add_argument("output", type=Path)
parser.add_argument("--smoke", action="store_true", help="local functional check only, no resource claims")
args = parser.parse_args()
root = Path.cwd()
cg = Path("/sys/fs/cgroup")
duration = 25 if args.smoke else 900
password = secrets.token_hex(20)
services = {"worker": 3002, "billing": 3003, "notifications": 3004}
processes = []
candidate = args.variant == "candidate"
args.output.mkdir(exist_ok=True)
if not args.smoke:
    assert (cg / "cpu.max").read_text().strip() == "200000 100000"
    assert int((cg / "memory.max").read_text()) == 4 * 1024**3


def pgctl(*params):
    sp.run(["pg_ctl", "-D", str(data), "-l", str(data / "server.log"), *params], check=True)


def setup(db):
    for role in ["admin", "public", "backup", "monitor", *services]:
        db.execute(f"CREATE ROLE mzt_{role} LOGIN PASSWORD '{password}'")
    db.execute("CREATE EXTENSION pg_stat_statements")
    db.execute('CREATE TABLE "_prisma_migrations" (migration_name text,finished_at timestamptz,rolled_back_at timestamptz)')
    for sql in sorted(root.glob("apps/api/prisma/migrations/*/migration.sql")):
        sp.run(["psql", "-Xq", "-v", "ON_ERROR_STOP=1", "-d", url, "-f", str(sql)], check=True)
        db.execute('INSERT INTO "_prisma_migrations" VALUES (%s,now(),NULL)', (sql.parent.name,))
    sp.run(["psql", "-Xq", "-v", "ON_ERROR_STOP=1", "-d", url, "-f", "ops/db/grants.sql"], check=True)
    db.execute("""INSERT INTO "User"(id,role,"updatedAt") VALUES ('owner','OWNER',now());
      INSERT INTO "StaffCredential"("userId",username,"passwordHash") VALUES ('owner','fixture','unused');
      CREATE TEMP TABLE written(id text, batch int, writer xid);""")
    for service in services:
        env = dict(PATH=os.environ["PATH"], NODE_ENV="production", MZT_PROCESS=service,
                   DATABASE_URL=f"postgresql://mzt_{service}:{password}@127.0.0.1:54392/postgres",
                   REMNAWAVE_ENABLED="false", BILLING_MODE="disabled")
        if service == "notifications":
            env.update(SMTP_URL="smtps://127.0.0.1:1", MAIL_QUEUE_KEY=base64.b64encode(os.urandom(32)).decode())
        if args.smoke:
            env["PRISMA_QUERY_ENGINE_LIBRARY"] = os.environ["PRISMA_QUERY_ENGINE_LIBRARY"]
        processes.append(sp.Popen(["node", f"dist/{service}.js"], cwd="apps/api" if args.smoke else "/app", env=env))
    await_ready()


def ready(service):
    with urllib.request.urlopen(f"http://127.0.0.1:{services[service]}/ready", timeout=4) as reply:
        result = json.load(reply)
        return service == "billing" or not candidate or result["listener"] == "listening"


def await_ready():
    unavailable = set(services)
    for _ in range(60):
        assert all(p.poll() is None for p in processes)
        unavailable = set()
        for name in services:
            try:
                if not ready(name):
                    unavailable.add(name)
            except OSError:
                unavailable.add(name)
        if not unavailable:
            return
        time.sleep(.25)
    print("::error title=Readiness deadline::Unavailable services " + ",".join(sorted(unavailable)), flush=True)
    raise RuntimeError("runtime failed to recover " + ",".join(sorted(unavailable)))


def enqueue(db, batch, size, delay):
    with db.transaction():
        db.execute("""INSERT INTO "Plan"(id,code,name,"deviceLimit")
                   SELECT %s || i, %s || i, 'Fixture', 5 FROM generate_series(1,%s) i""",
                   (f"p{batch}-", f"p{batch}-", size))
        db.execute("""WITH added AS (
          INSERT INTO "OfferPublication"(id,"planId","planRevision","actorId",name,"deviceLimit",
          "durationMonths",currency,"amountMinor","dueAt")
          SELECT id,id,0,'owner',name,5,1,'RUB',15000,clock_timestamp()+%s * interval '1 ms'
          FROM "Plan" WHERE id LIKE %s RETURNING id,xmin)
          INSERT INTO written SELECT id,%s,xmin FROM added""", (delay, f"p{batch}-%", batch))
        if candidate:
            db.execute("SELECT pg_notify('mzt_worker_wake','p')")


def cpu():
    return {k: int(v) for k, v in (line.split() for line in (cg / "cpu.stat").read_text().splitlines())}


def dist(values):
    values = sorted(values)
    if not values:
        return {}
    return dict(mean=sum(values)/len(values), p95=values[math.ceil(len(values)*.95)-1],
                p99=values[math.ceil(len(values)*.99)-1], maximum=values[-1])


def measure(db):
    scenario = args.scenario
    period, size, delay = {"idle": (1, 0, 0), "rare": (7.1, 1, 0), "busy": (.4, 1, 0),
                           "scheduled": (.55, 1, 1700), "backlog": (45, 100, 0)}[scenario]
    if args.smoke:
        period, size, delay = 4, 5, 1500
    db.execute("SELECT pg_stat_statements_reset()")
    samples = []
    previous = initial = cpu()
    start = last = time.monotonic()
    batch = probe = 0
    while last - start < duration:
        now = time.monotonic() - start
        if size and now >= batch * period and batch * period < duration - (5 if args.smoke else 10):
            enqueue(db, batch, size, delay)
            batch += 1
        if now >= probe * 5:
            for name in services:
                if args.smoke:
                    assert ready(name)
                else:
                    sp.run(["mzt-probe", name], check=True)
            probe += 1
        time.sleep(max(0, last + .1 - time.monotonic()))
        current = cpu()
        end = time.monotonic()
        samples.append(dict(t=end-start, cpu=(current["usage_usec"]-previous["usage_usec"])/(end-last)/10000,
                            memory=int((cg / "memory.current").read_text()), throttled=current["throttled_usec"]))
        previous, last = current, end
    wall = last-start
    calls = db.execute("""SELECT coalesce(r.rolname,'other'),sum(calls)::int FROM pg_stat_statements s
                          LEFT JOIN pg_roles r ON r.oid=s.userid GROUP BY 1""").fetchall()
    connections = db.execute("""SELECT usename, count(*)::int FROM pg_stat_activity
      WHERE usename LIKE 'mzt_%' GROUP BY 1""").fetchall()
    rows = db.execute("""SELECT batch, status, extract(epoch FROM ("finishedAt"-"dueAt"))*1000::float,
      extract(epoch FROM (pg_xact_commit_timestamp(p.xmin)-pg_xact_commit_timestamp(writer)))*1000::float
      FROM written JOIN "OfferPublication" p USING(id) ORDER BY batch,id""").fetchall()
    assert len(rows) == batch * size and all(r[1] == "PUBLISHED" and r[2] >= 0 and r[3] >= 0 for r in rows)
    assert db.execute('SELECT count(*) FROM "OfferVersion"').fetchone()[0] == len(rows)
    result = dict(scenario=scenario, variant=args.variant, smoke=args.smoke, seconds=wall, jobs=len(rows),
                  throughput=len(rows)/wall, sql=dict(calls), connections=dict(connections),
                  cpu=dist([s["cpu"] for s in samples]), cpuSeconds=(current["usage_usec"]-initial["usage_usec"])/1e6,
                  memoryMiB=dist([s["memory"]/2**20 for s in samples]),
                  throttleUs=current["throttled_usec"]-initial["throttled_usec"],
                  lagMs=dist([r[2] for r in rows]), commitMs=dist([r[3] for r in rows]),
                  drainMs=dist([max(r[3] for r in rows if r[0] == i) for i in range(batch)]))
    print(json.dumps(result), flush=True)
    for name, obj in [("summary", result), ("jobs", rows), ("samples", samples)]:
        (args.output / f"{name}.json").write_text(json.dumps(obj)+"\n")


def faults(db):
    if candidate:
        listeners = """SELECT pid FROM pg_stat_activity WHERE
                       application_name IN ('mzt_worker_wake','mzt_mail_wake')"""
        before = {row[0] for row in db.execute(listeners)}
        assert len(before) == 2
        for pid in before:
            assert db.execute("SELECT pg_terminate_backend(%s, 2000)", (pid,)).fetchone() == (True,)
        await_ready()
        after = {row[0] for row in db.execute(listeners)}
        assert len(after) == 2 and before.isdisjoint(after)
    pgctl("stop", "-m", "fast")
    for service in services:
        try:
            ready(service)
        except urllib.error.HTTPError as error:
            assert error.code == 503
        else:
            raise AssertionError("ready without PostgreSQL")
    pgctl("start")
    await_ready()
    with psycopg.connect(url, autocommit=True) as restored:
        restored.execute("CREATE TEMP TABLE written(id text,batch int,writer xid)")
        enqueue(restored, 99999, 1, 0)
        time.sleep(4)
        assert restored.execute("""SELECT status FROM "OfferPublication" WHERE id='p99999-1'""").fetchone() == ("PUBLISHED",)


with tempfile.TemporaryDirectory() as directory:
    data = Path(directory) / "pg"
    url = "postgresql://postgres@127.0.0.1:54392/postgres"
    # No trust authentication, including for optional local smoke tests.
    pwfile = Path(directory) / "pg-password"
    os.environ["PGPASSWORD"] = secrets.token_hex(24)
    pwfile.write_text(os.environ["PGPASSWORD"])
    sp.run(["initdb", "-D", str(data), "-U", "postgres", "--locale=C", "-E", "UTF8",
            "-A", "scram-sha-256", "--pwfile", str(pwfile)], check=True)
    pwfile.unlink()
    with (data / "postgresql.conf").open("a") as conf:
        conf.write(f"\nport=54392\nlisten_addresses='127.0.0.1'\nunix_socket_directories='{directory}'\n"
                   "shared_preload_libraries='pg_stat_statements'\ntrack_commit_timestamp=on\ntimezone='UTC'\n")
    pgctl("start")
    try:
        with psycopg.connect(url, autocommit=True) as admin:
            setup(admin)
            measure(admin)
            try:
                faults(admin)
            except Exception as exc:
                (args.output / "failure.json").write_text(json.dumps(dict(phase="faults", error=type(exc).__name__)))
                raise
        for process in processes:
            process.terminate()
        for process in processes:
            assert process.wait(timeout=60) == 0
        (args.output / "faults.json").write_text(json.dumps(dict(restart=True, shutdown=True, disconnect=candidate)))
    finally:
        for process in processes:
            if process.poll() is None:
                process.kill()
                process.wait()
        if (data / "postmaster.pid").exists():
            pgctl("stop", "-m", "fast")

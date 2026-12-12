"""Disposable Unix-socket-only scheduling experiment. Requires Python 3.11+."""
import argparse
import asyncio
from collections import Counter
from contextlib import AsyncExitStack, asynccontextmanager, suppress
import csv
import json
import os
from pathlib import Path
import random
import shutil
import subprocess
import tempfile
import time

import psycopg
import redis.asyncio as redis
from redis.exceptions import RedisError

MODES = ("fixed", "adaptive", "postgres", "redis")
SCENARIOS = ("idle", "rare", "busy", "scheduled", "backlog")
CHANNEL = "rte05_signal"
RECOVERY_SCAN = 3.0
BATCH = 50
SQL_DOWN = (psycopg.Error, OSError)
DDL = """
CREATE TABLE job (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_xid xid NOT NULL DEFAULT pg_current_xact_id()::xid,
  due_at timestamptz NOT NULL,
  started_at timestamptz,
  worker text
);
CREATE INDEX job_due ON job(due_at,id) WHERE started_at IS NULL;
CREATE TABLE receipt (job_id bigint PRIMARY KEY REFERENCES job, accepted_at timestamptz NOT NULL);
"""
CLAIM = """
WITH scheduled AS (
  SELECT id FROM job WHERE started_at IS NULL AND due_at <= clock_timestamp()
  ORDER BY due_at,id LIMIT %s FOR UPDATE SKIP LOCKED
), claimed AS (
  UPDATE job SET started_at=clock_timestamp(), worker=%s FROM scheduled
  WHERE job.id=scheduled.id RETURNING job.id,job.started_at
)
INSERT INTO receipt SELECT id,started_at FROM claimed RETURNING job_id
"""
MEASURED = """
SELECT id, extract(epoch FROM pg_xact_commit_timestamp(created_xid))*1000,
       extract(epoch FROM due_at)*1000, extract(epoch FROM started_at)*1000, worker
FROM job WHERE started_at IS NOT NULL ORDER BY id
"""


def invoke(args, log=None):
    return subprocess.run(args, check=True, text=True, stdout=log or subprocess.PIPE,
                          stderr=subprocess.STDOUT, timeout=45).stdout


class Host:
    def __init__(self, directory, pg_bin):
        self.path = directory
        self.pg_bin = pg_bin
        self.socket = directory / "redis.sock"
        self.dsn = f"host={directory} port=55432 user=postgres dbname=postgres connect_timeout=2 options='-c statement_timeout=1500'"
        self.redis_proc = None
        self.pg = False

    async def pg_start(self):
        await asyncio.to_thread(invoke, [self.pg_bin / "pg_ctl", "-D", self.path / "data",
                                        "-l", self.path / "postgres.log", "-w", "start"])
        self.pg = True

    async def pg_stop(self):
        if self.pg:
            await asyncio.to_thread(invoke, [self.pg_bin / "pg_ctl", "-D", self.path / "data",
                                            "-m", "immediate", "-w", "stop"])
            self.pg = False

    async def initialize(self):
        await asyncio.to_thread(invoke, [self.pg_bin / "initdb", "-D", self.path / "data", "-A", "trust",
                                        "-U", "postgres", "--no-locale", "-E", "UTF8"])
        with (self.path / "data/postgresql.conf").open("a") as conf:
            conf.write(f"\nlisten_addresses=''\nport=55432\nunix_socket_directories='{self.path}'\n"
                       "track_commit_timestamp=on\nmax_connections=20\nshared_buffers=64MB\n"
                       "timezone='UTC'\n")
        await self.pg_start()
        async with await psycopg.AsyncConnection.connect(self.dsn, autocommit=True) as conn:
            await conn.execute(DDL)

    async def redis_start(self):
        if self.redis_proc:
            raise RuntimeError("Redis already started")
        binary = shutil.which("redis-server")
        if not binary:
            raise RuntimeError("redis-server required for the Redis comparison")
        self.socket.unlink(missing_ok=True)
        with (self.path / "redis.log").open("ab") as log:
            self.redis_proc = await asyncio.create_subprocess_exec(
                binary, "--port", "0", "--unixsocket", str(self.socket), "--unixsocketperm", "700",
                "--save", "", "--appendonly", "no", "--dir", str(self.path), stdout=log, stderr=log)
        async with self.redis_client() as client:
            until = time.monotonic() + 5
            while True:
                try:
                    await client.ping()
                    return
                except RedisError:
                    if time.monotonic() >= until or self.redis_proc.returncode is not None:
                        raise
                    await asyncio.sleep(.05)

    async def redis_stop(self):
        if self.redis_proc:
            if self.redis_proc.returncode is None:
                self.redis_proc.terminate()
                await asyncio.wait_for(self.redis_proc.wait(), timeout=5)
            self.redis_proc = None

    def redis_client(self):
        return redis.Redis(unix_socket_path=str(self.socket), socket_connect_timeout=.5)

    def postgres_pid(self):
        try:
            return int((self.path / "data/postmaster.pid").read_text().splitlines()[0])
        except (OSError, IndexError):
            return 0


class Lab:
    def __init__(self, host, mode):
        self.host = host
        self.mode = mode
        self.queries = Counter()
        self.signals = Counter()
        self.workers = []

    async def sql(self, conn, label, command, args=None):
        self.queries[label] += 1
        return await conn.execute(command, args)

    async def connect(self):
        return await psycopg.AsyncConnection.connect(self.host.dsn, autocommit=True)

    async def publish(self, delays, *, signal=True, duplicates=0, conn=None, client=None):
        async with AsyncExitStack() as connections:
            if conn is None:
                conn = await connections.enter_async_context(await self.connect())
            await self.sql(conn, "producer.begin", "BEGIN")
            inserted = await self.sql(conn, "producer.insert", """
                INSERT INTO job(due_at) SELECT clock_timestamp() + delay * interval '1 second'
                FROM unnest(%s::double precision[]) AS entry(delay) RETURNING id
            """, (delays,))
            ids = [row[0] for row in await inserted.fetchall()]
            if signal and self.mode == "postgres":
                for _ in range(1 + duplicates):
                    await self.sql(conn, "producer.notify", "SELECT pg_notify('rte05_signal','wake')")
                    self.signals["sent"] += 1
            await self.sql(conn, "producer.commit", "COMMIT")
            if signal and self.mode == "redis":
                if client is None:
                    client = await connections.enter_async_context(self.host.redis_client())
                try:
                    for _ in range(1 + duplicates):
                        await asyncio.wait_for(client.publish(CHANNEL, "wake"), timeout=.5)
                        self.signals["sent"] += 1
                except (RedisError, TimeoutError):
                    self.signals["publish_failed"] += 1
        return ids

    @asynccontextmanager
    async def consume(self, count=2, *, slow=False):
        self.workers = [Worker(self, str(index), slow=slow) for index in range(count)]
        for worker in self.workers:
            worker.start()
        try:
            yield self.workers
        finally:
            await asyncio.gather(*(worker.close() for worker in self.workers))

    async def completed(self):
        async with await self.connect() as conn:
            cursor = await conn.execute(MEASURED)
            return [(row[0], *(float(v) for v in row[1:4]), row[4]) for row in await cursor.fetchall()]

    async def wait_completed(self, expected, *, seconds=24):
        async with asyncio.timeout(seconds):
            while True:
                async with await self.connect() as conn:
                    cursor = await conn.execute("SELECT count(*) FROM receipt")
                    if (await cursor.fetchone())[0] == expected:
                        return
                await asyncio.sleep(.2)


class Worker:
    def __init__(self, lab, name, *, slow=False):
        self.lab = lab
        self.name = name
        self.slow = slow
        self.wake = asyncio.Event()
        self.subscribed = asyncio.Event()
        self.processing = asyncio.Event()
        self.stop = False
        self.db_ready = False
        self.last_success = 0.0
        self.in_flight_since = None
        self.test_after_scan = None
        self.task = None
        self.listener = None

    def start(self):
        if self.lab.mode in {"postgres", "redis"}:
            self.listener = asyncio.create_task(self.listen())
        self.task = asyncio.create_task(self.run())

    def ready(self):
        now = time.monotonic()
        return (not self.stop and self.db_ready and now - self.last_success < 8
                and (self.in_flight_since is None or now - self.in_flight_since < 2))

    async def listen(self):
        try:
            while not self.stop:
                try:
                    if self.lab.mode == "postgres":
                        async with await self.lab.connect() as conn:
                            await self.lab.sql(conn, "listener.listen", "LISTEN rte05_signal")
                            self.subscribed.set()
                            self.wake.set()
                            async for _ in conn.notifies():
                                self.lab.signals["received"] += 1
                                self.wake.set()
                    else:
                        async with self.lab.host.redis_client() as client, client.pubsub() as stream:
                            await stream.subscribe(CHANNEL)
                            async for message in stream.listen():
                                if message["type"] == "subscribe":
                                    self.subscribed.set()
                                else:
                                    self.lab.signals["received"] += 1
                                self.wake.set()
                except (psycopg.Error, RedisError, OSError):
                    self.lab.signals["disconnects"] += 1
                finally:
                    self.subscribed.clear()
                await asyncio.sleep(.25)
        except asyncio.CancelledError:
            raise

    async def run(self):
        delay = .05
        conn = None
        try:
            while not self.stop:
                # Arm the wait before looking at committed state. A later
                # signal stays set through the claim and next-deadline query.
                self.wake.clear()
                wait = RECOVERY_SCAN
                try:
                    if conn is None or conn.closed:
                        conn = await self.lab.connect()
                    self.in_flight_since = time.monotonic()
                    self.processing.set()
                    if self.slow:
                        await self.lab.sql(conn, "worker.begin", "BEGIN")
                    claim = await self.lab.sql(conn, "worker.claim", CLAIM, (BATCH, self.name))
                    claimed = len(await claim.fetchall())
                    if self.slow:
                        await self.lab.sql(conn, "worker.handler", "SELECT pg_sleep(.15)")
                        await self.lab.sql(conn, "worker.commit", "COMMIT")
                    self.in_flight_since = None
                    self.db_ready = True
                    self.last_success = time.monotonic()
                    if self.lab.mode != "fixed":
                        if claimed >= BATCH:
                            delay = .05
                            continue
                        if self.lab.mode == "adaptive":
                            delay = .05 if claimed else min(RECOVERY_SCAN, 2 * delay)
                            wait = delay
                        else:
                            cursor = await self.lab.sql(conn, "worker.deadline", """
                                SELECT extract(epoch FROM (min(due_at)-clock_timestamp()))
                                FROM job WHERE started_at IS NULL
                            """)
                            until = (await cursor.fetchone())[0]
                            if until is not None:
                                # Avoid spin if another worker holds the due row.
                                wait = min(RECOVERY_SCAN, max(.01, float(until)))
                    if self.test_after_scan:
                        await self.test_after_scan()
                except SQL_DOWN:
                    self.db_ready = False
                    self.in_flight_since = None
                    if conn is not None:
                        await conn.close()
                    conn = None
                    wait = .25
                if not self.stop:
                    with suppress(TimeoutError):
                        await asyncio.wait_for(self.wake.wait(), wait)
        finally:
            if conn is not None:
                await conn.close()

    async def close(self):
        self.stop = True
        self.wake.set()
        await asyncio.wait_for(self.task, timeout=5)
        if self.listener:
            self.listener.cancel()
            with suppress(asyncio.CancelledError):
                await self.listener


def processes():
    tree = {}
    for directory in Path("/proc").iterdir():
        if not directory.name.isdecimal():
            continue
        try:
            tail = (directory / "stat").read_text().rsplit(")", 1)[1].split()
            tree[int(directory.name)] = (int(tail[1]), int(tail[11]) + int(tail[12]), int(tail[19]))
        except (OSError, IndexError, ValueError):
            continue
    return tree


def process_group(tree, root):
    children = {root} & tree.keys()
    while more := {pid for pid, row in tree.items() if row[0] in children} - children:
        children |= more
    return children


def cgroup():
    if os.environ.get("RTE05_ISOLATED_CGROUP") != "1":
        return {}
    root = Path("/sys/fs/cgroup")
    cpu = dict(line.split() for line in (root / "cpu.stat").read_text().splitlines())
    return {key: int(cpu[key]) for key in ("usage_usec", "throttled_usec", "nr_throttled")} | {
        "cgroup_memory_bytes": int((root / "memory.current").read_text())
    }


async def resource_samples(host, output, stop):
    previous = {}
    cpu_total = Counter()
    with output.open("w") as stream:
        while not stop.is_set():
            tree = processes()
            db = process_group(tree, host.postgres_pid())
            broker = process_group(tree, host.redis_proc.pid if host.redis_proc else 0)
            clients = process_group(tree, os.getpid()) - db - broker
            groups = {"postgres": db, "redis": broker, "clients": clients}
            current = {}
            data = {}
            for name, pids in groups.items():
                pss = 0
                for pid in pids:
                    _, consumed, start = tree[pid]
                    key = (pid, start)
                    current[key] = consumed
                    cpu_total[name] += consumed - previous.get(key, consumed)
                    try:
                        memory = Path(f"/proc/{pid}/smaps_rollup").read_text().splitlines()
                        pss += int(next(line.split()[1] for line in memory if line.startswith("Pss:")))
                    except (OSError, StopIteration):
                        pass
                data[name] = {"cpu_ticks": cpu_total[name], "pss_kib": pss, "processes": len(pids)}
            stream.write(json.dumps({"monotonic": time.monotonic(), **data, **cgroup()}) + "\n")
            previous = current
            with suppress(TimeoutError):
                await asyncio.wait_for(stop.wait(), .5)


async def workload(lab, scenario, scale):
    timing = {"idle": 18, "rare": 24, "busy": 10, "scheduled": 12, "backlog": 18}[scenario]
    start = time.monotonic()
    due = {
        "idle": [],
        "rare": [(1 + index * 3.3, [0]) for index in range(7)],
        "busy": [(index * .2, [0] * 20) for index in range(45)],
        "scheduled": [(1, [.43 + index * .26 for index in range(25)])],
        "backlog": [(0, [0] * 250)],
    }[scenario]
    async with AsyncExitStack() as stack:
        if due:
            conn = await stack.enter_async_context(await lab.connect())
            client = await stack.enter_async_context(lab.host.redis_client()) if lab.mode == "redis" else None
            for offset, items in due:
                await asyncio.sleep(max(0, start + offset * scale - time.monotonic()))
                await lab.publish([delay * scale for delay in items], conn=conn, client=client)
        await asyncio.sleep(max(0, start + timing * scale - time.monotonic()))
    return sum(len(items) for _, items in due)


async def reset(host):
    async with await psycopg.AsyncConnection.connect(host.dsn, autocommit=True) as conn:
        await conn.execute("TRUNCATE job,receipt RESTART IDENTITY")


async def phase(host, mode, scenario, repeat, output, scale):
    await reset(host)
    if mode == "redis":
        await host.redis_start()
    lab = Lab(host, mode)
    folder = output / f"{repeat}-{mode}-{scenario}"
    folder.mkdir()
    stop = asyncio.Event()
    try:
        async with lab.consume() as workers:
            if mode in {"postgres", "redis"}:
                await asyncio.wait_for(asyncio.gather(*(w.subscribed.wait() for w in workers)), 5)
            sampler = asyncio.create_task(resource_samples(host, folder / "resources.jsonl", stop))
            start = time.monotonic()
            counters_before = cgroup()
            try:
                expected = await workload(lab, scenario, scale)
                duration = time.monotonic() - start
                window_queries = dict(lab.queries)
                during_window = await lab.completed()
                async with await lab.connect() as conn:
                    result = await conn.execute("""
                        SELECT count(*) FROM pg_stat_activity WHERE datname='postgres' AND backend_type='client backend'
                        AND pid <> pg_backend_pid()
                    """)
                    connections = (await result.fetchone())[0]
                redis_connections = 0
                if mode == "redis":
                    async with host.redis_client() as client:
                        redis_connections = int((await client.info("clients"))["connected_clients"]) - 1
            finally:
                stop.set()
                await sampler
            # A scaled smoke can intentionally end before the fixed cadence
            # drains the queue. Integrity also covers the full drain.
            if len(during_window) < expected:
                # At 100 jobs per 3-second tick the fixed comparator can
                # legitimately need 27 seconds after a simultaneous commit.
                await lab.wait_completed(expected, seconds=40)
            finish = time.monotonic()
            counters_after = cgroup()
            results = await lab.completed()
            assert len(results) == expected
            assert all(started >= max(commit, due) for _, commit, due, started, _ in results)
            with (folder / "jobs.csv").open("w", newline="") as stream:
                csv.writer(stream).writerows([["id", "commit_ms", "due_ms", "start_ms", "worker"], *results])
            (folder / "counts.json").write_text(json.dumps({
                "seconds": duration, "sql_in_window": window_queries, "sql_total": lab.queries, "signals": lab.signals,
                "connections_observed": connections, "redis_connections_observed": redis_connections,
                "completed_in_window": len(during_window), "jobs": expected,
                "seconds_through_drain": finish - start,
                "cgroup_through_drain": {key: counters_after[key] - v for key, v in counters_before.items()
                                         if key != "cgroup_memory_bytes"},
            }) + "\n")
            print(f"{repeat} {mode} {scenario}: {len(during_window)}/{expected} in window, verified {len(results)}", flush=True)
    finally:
        await host.redis_stop()


async def wait_until(condition, limit=8):
    async with asyncio.timeout(limit):
        while not condition():
            await asyncio.sleep(.02)


async def faults(host, mode):
    await reset(host)
    if mode == "redis":
        await host.redis_start()
    lab = Lab(host, mode)
    evidence = []
    try:
        async with lab.consume() as workers:
            await wait_until(lambda: all(worker.ready() for worker in workers))
            await asyncio.sleep(12)
            assert all(worker.ready() for worker in workers)
            # Test the readiness predicate against an actual suspended fixture
            # operation in the consume loop. Liveness is the separate task state.
            worker = workers[0]
            blocked = asyncio.Event()
            async def stall():
                worker.in_flight_since = time.monotonic()
                await blocked.wait()
                worker.in_flight_since = None
                worker.test_after_scan = None
            worker.test_after_scan = stall
            worker.wake.set()
            try:
                await wait_until(lambda: worker.in_flight_since is not None)
                await wait_until(lambda: not worker.ready(), limit=4)
                assert not worker.task.done()
            finally:
                blocked.set()
            await wait_until(worker.ready)
            evidence.append("idle-ready/stuck-unready")
            # Concurrent commits, duplicates and an absent hint.
            await asyncio.gather(lab.publish([0] * 9, duplicates=3), lab.publish([0] * 11, signal=False))
            await lab.wait_completed(20)
            if mode == "postgres":
                # Identical payloads in one transaction may be coalesced.
                # Deliver repeated hints from independent committed statements.
                async with await lab.connect() as conn:
                    for _ in range(3):
                        await lab.sql(conn, "fault.duplicate", "SELECT pg_notify('rte05_signal','wake')")
                await asyncio.sleep(.08)
                assert len(await lab.completed()) == 20
            evidence.append("concurrent/duplicate/missing")
            # PostgreSQL loses non-durable listeners and sessions. Keep a
            # committed row scheduled past the outage without a signal.
            await lab.publish([1.5], signal=False)
            await host.pg_stop()
            for worker in workers:
                worker.wake.set()
            await wait_until(lambda: all(not worker.ready() for worker in workers))
            await host.pg_start()
            await lab.wait_completed(21)
            evidence.append("postgres-restart/unready/recovery")
            if mode == "redis":
                await host.redis_stop()
                await lab.publish([0])
                await lab.wait_completed(22)
                assert all(worker.ready() for worker in workers)
                await host.redis_start()
                await wait_until(lambda: all(worker.subscribed.is_set() for worker in workers))
                await lab.publish([0])
                await lab.wait_completed(23)
                evidence.append("redis-restart/commit-without-publisher/reconnect")
        # Explicit scan-to-wait race, including signal arriving while the
        # consumer is blocked after a scan that found no job.
        if mode in {"postgres", "redis"}:
            await reset(host)
            async with lab.consume(1) as workers:
                worker = workers[0]
                await asyncio.wait_for(worker.subscribed.wait(), 5)
                scanned = asyncio.Event()
                resume = asyncio.Event()
                async def gate():
                    worker.test_after_scan = None
                    scanned.set()
                    await resume.wait()
                worker.test_after_scan = gate
                worker.wake.set()
                try:
                    await asyncio.wait_for(scanned.wait(), 5)
                    received = lab.signals["received"]
                    await lab.publish([0])
                    await wait_until(lambda: lab.signals["received"] > received, limit=2)
                finally:
                    resume.set()
                await lab.wait_completed(1, seconds=2)
                evidence.append("signal-between-scan-and-wait")
        await reset(host)
        await lab.publish([0] * (BATCH + 1), signal=False)
        async with lab.consume(1, slow=True) as workers:
            await asyncio.wait_for(workers[0].processing.wait(), 5)
        done = len(await lab.completed())
        assert done == BATCH, done
        async with lab.consume():
            await lab.wait_completed(BATCH + 1)
        evidence.append("graceful-shutdown/durable-backlog/restart")
        return evidence
    finally:
        await host.redis_stop()


async def run(args):
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    # File permissions and disabled TCP isolate this trust-authenticated cluster.
    with tempfile.TemporaryDirectory(prefix="rte05-", dir=args.socket_parent) as directory:
        host = Host(Path(directory), args.pg_bin)
        await host.initialize()
        try:
            (output / "metadata.json").write_text(json.dumps({
                "cpus": sorted(os.sched_getaffinity(0)), "clock_ticks": os.sysconf("SC_CLK_TCK"),
                "python": os.sys.version.split()[0], "psycopg": psycopg.__version__,
                "postgres": invoke([args.pg_bin / "postgres", "--version"]).strip(),
                "redis": invoke(["redis-server", "--version"]).strip(),
                "isolated_cgroup": os.environ.get("RTE05_ISOLATED_CGROUP") == "1",
                "cpu_max": Path("/sys/fs/cgroup/cpu.max").read_text().strip(),
                "memory_max": Path("/sys/fs/cgroup/memory.max").read_text().strip(),
                "repeats": args.repeats, "scale": args.scale, "sampling_seconds": .5,
            }, indent=2) + "\n")
            fault_evidence = {}
            for mode in MODES:
                fault_evidence[mode] = await faults(host, mode)
                print(mode, fault_evidence[mode], flush=True)
                (output / "faults.json").write_text(json.dumps(fault_evidence, indent=2) + "\n")
            for repeat in range(1, args.repeats + 1):
                schedule = [(mode, scenario) for scenario in SCENARIOS for mode in MODES]
                random.Random(205 + repeat).shuffle(schedule)
                for mode, scenario in schedule:
                    await phase(host, mode, scenario, repeat, output, args.scale)
        finally:
            await host.redis_stop()
            await host.pg_stop()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--pg-bin", type=Path, required=True)
    parser.add_argument("--socket-parent", type=Path, default=Path("/tmp"))
    parser.add_argument("--repeats", type=int, default=2)
    parser.add_argument("--scale", type=float, default=1)
    arguments = parser.parse_args()
    if not .1 <= arguments.scale <= 10 or arguments.repeats < 1:
        parser.error("Invalid duration or repetition count")
    asyncio.run(run(arguments))

"""Run only on the disposable research runner, as root for cgroup telemetry."""
import argparse
import concurrent.futures
import csv
import json
import os
from pathlib import Path
import random
import shlex
import sys
import subprocess
import time

HERE = Path(__file__).resolve().parent
BASE = os.environ["APPLICATION"]
IMAGES = {"fetch": BASE, "http": BASE, "curl": "mzt-research:curl", "go": "mzt-research:go", "idle": BASE}
INTERVAL = 5
SAMPLE_SECONDS = 0.1


def docker(*args):
    try:
        return subprocess.run(["docker", *map(str, args)], check=True, text=True, capture_output=True).stdout.strip()
    except subprocess.CalledProcessError as error:
        detail = error.stderr.strip().replace("\n", " ")[:400]
        raise RuntimeError(f"Docker {args[0]} exit {error.returncode}: {detail}") from error


def inspect(identity):
    return json.loads(docker("inspect", identity))[0]


def command(variant, url):
    if variant == "fetch":
        return ["node", "-e", f"fetch({json.dumps(url)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
    if variant == "http":
        return ["node", "/research/node-http.cjs", url]
    if variant == "curl":
        return ["sh", "/research/curl-probe.sh", url]
    if variant == "go":
        return ["/usr/local/bin/mzt-research-probe", url]
    return []


def launch(variant, cpus, *, arguments=(), namespace="none", entrypoint="/research/fixture", extra=()):
    return docker("run", "-d", "--network", namespace, "--pull", "never", "--init", "--cpus", "0.5",
                  "--cpuset-cpus", cpus, "--memory", "256m", "--pids-limit", "128", "--cap-drop", "ALL",
                  "--security-opt", "no-new-privileges", "--read-only", "-e", "GOMAXPROCS=1",
                  "-v", f"{HERE}:/research:ro", "--entrypoint", entrypoint, *extra,
                  IMAGES[variant], *arguments)


def cgroup(identity):
    pid = inspect(identity)["State"]["Pid"]
    unified = next(line[3:] for line in Path(f"/proc/{pid}/cgroup").read_text().splitlines() if line.startswith("0::"))
    return Path("/sys/fs/cgroup") / unified.lstrip("/")


def row(group):
    counters = {k: int(v) for k, v in (line.split() for line in (group / "cpu.stat").read_text().splitlines())}
    return [counters[key] for key in ("usage_usec", "nr_throttled", "throttled_usec")] + [
        int((group / name).read_text()) for name in ("memory.current", "memory.peak", "pids.current")
    ] + [len((group / "cgroup.procs").read_text().splitlines()),
         int((group / "pids.peak").read_text()) if (group / "pids.peak").is_file() else -1]


def benchmark_phase(output, variant, mode, repeat, samples, cpus):
    directory = output / f"{repeat}-{variant}-{mode}"
    directory.mkdir(mode=0o755)
    directory.chmod(0o755)
    containers = []
    try:
        for index in range(4):
            offset = index * 1250 if mode == "staggered" else 0
            containers.append(launch(variant, cpus, arguments=("/schedule", offset, *command(variant, "http://127.0.0.1:3000/api/ready")),
                                     extra=("-v", f"{directory}:/schedule:ro")))
        groups = [cgroup(identity) for identity in containers]
        epoch = int(time.time() * 1000) + 2000
        start = time.monotonic() + (epoch / 1000 - time.time())
        schedule = directory / "schedule.json"
        staged_schedule = directory / "schedule.tmp"
        staged_schedule.write_text(json.dumps({"EpochMS": epoch, "Samples": samples}))
        staged_schedule.chmod(0o644)
        staged_schedule.replace(schedule)
        with (directory / "cgroup.csv").open("w", newline="") as stream:
            writer = csv.writer(stream)
            writer.writerow(("epoch_ms", "elapsed_ns", "container", "usage_us", "nr_throttled",
                             "throttled_us", "memory_bytes", "memory_peak_bytes", "threads", "processes", "container_threads_peak"))
            for step in range(samples * INTERVAL * 10 + 1):
                time.sleep(max(0, start + step * SAMPLE_SECONDS - time.monotonic()))
                elapsed = round((time.monotonic() - start) * 10**9)
                for index, group in enumerate(groups):
                    writer.writerow((epoch, elapsed, index, *row(group)))
        for index, identity in enumerate(containers):
            raw = docker("logs", identity)
            (directory / f"launches-{index}.jsonl").write_text(raw + "\n" if raw else "")
            launches = [json.loads(line) for line in raw.splitlines()]
            assert len(launches) == (0 if variant == "idle" else samples), (variant, mode, index, len(launches))
            assert all(item["exit"] == 0 and not item["deadline"] for item in launches), (variant, mode, index)
        print(f"Measured {variant}, {mode}, repeat {repeat}, {samples} cycles", flush=True)
    finally:
        if containers:
            docker("rm", "-f", *containers)


def functional(output, cpus):
    cases = {"200": ("/api/ready", 0), "204": ("/204", 0), "bare302": ("/bare302", 1),
             "redirect": ("/redirect", 0), "redirect503": ("/redirect503", 1), "loop": ("/loop", 1),
             "401": ("/401", 1), "404": ("/missing", 1), "503": ("/503", 1), "hang": ("/hang", 1),
             "partial": ("/partial", 0), "refused": ("http://127.0.0.1:3001/api/ready", 1)}
    results = []
    for variant in ("fetch", "http", "curl", "go"):
        identity = launch(variant, cpus)
        try:
            for label, (path, expected) in cases.items():
                url = path if path.startswith("http:") else "http://127.0.0.1:3000" + path
                start = time.monotonic()
                # The process group watchdog runs inside the container and reaps the command.
                result = subprocess.run(["docker", "exec", identity, "timeout", "--signal=KILL", "4s", *command(variant, url)],
                                        capture_output=True, timeout=10)
                actual = 0 if result.returncode == 0 else 1
                # Curl drains the body and intentionally exposes a difference on early headers.
                accepted = 1 if label == "partial" and variant == "curl" else expected
                results.append(dict(variant=variant, case=label, exit=result.returncode, expected=expected,
                                    equivalent=actual == expected, wall_ms=round((time.monotonic() - start) * 1000, 2)))
                (output / "functional.json").write_text(json.dumps(results, indent=2) + "\n")
                assert actual == accepted, {**results[-1], "stderr": result.stderr.decode(errors="replace").strip()[:200]}
                if label in {"hang", "partial", "refused"}:
                    for _ in range(8):
                        processes = docker("top", identity, "-o", "pid,comm").splitlines()[1:]
                        if len(processes) == 2:
                            break
                        time.sleep(0.1)
                    else:
                        raise RuntimeError(f"{variant} {label} left processes: {processes}")
        finally:
            docker("rm", "-f", identity)
    (output / "functional.json").write_text(json.dumps(results, indent=2) + "\n")


def state(identity):
    value = inspect(identity)["State"]["Health"]
    return value["Status"], value.get("Log", [])


def wait_status(ids, expected, seconds):
    started = time.monotonic()
    seen = {}
    while len(seen) < len(ids) and time.monotonic() - started < seconds:
        for variant, identity in ids.items():
            if variant not in seen:
                status, entries = state(identity)
                if status == expected:
                    seen[variant] = {"observed_seconds": round(time.monotonic() - started, 3), "log": entries}
        if len(seen) < len(ids):
            time.sleep(1)
    assert len(seen) == len(ids), (expected, seen.keys())
    return seen


def actual(output, cpus):
    project = "label=com.docker.compose.project=vpnshop-single"
    def service(name):
        identity = docker("ps", "-q", "--filter", project, "--filter", f"label=com.docker.compose.service={name}")
        assert identity and "\n" not in identity
        return identity

    db = service("db")
    containers = {}
    observations = {}
    try:
        public = service("public-api")
        for variant in ("fetch", "http", "curl", "go"):
            # All four probes share the same actual Public API endpoint.
            check = command(variant, "http://127.0.0.1:3000/api/ready")
            health = shlex.join(check)
            # The fixture normally serves :3000. Idle command keeps only the
            # Docker watchdog and probe in the shadow network namespace.
            containers[variant] = launch(variant, cpus, namespace=f"container:{public}",
                                         entrypoint="/bin/sleep", extra=("--health-cmd", health,
                                                "--health-interval", "5s", "--health-timeout", "4s",
                                                "--health-retries", 15),
                                         arguments=("1800",))
        observations["initial"] = wait_status(containers, "healthy", 25)
        docker("stop", "-t", "20", db)
        observations["database_offline"] = wait_status(containers, "unhealthy", 155)
        # Prove the query really traversed the app and PostgreSQL, then let
        # the real CLI check its unchanged shared recovery deadline.
        restart = time.monotonic()
        docker("start", db)
        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
            readiness = pool.submit(subprocess.run, ["/usr/local/bin/vpnshop", "up"], capture_output=True, text=True, timeout=320)
            observations["database_reconnect"] = wait_status(containers, "healthy", 60)
            command_result = readiness.result()
        observations["cli"] = {"exit": command_result.returncode, "elapsed_seconds": round(time.monotonic() - restart, 3),
                               "stdout": command_result.stdout, "stderr": command_result.stderr}
        assert command_result.returncode == 0, observations["cli"]
        for label in ("initial", "database_offline", "database_reconnect"):
            measured = {name: value["observed_seconds"] for name, value in observations[label].items()}
            print(f"::notice title=Docker healthcheck {label}::{json.dumps(measured)}")
        print(f"::notice title=Published CLI recovery::{observations['cli']['elapsed_seconds']} seconds")
    finally:
        (output / "docker-health.json").write_text(json.dumps(observations, indent=2) + "\n")
        if containers:
            docker("rm", "-f", *containers)
        if not inspect(db)["State"]["Running"]:
            docker("start", db)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=("functional", "measure", "actual"))
    parser.add_argument("output", type=Path)
    parser.add_argument("--samples", type=int, default=12)
    parser.add_argument("--baseline-samples", type=int, default=36)
    parser.add_argument("--repeats", type=int, default=2)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    args.output.chmod(0o755)
    cpus = ",".join(map(str, sorted(os.sched_getaffinity(0))[:2]))
    if args.mode == "functional":
        functional(args.output, cpus)
    elif args.mode == "measure":
        (args.output / "measurement.json").write_text(json.dumps(
            {"cpus": cpus, "quota_per_container": 0.5, "sampling_seconds": SAMPLE_SECONDS,
             "interval_seconds": INTERVAL, "samples": args.samples, "repeats": args.repeats,
             "baseline_cycles_each": args.baseline_samples, "image": BASE}, indent=2) + "\n")
        benchmark_phase(args.output, "idle", "synchronous", 0, args.baseline_samples, cpus)
        schedule = [(variant, mode) for variant in IMAGES if variant != "idle" for mode in ("synchronous", "staggered")]
        for repeat in range(1, args.repeats + 1):
            random.Random(241 + repeat).shuffle(schedule)
            for variant, mode in schedule:
                benchmark_phase(args.output, variant, mode, repeat, args.samples, cpus)
        benchmark_phase(args.output, "idle", "synchronous", args.repeats + 1, args.baseline_samples, cpus)
    else:
        actual(args.output, cpus)


if __name__ == "__main__":
    try:
        main()
    except (AssertionError, OSError, RuntimeError) as error:
        print(f"::error title=Healthcheck evidence::{str(error).replace(chr(10), ' ')[:480]}", file=sys.stderr)
        raise

"""Derive aggregate 100 ms CPU series and launch distributions from benchmark records."""
import csv
import json
import os
from pathlib import Path
import statistics
import sys

HEADER = ("Probe | Timing | Launches | CPU ms/launch mean / p95 / p99 | Wall ms mean / p95 / p99 | "
          "RSS MiB p95 / max | CPU mean / p95 / p99 / max (% of one core) | "
          "cgroup MiB p95 / max (one container) | Processes / threads sampled peak (all four) | "
          "Kernel thread peak (one container) | Throttling events")


def percentile(data, q):
    ordered = sorted(data)
    position = (len(ordered) - 1) * q
    lo = int(position)
    return ordered[lo] + (ordered[min(lo + 1, len(ordered) - 1)] - ordered[lo]) * (position - lo)


def format_values(values):
    return " / ".join(f"{value:.2f}" for value in values)


def report(directory):
    samples = {}
    for phase in sorted(directory.glob("*-*-*")):
        if not phase.is_dir() or not all((phase / f"launches-{index}.jsonl").is_file() for index in range(4)):
            continue
        _, variant, mode = phase.name.split("-", 2)
        launch, cpu, memory, counts, throttle = samples.setdefault((variant, mode), ([], [], [], [], []))
        for stream in phase.glob("launches-*.jsonl"):
            launch.extend(json.loads(line) for line in stream.read_text().splitlines())
        snapshots = {}
        with (phase / "cgroup.csv").open(newline="") as stream:
            for value in csv.DictReader(stream):
                record = {key: int(item) for key, item in value.items()}
                snapshots.setdefault(record["elapsed_ns"], []).append(record)
        previous = None
        for clock, group in snapshots.items():
            assert len(group) == 4
            usage = sum(record["usage_us"] for record in group)
            throttled = sum(record["nr_throttled"] for record in group)
            if previous:
                interval_ms = (clock - previous[0]) / 10**6
                cpu.append((usage - previous[1], interval_ms))
                throttle.append(throttled - previous[2])
            previous = clock, usage, throttled
            memory.extend((record["memory_bytes"], record["memory_peak_bytes"]) for record in group)
            counts.append((*[sum(record[key] for record in group) for key in ("processes", "threads")],
                           max(record["container_threads_peak"] for record in group)))
    print("# Docker probe results\n")
    print(HEADER)
    print("|".join(["---"] * 11))
    for (variant, mode), (launch, cpu, memory, counts, throttle) in sorted(samples.items()):
        ratios = [usage / interval / 10 for usage, interval in cpu]
        launch_cpu = [record["user_ms"] + record["system_ms"] for record in launch]
        wall = [record["wall_ms"] for record in launch]
        rss = [record["rss_kib"] / 1024 for record in launch]
        def triple(values):
            return format_values((statistics.mean(values), percentile(values, 0.95), percentile(values, 0.99))) if values else "—"
        fields = [
            variant, mode, str(len(launch)), triple(launch_cpu), triple(wall),
            format_values((percentile(rss, 0.95), max(rss))) if rss else "—",
            format_values((sum(value for value, _ in cpu) / sum(duration for _, duration in cpu) / 10,
                           percentile(ratios, 0.95), percentile(ratios, 0.99), max(ratios))),
            format_values((percentile([current / 2**20 for current, _ in memory], 0.95),
                           max(peak for _, peak in memory) / 2**20)),
            f"{max(record[0] for record in counts)} / {max(record[1] for record in counts)}",
            str(max(record[2] for record in counts)) if max(record[2] for record in counts) >= 0 else "—",
            str(sum(throttle)),
        ]
        line = " | ".join(fields)
        print(line)
        if os.environ.get("GITHUB_ACTIONS") == "true":
            print("::notice title=Healthcheck research::" + line, file=sys.stderr)
    if not samples:
        raise SystemExit("No complete benchmark phases")
    if (directory / "base.bytes").exists():
        base = int((directory / "base.bytes").read_text())
        for variant in ("curl", "go"):
            delta = int((directory / f"{variant}.bytes").read_text()) - base
            print(f"\n{variant} OCI uncompressed image size delta: {delta} bytes.")
            print(f"::notice title=Healthcheck research image::{variant} delta bytes {delta}", file=sys.stderr)


if __name__ == "__main__":
    report(Path(sys.argv[1]))

"""Summarize lab samples. Never label host-wide throttling as lab throttling."""
import csv
import json
import os
from pathlib import Path
from statistics import mean
import sys


def percentile(values, p):
    if not values:
        return None
    ordered = sorted(values)
    rank = p * (len(values) - 1)
    i = int(rank)
    return round(ordered[i] + (ordered[min(i + 1, len(values) - 1)] - ordered[i]) * (rank - i), 2)


def main(root):
    data = {}
    meta = json.loads((root / "metadata.json").read_text())
    for folder in sorted(root.glob("[0-9]*-*-*")):
        _, mode, scenario = folder.name.split("-")
        group = data.setdefault((scenario, mode), {"commit_ms": [], "deadline_ms": [], "runs": []})
        with (folder / "jobs.csv").open() as stream:
            for job in csv.DictReader(stream):
                start, commit, due = (float(job[k]) for k in ("start_ms", "commit_ms", "due_ms"))
                group["commit_ms"].append(start - commit)
                group["deadline_ms"].append(start - due)
        counts = json.loads((folder / "counts.json").read_text())
        samples = [json.loads(line) for line in (folder / "resources.jsonl").read_text().splitlines()]
        duration = samples[-1]["monotonic"] - samples[0]["monotonic"]
        services = ("postgres", "redis", "clients")
        pss = {key: mean(item[key]["pss_kib"] for item in samples) / 1024 for key in services}
        cpu = {key: (samples[-1][key]["cpu_ticks"] - samples[0][key]["cpu_ticks"])
               / (duration * meta["clock_ticks"]) * 100 for key in services}
        isolated = "usage_usec" in samples[0]
        def diff(key):
            return samples[-1][key] - samples[0][key]
        group["runs"].append({
            "cpu_percent_of_core": diff("usage_usec") / duration / 10_000 if isolated else sum(cpu.values()),
            "cpu_sampled_by_service": cpu, "mean_pss_mib": sum(pss.values()), "pss_by_service_mib": pss,
            "cgroup_memory_mib": mean(item["cgroup_memory_bytes"] for item in samples) / 2**20 if isolated else None,
            "throttled_count": diff("nr_throttled") if isolated else None,
            "throttled_us": diff("throttled_usec") if isolated else None,
            "sql_per_second": sum(counts["sql_in_window"].values()) / counts["seconds"],
            "postgres_connections": counts["connections_observed"],
            "redis_connections": counts["redis_connections_observed"],
            "in_window": counts["completed_in_window"], "total_seconds": counts["seconds_through_drain"],
            "cpu_ms_through_drain": counts["cgroup_through_drain"].get("usage_usec", 0) / 1000 if isolated else None,
        })
    print("# RTE-05 comparison\n")
    print("| Scenario | Mode | Jobs | Commit p95/p99 ms | Due p95/p99 ms | SQL/s | CPU % of core | PSS MiB | cgroup MiB | Throttled intervals |")
    print("|---|---|---:|---:|---:|---:|---:|---:|---:|---:|")
    machine = []
    for (scenario, mode), group in sorted(data.items()):
        runs = group["runs"]
        def average(name):
            return round(mean(r[name] for r in runs), 2) if runs[0][name] is not None else "—"
        def tail(name):
            values = group[name]
            return f"{percentile(values,.95):.2f}/{percentile(values,.99):.2f}" if values else "—"
        fields = [scenario, mode, len(group["commit_ms"]), tail("commit_ms"), tail("deadline_ms"),
                  average("sql_per_second"), average("cpu_percent_of_core"), average("mean_pss_mib"),
                  average("cgroup_memory_mib"), average("throttled_count")]
        print("| " + " | ".join(map(str, fields)) + " |")
        machine.append({"summary": fields, "runs": runs})
    (root / "summary.json").write_text(json.dumps(machine, indent=2) + "\n")
    if os.environ.get("GITHUB_ACTIONS") == "true":
        for scenario in sorted({row["summary"][0] for row in machine}):
            values = [row["summary"][1:] for row in machine if row["summary"][0] == scenario]
            print(f"::notice title=RTE05 {scenario}::{json.dumps(values,separators=(',', ':'))}", file=sys.stderr)
        print(f"::notice title=RTE05 fault evidence::{(root / 'faults.json').read_text().replace(chr(10),' ')}", file=sys.stderr)


if __name__ == "__main__":
    main(Path(sys.argv[1]))

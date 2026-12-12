"""Validate raw RTE-06 artifacts and compare equal work across the two repeats."""
import json
import math
import statistics
import sys
from pathlib import Path

root = Path(sys.argv[1])
sources = {"baseline": {"a7781d7f36a3905504b3665ec07535485f03d4d6"}, "candidate": set()}
print("|scenario|revision|jobs/run|jobs/s|CPU seconds/run|CPU % mean/p95/p99/max|MiB mean/max|SQL/run|throttle µs|lag p95/p99 ms|commit p95/p99 ms|batch drain p99 ms|faults passed|")
print("|---|" + "---:|" * 12)
for scenario in ["idle", "rare", "busy", "scheduled", "backlog"]:
    counts = set()
    for variant in ["baseline", "candidate"]:
        samples, costs, memory, lags, commits, drains, sql, rates = [], [], [], [], [], [], [], []
        throttle = passed = 0
        for repeat in [1, 2]:
            path = root / f"rte06-{variant}-{scenario}-{repeat}"
            sources[variant].add((path / "source.txt").read_text().strip())
            assert len(sources[variant]) == 1
            summary = json.loads((path / "summary.json").read_text())
            assert summary["seconds"] >= 900 and not summary["smoke"]
            assert summary["variant"] == variant and summary["scenario"] == scenario
            windows = json.loads((path / "samples.json").read_text())
            assert windows[-1]["t"] >= 900
            samples.extend(s["cpu"] for s in windows)
            memory.extend(s["memory"]/2**20 for s in windows)
            costs.append(summary["cpuSeconds"])
            throttle += summary["throttleUs"]
            sql.append(sum(summary["sql"].values()))
            rates.append(summary["throughput"])
            jobs = json.loads((path / "jobs.json").read_text())
            assert len(jobs) == summary["jobs"]
            counts.add(len(jobs))
            batches = {}
            for batch, result, lag, commit in jobs:
                assert result == "PUBLISHED" and min(lag, commit) >= 0
                lags.append(lag)
                commits.append(commit)
                batches[batch] = max(commit, batches.get(batch, 0))
            drains.extend(batches.values())
            if (path / "faults.json").exists():
                evidence = json.loads((path / "faults.json").read_text())
                assert evidence == dict(restart=True, shutdown=True, disconnect=variant == "candidate")
                passed += 1
        assert len(counts) == 1

        def metrics(values, fields):
            if not values:
                return "—"
            ordered = sorted(values)
            return "/".join(f"{(statistics.mean(values) if not f else ordered[math.ceil(f * len(values))-1]):.2f}"
                            for f in fields)

        print(f"|{scenario}|{variant}|{next(iter(counts))}|{statistics.mean(rates):.3f}|{statistics.mean(costs):.2f}|"
              f"{metrics(samples,[0,.95,.99,1])}|{metrics(memory,[0,1])}|{statistics.mean(sql):.1f}|{throttle}|"
              f"{metrics(lags,[.95,.99])}|{metrics(commits,[.95,.99])}|{metrics(drains,[.99])}|{passed}/2|")

assert sources["baseline"].isdisjoint(sources["candidate"])

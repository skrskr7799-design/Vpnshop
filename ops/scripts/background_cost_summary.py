"""Summarize test-only CPU, wall time and Prisma query events without SQL text."""
import json
import os
from collections import defaultdict
from pathlib import Path
from statistics import mean
import sys


def main(path):
    samples = defaultdict(list)
    for row in map(json.loads, path.read_text().splitlines()):
        samples[row["service"], row["case"], row["operation"]].append(row)
    if not samples:
        raise SystemExit("No background samples")
    print("# PostgreSQL background microbenchmarks\n")
    print("| Service | Scenario | Operation | Samples | CPU ms | Wall ms | Query events | Prisma duration ms |")
    print("|---|---|---|---:|---:|---:|---:|---:|")
    annotations = defaultdict(list)
    for (service, scenario, operation), values in sorted(samples.items()):
        averages = [round(mean(row[key] for row in values), 2) for key in ("cpuMs", "wallMs", "sql", "driverMs")]
        fields = [service, scenario, operation, len(values), *averages]
        print("| " + " | ".join(map(str, fields)) + " |")
        annotations[service, "idle" if scenario == "idle" else "loaded"].append(fields[1:])
    if os.environ.get("GITHUB_ACTIONS") == "true":
        for (service, mode), rows in annotations.items():
            print(f"::notice title=RTE04 {service} {mode}::{json.dumps(rows, separators=(',', ':'))}", file=sys.stderr)


if __name__ == "__main__":
    main(Path(sys.argv[1]))

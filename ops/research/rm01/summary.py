"""Summarize independent integrated runs. Supply one or more runs.jsonl files."""
import json
import statistics
import sys
from pathlib import Path
from collections import defaultdict

def med(values):
    return round(statistics.median(values), 3)


def vector(vectors):
    return [med(column) for column in zip(*vectors, strict=True)]


def api_matrix(folder):
    runs = defaultdict(list)
    for file in sorted(Path(folder).glob("[123].jsonl")):
        for line in file.read_text().splitlines():
            row = json.loads(line)
            if "key" not in row:
                continue
            key = row["key"]
            if key in ("mix", "arrival"):
                key += "-" + str(row["pace"] or row["width"])
            n = row["n"] - row["dropped"]
            if not n or row["codes"] != {"200": n}:
                raise ValueError(f"Unexpected results for {key}")
            runs[key].append([row["calls"]/n, row["exec"]/n, row["cpu"]/1000/n, row["bytes"]/n,
                              row["queryChars"]/n, *row["cuts"], n*1000/row["ms"],
                              row["pss"]/1024, row["dropped"], row["throttle"]/1000])
    if not runs or any(len(r) != 3 for r in runs.values()):
        raise ValueError("Need three complete trials")
    return {key: vector(values) for key, values in runs.items()}


if sys.argv[1:2] == ["--qualification"]:
    root = Path(sys.argv[2])
    versions = [api_matrix(root / v) for v in ("primary", "original", "candidate")]
    primary, original, candidate = versions
    if original.keys() != candidate.keys() or primary.keys() != original.keys() - {"scrapeMix", "cooldown"}:
        raise ValueError("Mismatched qualification workloads")
    print("| Workload | SQL | p95 ms | p99 ms | Ops/s | PSS MiB | Dropped starts |")
    print("|---" * 7 + "|")
    for key in candidate:
        values = [" / ".join(str(round(v[key][i], 2)) if key in v else "NA" for v in versions)
                  for i in (0, 6, 7, 9, 10, 11)]
        print("| " + key + " | " + " | ".join(values) + " |")
    sys.exit()

if sys.argv[1:2] == ["--api"]:
    before, after = map(api_matrix, sys.argv[2:])
    if before.keys() != after.keys():
        raise ValueError("Mismatched workloads")
    print("| Route or workload | SQL | PG ms | CPU ms | Body B | Query chars | Latency ms | Ops/s | PSS MiB | Missed | Throttled ms |")
    print("|---" * 11 + "|")
    for key, row in before.items():
        fields = []
        for indexes in ([0], [1], [2], [3], [4], [5, 6, 7, 8], [9], [10], [11], [12]):
            fields.append(" → ".join("/".join(str(round(r[j], 2)) for j in indexes) for r in [row, after[key]]))
        print("| " + key + " | " + " | ".join(fields) + " |")
    sys.exit()


groups = defaultdict(list)
for filename in sys.argv[1:]:
    with open(filename, encoding="utf-8") as stream:
        for line in stream:
            row = json.loads(line)
            groups[row["mode"], row["n"], row["tag"]].append(row)


for (delay, size, build), rows in sorted(groups.items()):
    result = dict(delay=delay, reviews=size, build=build, trials=len(rows))
    for field in ("ms", "cpu", "rss", "pss", "dead", "wal", "http", "reviewSql",
                  "reviewHttp", "reviewUpdates", "writes", "peak"):
        result[field] = med(row[field] for row in rows)
    for field in ("api", "admin"):
        result[field] = vector([row[field] for row in rows])
    result["categories"] = {}
    for name in sorted(set.intersection(*(set(row["summary"]) for row in rows))):
        series = [row["summary"][name] for row in rows]
        stats = {"calls": med(item[0] for item in series),
                 "callsPerSecond": med(row["summary"][name][0] * 1000 / row["ms"] for row in rows)}
        for index, field in enumerate(("lag", "service", "age"), 1):
            stats[field] = vector([item[index] for item in series])
        stats["oldestMs"] = max(item[3][-1] for item in series)
        result["categories"][name] = stats
    print(json.dumps(result, separators=(",", ":")))

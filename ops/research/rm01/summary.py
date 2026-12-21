"""Summarize independent integrated runs. Supply one or more runs.jsonl files."""
import json
import statistics
import sys
from collections import defaultdict

groups = defaultdict(list)
for filename in sys.argv[1:]:
    with open(filename, encoding="utf-8") as stream:
        for line in stream:
            row = json.loads(line)
            groups[row["mode"], row["n"], row["tag"]].append(row)


def med(values):
    return round(statistics.median(values), 3)


def vector(vectors):
    return [med(column) for column in zip(*vectors, strict=True)]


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

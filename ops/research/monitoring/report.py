"""Attribute only direct container costs. Matched windows retain all shared database activity."""
import json
from pathlib import Path
import statistics as st
import sys

out = Path(sys.argv[1])
prom = json.loads((out / "prom.json").read_text())
rows = [json.loads(line) for line in (out / "cgroups.jsonl").open()]
monitor = {"exporter", "prometheus", "alertmanager", "alert-sink"}
services = rows[0]["services"].keys()


def stats(values):
    ordered = sorted(values)
    return [round(n, 4) for n in (st.mean(values), *(ordered[(len(values)*p-1)//100] for p in (95, 99, 100)))]


def emit(name, value):
    print(f"::notice title={name}::" + json.dumps(value, separators=(",", ":")), flush=True)
    (out / (name + ".json")).write_text(json.dumps(value, indent=2))


def windows(step):
    for a, b in zip(rows[::step], rows[step::step]):
        dt = b["mono"] - a["mono"]
        cpu = {s: (b["services"][s]["cpu"] - a["services"][s]["cpu"]) / dt / 10000 for s in services}
        cpu["stack"] = sum(cpu.values())
        cpu["monitor"] = sum(cpu[s] for s in monitor)
        cpu["rest"] = cpu["stack"] - cpu["monitor"]
        yield a["epoch"], b["epoch"], cpu


short = list(windows(1))
long = list(windows(10))
components = {}
for s in sorted(monitor | {"stack", "monitor", "rest", "db", "worker"}):
    data = {name: stats([c[s] for _, _, c in seq]) for name, seq in [("100ms", short), ("1s", long)]}
    if s in services:
        samples = [r["services"][s] for r in rows[::10]]
        data["MiB"] = [round(st.median(r[k] for r in samples)/2**20, 2) for k in ["memory", "anon", "file"]]
        data["io"] = [samples[-1][k]-samples[0][k] for k in ["rbytes", "wbytes", "throttled"]]
    components[s] = data
emit("components", components)
events = []
targets = {}
for job in ("public-api", "admin-api", "postgres-operations"):
    def inside(t):
        return short[0][0] <= t < short[-1][1] - 0.3
    samples = [(t, float(v)*1000) for t, v in prom["scrape_duration_seconds"][job] if inside(t)]
    assert len(samples) >= 29
    for metric in (["up", "mzt_postgres_up", "mzt_queue_depth"] if job == "postgres-operations" else ["up"]):
        evidence = {t: float(v) for t, v in prom[metric][job] if inside(t)}
        assert set(evidence) == {t for t, _ in samples}, (job, metric)
        if metric != "mzt_queue_depth":
            assert all(value == 1 for value in evidence.values()), (job, metric)
    costs = []
    for t, ms in samples:
        overlapping = [(a, b, c) for a, b, c in short if b > t and a <= t + ms/1000]
        cost = {s: round(sum((b-a)*10*c[s] for a, b, c in overlapping), 5) for s in services}
        events.append([job, t, ms, cost])
        costs.append(cost["exporter" if job == "postgres-operations" else job])
    targets[job] = [len(samples), stats([v for _, v in samples]), stats(costs),
                    max(int(float(v)) for t, v in prom["scrape_samples_scraped"][job] if inside(t))]
(out / "scrapes.json").write_text(json.dumps(events))
for flag in (True, False):
    group = [c for a, b, c in short if any(b > t and a <= t + ms/1000 for _, t, ms, _ in events) == flag]
    targets["scrape" if flag else "other"] = [len(group), stats([c["stack"] for c in group]), stats([c["monitor"] for c in group])]
targets.update(series=prom["series"], groups=prom["groups"], alerts=json.loads((out / "alerts.json").read_text()))
emit("scrapes-summary", targets)
emit("filesystem", {k: [stats(v) for v in zip(*prom[k][1:])] for k in ("statfs", "proofs", "certRead", "certReadAndParse")})
assert prom["groups"] and not any(g["errors"] for g in prom["groups"])

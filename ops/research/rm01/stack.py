"""Short isolated companion to the deployment cgroup study. Requires pinned local binaries."""
import json
import os
from pathlib import Path
import socket
import subprocess as sp
import sys
import tempfile
import time
import urllib.request

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from runtime_observe import cgroup, counters

folder = cgroup(sys.argv[1])
out = Path(sys.argv[2])
assert (out / "migrations").is_file()
for name, version in (("prometheus", "3.16.0"), ("alertmanager", "0.35.0")):
    assert version in sp.check_output([name, "--version"], stderr=sp.STDOUT, text=True)


def port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return "127.0.0.1:" + str(s.getsockname()[1])


def proc(child):
    base = Path("/proc") / str(child.pid)
    fields = (base / "stat").read_text().split()
    sizes = {s.split(":")[0]: int(s.split()[1]) for s in (base / "smaps_rollup").read_text().splitlines()[1:]
             if s.startswith(("Pss:", "Rss:"))}
    return dict(cpu=(int(fields[13])+int(fields[14]))/os.sysconf("SC_CLK_TCK"), **sizes)


def trial(kind, duration):
    children = {}
    prom, alert = port(), port()
    with tempfile.TemporaryDirectory(dir="/dev/shm") as tmp, (out / "stack.log").open("a") as log:
        def start(name, args, env=None):
            children[name] = sp.Popen(args, stderr=log, stdout=sp.PIPE if name == "collector" else log,
                                      text=True, env=env or {"PATH": os.environ["PATH"], "HOME": tmp})
            return children[name]
        try:
            exporter = start("collector", ["node", "--require", "tsx/cjs", "-e",
                              Path(__file__).with_name("metrics-server.cjs").read_text()], dict(os.environ, KIND=kind))
            target = "127.0.0.1:" + str(int(exporter.stdout.readline()))
            Path(tmp, "am.yml").write_text("route: {receiver: discard}\nreceivers: [{name: discard}]\n")
            start("am", ["alertmanager", "--web.listen-address="+alert, "--cluster.listen-address=",
                         "--config.file="+tmp+"/am.yml", "--storage.path="+tmp+"/am"])
            jobs = [] if kind == "off" else [{"job_name": "postgres-operations", "scrape_interval": "2s" if kind == "fast" else "30s",
                                             "scrape_timeout": "2s", "static_configs": [{"targets": [target]}]}]
            Path(tmp, "p.yml").write_text(json.dumps({
                "global": {"evaluation_interval": "30s"}, "scrape_configs": jobs,
                "rule_files": [str(Path(__file__).resolve().parents[2] / "monitoring/alerts.yml")],
                "alerting": {"alertmanagers": [{"static_configs": [{"targets": [alert]}]}]}}))
            start("prom", ["prometheus", "--web.listen-address="+prom, "--config.file="+tmp+"/p.yml",
                           "--storage.tsdb.path="+tmp+"/prom"])
            time.sleep(4)
            before = {k: proc(c) for k,c in children.items()}
            pg = counters(folder)
            time.sleep(duration)
            after = counters(folder)
            row = {"kind":kind, "seconds":duration, "db":{k:after[k]-pg[k] for k in pg},
                   "dbAnon": int(dict(x.split() for x in (folder/"memory.stat").read_text().splitlines())["anon"])}
            for k,c in children.items():
                row[k] = proc(c)
                row[k]["cpu"] = round(row[k]["cpu"]-before[k]["cpu"], 3)
            if jobs:
                with urllib.request.urlopen("http://"+prom+"/api/v1/targets", timeout=5) as response:
                    target = json.load(response)["data"]["activeTargets"][0]
                    assert target["health"] == "up", target["lastError"]
                    row["lastScrape"] = target["lastScrapeDuration"]
            print(json.dumps(row), flush=True)
        finally:
            for child in children.values():
                child.terminate()
            for child in children.values():
                child.wait(timeout=15)


for i in range(3 if sys.argv[3] == "full" else 1):
    order = ["off", "legacy", "regular", "fast"] if sys.argv[3] == "full" else ["fast"]
    for mode in order[i:] + order[:i]:
        trial(mode, 36 if sys.argv[3] == "full" else 8)

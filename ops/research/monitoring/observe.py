"""Sample existing service cgroups without docker exec during the window."""
import json
from pathlib import Path
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
from runtime_observe import cgroup, counters

duration = int(sys.argv[1])
folders = {name: cgroup(identity) for name, identity in (arg.split("=", 1) for arg in sys.argv[2:])}
assert {"db", "worker", "billing", "admin-api", "public-api", "exporter",
        "prometheus", "alertmanager", "alert-sink"} <= folders.keys()
start = time.monotonic()
for i in range(duration * 10 + 1):
    time.sleep(max(0, start + i / 10 - time.monotonic()))
    row = {}
    for name, folder in folders.items():
        if i % 10:
            row[name] = {"cpu": int((folder / "cpu.stat").read_text().splitlines()[0].split()[1])}
        else:
            stats = dict(line.split() for line in (folder / "memory.stat").read_text().splitlines())
            row[name] = dict(counters(folder), memory=int((folder / "memory.current").read_text()),
                             anon=int(stats["anon"]), file=int(stats["file"]))
    print(json.dumps(dict(epoch=time.time(), mono=time.monotonic(), services=row)))

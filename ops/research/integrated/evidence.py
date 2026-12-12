"""Recreate review tables from the artifact. All fields are synthetic or aggregate."""
import collections
import json
import math
import statistics
import sys
from pathlib import Path


def dist(values):
    v = sorted(values)
    if not v:
        return []
    return [round(x, 4) for x in (statistics.mean(v), *(v[math.ceil(q*len(v))-1] for q in (.5,.95,.99,1)))]


def emit(name, obj):
    print("::notice title=RTE08-"+name+"::"+json.dumps(obj,separators=(",",":")))


def summary(folder):
    meta = {}
    for path in sorted(folder.glob("*-summary.json")):
        data = json.loads(path.read_text())
        scenario = data["name"]
        def read(key):
            return json.loads((folder/f"{scenario}-{key}.json").read_text())

        peaks = read("peaks")
        jobs = read("jobs")
        requests = read("http")
        if not meta:
            meta["images"] = data["sizes"]
        del data["images"], data["sizes"]
        totals = collections.Counter()
        for group in peaks:
            totals.update(group[3])
        data["peakCpuMs"] = {k:round(v*10,2) for k,v in totals.items()}
        data["peakTime"] = round(sum(g[1] for g in peaks),4)
        if peaks:
            data["largest"] = max(peaks,key=lambda g:g[2])[:3]
        if scenario in ("backlog","overlap"):
            end = {}
            for batch,status,lag,elapsed,begin in jobs:
                if elapsed is not None:
                    end[begin] = max(end.get(begin,begin),begin+elapsed/1000)
            for zone in ("public","admin"):
                overlap = [r[4] for r in requests if r[1]==zone and r[2].startswith("/api/") and
                           any(a<=r[0]<=b for a,b in end.items())]
                data[zone+"Overlap"] = [len(overlap),dist(overlap)]
        # Actions truncates individual annotations at 4096 bytes.
        components = data.pop("components")
        data["total"] = components.pop("total")
        emit(scenario,data)
        names = sorted(components)
        for i in range(0,len(names),7):
            emit(scenario+str(i),{k:components[k] for k in names[i:i+7]})
    for key in ("transient","db-init-ms","start-ms","stop-ms","source"):
        if (folder/key).exists():
            meta[key]=(folder/key).read_text().strip()
    if (folder/"faults.json").exists():
        meta["faults"]=json.loads((folder/"faults.json").read_text())
    if (folder/"mock-times.jsonl").exists():
        times = [json.loads(r) for r in (folder/"mock-times.jsonl").read_text().splitlines()]
        meta["financialMs"]=dist(r[1] for r in times)
        meta["outcomes"]={k:[len(v),dist(v)] for k in ("review","retry","done")
                          for v in [[r[2] for r in times if r[3]==k]]}
    emit("meta",meta)


if __name__=="__main__":
    summary(Path(sys.argv[1]))

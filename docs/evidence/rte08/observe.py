"""Read only, Linux cgroup v2. Run locally on the intended Single host."""
import json
import math
import re
import statistics
import subprocess
import time
from pathlib import Path

allowed = set("db public-api admin-api worker billing notifications web admin public-edge admin-edge exporter prometheus alertmanager alert-sink".split())


def topology():
    output = subprocess.check_output(["docker","ps","--no-trunc","--filter","label=com.docker.compose.project=vpnshop-single",
                                     "--format",'{{.ID}} {{.Label "com.docker.compose.service"}}'],text=True)
    result = {}
    for line in output.splitlines():
        cid, name = line.split()
        if name not in allowed or not re.fullmatch("[a-f0-9]{64}",cid) or name in result:
            raise SystemExit("Unexpected topology, check locally")
        pid = int(subprocess.check_output(["docker","inspect","--type","container","-f","{{.State.Pid}}",cid]))
        entry, = (l[3:] for l in Path(f"/proc/{pid}/cgroup").read_text().splitlines() if l.startswith("0::"))
        path = (Path("/sys/fs/cgroup")/entry.lstrip("/")).resolve()
        if not path.is_relative_to("/sys/fs/cgroup") or cid not in path.name:
            raise SystemExit("Unsupported cgroup layout")
        result[name] = (path,pid)
    if not allowed - {"billing","notifications"} <= result.keys():
        raise SystemExit("Incomplete Single")
    return result


def sample(services):
    values = {}
    for name,(folder,_) in services.items():
        c = dict(l.split() for l in (folder/"cpu.stat").read_text().splitlines())
        values[name] = [int(c["usage_usec"]),int((folder/"memory.current").read_text()),
                        int(c["nr_throttled"]),int(c["throttled_usec"])]
    values["total"] = list(map(sum,zip(*values.values())))
    return values


def dist(seq):
    v = sorted(seq)
    return [round(x,4) for x in (statistics.mean(v),v[math.ceil(.95*len(v))-1],v[math.ceil(.99*len(v))-1],v[-1])]


def main():
    services = topology()
    start = time.monotonic()
    samples = []
    for i in range(901):
        time.sleep(max(0,start+i-time.monotonic()))
        samples.append((time.monotonic()-start,sample(services)))
    if services != topology() or any(not .8 < b-a < 1.2 for (a,_),(b,_) in zip(samples,samples[1:])):
        raise SystemExit("Topology changed or sample timing invalid")
    result = {}
    for key in samples[0][1]:
        cpu = [(v[key][0]-u[key][0])/(b-a)/10000 for (a,u),(b,v) in zip(samples,samples[1:])]
        if min(cpu)<0:
            raise SystemExit("Counter reset")
        result[key] = dict(cpuOneCore=dist(cpu),memoryMiB=dist([v[key][1]/2**20 for _,v in samples]),
                           throttlePeriods=samples[-1][1][key][2]-samples[0][1][key][2],
                           throttleUs=samples[-1][1][key][3]-samples[0][1][key][3])
    print(json.dumps(result))


if __name__ == "__main__":
    main()

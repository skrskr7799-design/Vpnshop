"""Only disposable project workloads. Probe loopback inside each network namespace."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import subprocess as sp
import sys
import time

from lab import docker, discover, connect

variant, out, project, tmp = sys.argv[1:]
ids = discover(project)
routes = {"public-api":"3000/api/ready","admin-api":"3001/ready","worker":"3002/ready",
          "billing":"3003/ready","notifications":"3004/ready"}
listen = {"worker","notifications"} if variant=="candidate" else set()
results = {}
probe = """
import http.client,json,sys
port,path=sys.argv[1].split('/',1)
try:
    c=http.client.HTTPConnection('127.0.0.1',int(port),timeout=4)
    c.request('GET','/'+path)
    r=c.getresponse()
    print(r.status,json.loads(r.read()).get('listener'))
except Exception:
    print(0,'error')
"""


def record(name, data):
    results[name]=data
    (Path(out)/"faults.json").write_text(json.dumps(results))
    print("::notice title="+name+"::"+json.dumps(data),flush=True)


def check(service):
    pid=docker("inspect","-f","{{.State.Pid}}",ids[service])
    fields=sp.check_output(["nsenter","-t",pid,"-n","/usr/bin/python3","-c",probe,routes[service]],text=True).split()
    return service,int(fields[0]),fields[1],time.monotonic()


def observe(label, start, expected, limit, services):
    found={}
    listener={}
    attempts=[]
    sample=[]
    together=None
    with ThreadPoolExecutor(max_workers=5) as pool:
        while time.monotonic()-start<limit:
            sample=list(pool.map(check,services))
            for service,status,state,at in sample:
                elapsed=round(at-start,3)
                attempts.append([service,status,state,elapsed])
                if status==expected:
                    found.setdefault(service,elapsed)
                if state=="listening" and service in listen:
                    listener.setdefault(service,elapsed)
            if all(r[1]==expected for r in sample):
                if together is None:
                    together=round(max(r[3] for r in sample)-start,3)
                if expected!=200 or all(s not in listen or state=="listening" for s,_,state,_ in sample):
                    break
            time.sleep(1)
    record(label,dict(together=together,first=found,listener=listener,final=[r[1] for r in sample]))
    (Path(out)/(label+".json")).write_text(json.dumps(attempts))


def health(target, start, limit):
    times={}
    while time.monotonic()-start<limit:
        states=docker("inspect","-f","{{.State.Health.Status}}",*(ids[k] for k in routes)).split()
        for k,state in zip(routes,states):
            if state==target:
                times.setdefault(k,round(time.monotonic()-start,2))
        if all(s==target for s in states):
            break
        time.sleep(2)
    return times


if listen:
    with connect(ids["db"], Path(tmp), project) as db:
        query="SELECT pid FROM pg_stat_activity WHERE application_name IN ('mzt_worker_wake','mzt_mail_wake')"
        before=set(db.execute(query).fetchall())
        assert len(before)==2
        start=time.monotonic()
        for pid in before:
            assert db.execute("SELECT pg_terminate_backend(%s,2000)",pid).fetchone()[0]
        observe("disconnect",start,200,60,sorted(listen))
        after=set(db.execute(query).fetchall())
        assert len(after)==2 and before.isdisjoint(after)
start=time.monotonic()
docker("stop","-t","25",ids["db"])
with ThreadPoolExecutor(max_workers=1) as monitor:
    docker_state=monitor.submit(health,"unhealthy",start,145)
    observe("loss",start,503,40,routes)
    record("unhealthy",docker_state.result())
start=time.monotonic()
docker("start",ids["db"])
with ThreadPoolExecutor(max_workers=1) as monitor:
    docker_state=monitor.submit(health,"healthy",start,150)
    observe("recovery",start,200,60,routes)
    record("healthy",docker_state.result())
codes={}
for name in routes:
    logs=sp.run(["docker","logs",ids[name]],stdout=sp.PIPE,stderr=sp.STDOUT,check=True).stdout
    codes[name]=logs.count(b"P1017")
record("visible-P1017",codes)
for name in ["worker","notifications","billing"]:
    start=time.monotonic()
    docker("stop","-t","30",ids[name])
    assert docker("inspect","-f","{{.State.ExitCode}}:{{.State.OOMKilled}}",ids[name])=="0:false"
    docker("start",ids[name])
    observe("restart-"+name,start,200,60,[name])
assert len(results["healthy"])==len(results["unhealthy"])==len(routes)
assert results["loss"]["final"]==[503]*5 and results["recovery"]["final"]==[200]*5
assert set(results["recovery"]["listener"])==listen
for name in ["worker","notifications","billing"]:
    assert results["restart-"+name]["final"]==[200]
    if name in listen:
        assert name in results["restart-"+name]["listener"]

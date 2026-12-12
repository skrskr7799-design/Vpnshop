"""Disposable Single only. A single slice covers every measured container."""
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPSConnection
from pathlib import Path
import json
import math
import ssl
import statistics
import subprocess as sp
import sys
import time

import psycopg

sys.path.insert(0, str(Path(__file__).resolve().parents[2]/"scripts"))
from runtime_observe import cgroup, counters

parent = Path("/sys/fs/cgroup/rte08.slice")


def docker(*args):
    return sp.check_output(["docker", *args], text=True).strip()


def discover(project):
    assert project.startswith("mzt-ci-single-")
    services = dict(line.split() for line in docker("ps", "--filter", "label=com.docker.compose.project="+project,
                    "--format", '{{.Label "com.docker.compose.service"}} {{.ID}}').splitlines())
    driver = docker("ps", "--filter", "label=rte08.driver="+project, "-q")
    if not driver and "mock" in sys.argv:
        raise RuntimeError("fixture driver exited")
    if driver:
        services["driver"] = driver
    return services


def connect(identity, tmp, project):
    networks = json.loads(docker("inspect", "-f", "{{json .NetworkSettings.Networks}}", identity))
    host = networks[project+"_migration-db"]["IPAddress"]
    assert host and project.startswith("mzt-ci-single-")
    return psycopg.connect(host=host, dbname="vpnshop", password=(tmp/"db_superuser").read_text().strip(),
                           user="postgres", autocommit=True, connect_timeout=3)


def distribution(values):
    v = sorted(values)
    return [round(x, 4) for x in (statistics.mean(v), *(v[math.ceil(len(v)*q)-1] for q in (.5,.95,.99,1)))] if v else []


def snapshot(path, full):
    if not full:
        return {"cpu":int((path/"cpu.stat").read_text().split()[1])}
    row = counters(path)
    row["memory"] = int((path/"memory.current").read_text())
    row["threads"] = int((path/"pids.current").read_text())
    pids = (path/"cgroup.procs").read_text().split()
    row.update(processes=len(pids), rss=0, pss=0)
    for pid in pids:
        try:
            for line in Path(f"/proc/{pid}/smaps_rollup").read_text().splitlines():
                if line.startswith(("Rss:", "Pss:")):
                    row[line[:3].lower()] += int(line.split()[1])*1024
        except (FileNotFoundError, ProcessLookupError):
            pass
    return row


def stats(rows, name):
    data = [r[1][name] for r in rows]
    stats = {}
    for stride in (1,10):
        cpu = [(data[i]["cpu"]-data[i-stride]["cpu"])/10000/(rows[i][0]-rows[i-stride][0])
               for i in range(stride,len(rows),stride)]
        stats[str(stride)] = distribution(cpu)
    stats["seconds"] = round((data[-1]["cpu"]-data[0]["cpu"])/1e6,3)
    for k in ("memory","rss","pss","processes","threads"):
        stats[k] = distribution([r[k]/(2**20 if k in ("memory","rss","pss") else 1) for r in data[::10]])
    for k in ("rbytes","wbytes","throttled","throttles"):
        stats[k] = data[-1][k]-data[0][k]
    return stats


def peaks(rows):
    groups = []
    previous = False
    for (a, old), (b, new) in zip(rows,rows[1:]):
        use = {k:(v["cpu"]-old[k]["cpu"])/10000 for k,v in new.items()}
        value = use.pop("total")/(b-a)
        if value >= 50:
            if not previous:
                groups.append([a,0,0,{}])
            g = groups[-1]
            g[1] += b-a
            g[2] = max(g[2],value)
            for k,c in use.items():
                g[3][k] = g[3].get(k,0)+c
        previous = value >= 50
    return groups


class Traffic:
    def __init__(self, tmp):
        self.tmp = tmp
        self.context = ssl.create_default_context(cafile=str(tmp/"ca.crt"))
        self.cookies = {"admin":"; ".join("=".join(l.split("\t")[-2:]) for l in
            (tmp/"cookies").read_text().splitlines() if l.count("\t")==6)}
        self.login()

    def login(self):
        conn = HTTPSConnection("public.mzt.test",18443,context=self.context,timeout=8)
        conn.request("POST","/api/auth/login",(self.tmp/"login").read_bytes(),
                     {"Origin":"https://public.mzt.test:18443","Content-Type":"application/json"})
        res = conn.getresponse()
        assert res.status == 200, res.status
        self.cookies["public"] = "; ".join(v.split(";")[0] for k,v in res.getheaders() if k.lower()=="set-cookie")
        res.read()
        conn.close()

    def get(self, zone, path, started):
        start = time.monotonic()
        conn = HTTPSConnection(zone+".mzt.test",18443 if zone=="public" else 18444,context=self.context,timeout=6)
        try:
            conn.request("GET",path,headers={"Cookie":self.cookies[zone]})
            res = conn.getresponse()
            res.read()
            status = res.status
        except OSError:
            status = 0
        finally:
            conn.close()
        return [start-started,zone,path,status,(time.monotonic()-start)*1000]


def produce(db, scenario, start, duration, tmp, candidate):
    traffic = Traffic(tmp) if scenario in ("ordinary","parallel","backlog","control","overlap") else None
    period,size,delay = {"rare":(7.1,1,0),"dense":(.55,1,1700),"busy":(.4,1,0),"backlog":(45,60,0),"overlap":(45,60,0)}.get(scenario,(1,0,0))
    aligned = scenario in ("control","overlap")
    burst = 12 if aligned or scenario=="parallel" else 1
    def deadline(index):
        if aligned:
            return (index//3)*45 + .05 + .18*(index%3)
        return index*(10 if burst>1 else 1)
    batch = tick = 0
    requests = []
    renewed = False
    with ThreadPoolExecutor(max_workers=32) as pool:
        while True:
            t = time.monotonic()-start
            if t >= duration:
                break
            if size and t >= batch*period and batch*period < duration-(5 if duration<100 else 35):
                prefix = f"{scenario}-{batch}-"
                with db.transaction():
                    db.execute("""INSERT INTO "Plan"(id,code,name,"deviceLimit")
                        SELECT %s || i,%s || i,'Fixture',5 FROM generate_series(1,%s) i""",(prefix,prefix,size))
                    db.execute("""WITH added AS (INSERT INTO "OfferPublication"(id,"planId","planRevision","actorId",
                       name,"deviceLimit","durationMonths",currency,"amountMinor","dueAt")
                       SELECT %s||i,%s||i,0,(SELECT id FROM "User" WHERE role='OWNER' LIMIT 1),
                       'Fixture',5,1,'RUB',15000,clock_timestamp()+%s*interval '1 ms'
                       FROM generate_series(1,%s) i RETURNING id,xmin)
                       INSERT INTO written SELECT id,%s,xmin FROM added""",(prefix,prefix,delay,size,batch))
                    if candidate:
                        db.execute("SELECT pg_notify('mzt_worker_wake','p')")
                batch += 1
            if traffic and t >= 780 and not renewed:
                traffic.login()
                renewed = True
            if traffic and t >= deadline(tick) and deadline(tick) < duration-1:
                for zone,path in [("public","/api/me/subscription"),("admin","/api/me")]:
                    for _ in range(burst):
                        requests.append(pool.submit(traffic.get,zone,path,start))
                    if not aligned and tick%10==0:
                        requests.append(pool.submit(traffic.get,zone,"/login",start))
                tick += 1
            time.sleep(max(.001,min(.2,batch*period-t if size and batch*period < duration-(5 if duration<100 else 35) else 1,
                                    deadline(tick)-t if traffic and deadline(tick) < duration-1 else 1)))
    return batch*size,[r.result() for r in requests]


def measure(scenario, variant, duration, out, tmp, project):
    ids = discover(project)
    quota, period = map(int,(parent/"cpu.max").read_text().split())
    assert quota==2*period and int((parent/"memory.max").read_text())==4*1024**3
    paths = {s:cgroup(v) for s,v in ids.items()}
    assert all(p.parent==parent for p in paths.values())
    assert ("billing" in ids) == (variant=="baseline" or scenario!="clean")
    assert {"public-api","admin-api","worker","notifications","db","web","admin","admin-edge","public-edge",
            "exporter","prometheus","alertmanager","alert-sink"} <= ids.keys()
    images = {k:docker("inspect","-f","{{.Image}}",v) for k,v in ids.items()}
    sizes = {k:int(docker("image","inspect","-f","{{.Size}}",i)) for k,i in images.items()}
    paths["total"]=parent
    db = connect(ids["db"], tmp, project)
    db.execute('CREATE TEMP TABLE written(id text, batch int, writer xid)')
    if scenario in ("rare","busy","dense"):
        db.execute("""INSERT INTO "User"(id,role,"updatedAt") VALUES ('rte-owner','OWNER',now()) ON CONFLICT DO NOTHING;
          INSERT INTO "StaffCredential"("userId",username,"passwordHash") VALUES ('rte-owner','fixture','unused-fixture') ON CONFLICT DO NOTHING""")
    db.execute("SELECT pg_stat_statements_reset()")
    if scenario=="mock":
        docker("exec",ids["driver"],"touch","/tmp/go")
    epoch = time.time()
    start = time.monotonic()
    rows=[]
    with ThreadPoolExecutor(max_workers=1) as pool:
        task=pool.submit(produce,db,scenario,start,duration,tmp,variant=="candidate")
        for i in range(duration*10+1):
            time.sleep(max(0,start+i/10-time.monotonic()))
            t=time.monotonic()-start
            sample={s:snapshot(path,False) for s,path in paths.items()}
            if i%10==0:
                for s,path in paths.items():
                    sample[s]={**snapshot(path,True), **sample[s]}
            if i%10==0:
                for k in ("rss","pss","processes"):
                    sample["total"][k]=sum(r[k] for s,r in sample.items() if s!="total")
            rows.append([t,sample])
        count,http=task.result()
    sql=db.execute("""SELECT coalesce(rolname,'other'),sum(calls)::bigint,sum(shared_blks_hit)::bigint,
        sum(shared_blks_read)::bigint,sum(shared_blks_dirtied)::bigint,sum(total_exec_time)
        FROM pg_stat_statements s LEFT JOIN pg_roles r ON r.oid=s.userid GROUP BY 1""").fetchall()
    connections=db.execute("""SELECT usename,count(*),count(*) FILTER(WHERE application_name IN ('mzt_worker_wake','mzt_mail_wake'))
        FROM pg_stat_activity WHERE starts_with(usename,'mzt_') GROUP BY 1""").fetchall()
    jobs=db.execute("""SELECT batch,status,extract(epoch FROM ("finishedAt"-"dueAt"))::float*1000,
        extract(epoch FROM (pg_xact_commit_timestamp(p.xmin)-pg_xact_commit_timestamp(writer)))::float*1000,
        extract(epoch FROM pg_xact_commit_timestamp(writer))::float - %s
        FROM written JOIN "OfferPublication" p USING(id) ORDER BY batch,id""",(epoch,)).fetchall()
    # Match PostgreSQL namespace PIDs to host tasks without exporting identifiers.
    listeners=dict(db.execute("""SELECT pid,application_name FROM pg_stat_activity
        WHERE application_name IN ('mzt_worker_wake','mzt_mail_wake')""").fetchall())
    listener_pss={}
    for pid in (paths["db"]/"cgroup.procs").read_text().split():
        try:
            ns=int(next(l for l in Path(f"/proc/{pid}/status").read_text().splitlines() if l.startswith("NSpid:")).split()[-1])
            if ns in listeners:
                listener_pss[listeners[ns]]=int(next(l for l in Path(f"/proc/{pid}/smaps_rollup").read_text().splitlines()
                                                    if l.startswith("Pss:")).split()[1])
        except (FileNotFoundError,ProcessLookupError):
            pass
    db.close()
    groups=peaks(rows)
    report=dict(seconds=rows[-1][0],variant=variant,name=scenario,components={k:stats(rows,k) for k in paths},
                sql=sql,listenerKiB=listener_pss,connections=connections,images=images,sizes=sizes,peakCount=len(groups),
                peakDuration=distribution([g[1] for g in groups]),jobs=len(jobs),expected=count)
    for key,data in [("samples",rows),("jobs",jobs),("http",http),("peaks",groups),("summary",report)]:
        (out/f"{scenario}-{key}.json").write_text(json.dumps(data,separators=(",",":")))
    assert len(jobs)==count and all(r[1]=="PUBLISHED" and r[2]>=0 and r[3]>=0 for r in jobs)
    report.update(lag=distribution([r[2] for r in jobs]),drain=distribution([max(r[3] for r in jobs if r[0]==b)
                  for b in {r[0] for r in jobs}]))
    for zone in ("public","admin"):
        lat=[r[4] for r in http if r[1]==zone and r[2].startswith("/api/")]
        report[zone]=[len(lat),distribution(lat)]
    report["errors"]=sum(r[3]!=200 for r in http)
    (out/f"{scenario}-summary.json").write_text(json.dumps(report))
    total=report["components"]["total"]
    print(f"::notice title={scenario}::"+json.dumps([total["1"],total["10"],total["memory"][0],
          sum(r[1] for r in sql),len(groups),report["lag"],report["drain"],report["public"],report["admin"],report["errors"]]))
    if report["errors"]:
        print("::error::HTTP status "+str(sorted({(r[1],r[2],r[3]) for r in http if r[3]!=200})))
    if scenario in ("control","overlap"):
        assert len(http)==1440
    assert not report["errors"], sorted({r[3] for r in http})


if __name__=="__main__":
    name,variant,seconds,out,tmp,project=sys.argv[1:]
    try:
        measure(name,variant,int(seconds),Path(out),Path(tmp),project)
    except Exception as exc:
        import traceback
        print(f"::error title={name}::{type(exc).__name__} at " + str([(f.name,f.lineno) for f in traceback.extract_tb(exc.__traceback__)[-5:]]))
        raise

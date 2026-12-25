#!/usr/bin/env python3
"""RLP-05A: real candidate deployment, legacy/enabled matched short windows.

Only on an exclusive GitHub-hosted runner. Synthetic actors, no provider writes.
Same-host private Split Core/Edge transport, not external-host qualification.
"""
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from http.cookies import SimpleCookie
from pathlib import Path
import http.client
import json
import math
import os
import re
import shutil
import subprocess
import tempfile
import time
import uuid

import preflight
from oc01_acceptance import Fixture, LocalTLS, CORE_IP, HOST, PORT, ORIGIN, ROOT, HERE, require, run

SHOP = "shop.example.test"
SHOP_PORT = 18443
SHOP_ORIGIN = f"https://{SHOP}:{SHOP_PORT}"
SLICE = "rlp05.slice"
CG = Path("/sys/fs/cgroup") / SLICE
LINK_NET = "172.30.90.0/28"
LINK_API, LINK_EDGE = "172.30.90.2", "172.30.90.3"


def emit(**row):
    print("RLP05 " + json.dumps(row, sort_keys=True), flush=True)


def output(*args):
    return run(*args, capture_output=True).stdout.strip()


def kv(path):
    return {key: int(value) for key, value in (line.split() for line in path.read_text().splitlines())}


@contextmanager
def envelope():
    unit = Path("/run/systemd/system") / SLICE
    require(not unit.exists() and not CG.exists(), "Refuse an existing RLP-05 slice")
    run("sudo", "-n", "tee", str(unit), input="[Slice]\nCPUQuota=200%\nMemoryMax=4G\nMemorySwapMax=0\n",
        stdout=subprocess.DEVNULL)
    try:
        run("sudo", "-n", "systemctl", "daemon-reload")
        run("sudo", "-n", "systemctl", "start", SLICE)
        quota, period = map(int, (CG / "cpu.max").read_text().split())
        require(quota == 2 * period and (CG / "memory.max").read_text().strip() == "4294967296"
                and (CG / "memory.swap.max").read_text().strip() == "0", "Unexpected resource envelope")
        yield
    finally:
        run("sudo", "-n", "systemctl", "stop", SLICE)
        run("sudo", "-n", "rm", "-f", str(unit))
        run("sudo", "-n", "systemctl", "daemon-reload")


def add_limits(command, env, folder, *, core=False):
    conf = json.loads(run(*command, "--profile", "*", "config", "--format", "json",
                          env=env, capture_output=True).stdout)
    override = {"services": {name: {"cgroup_parent": SLICE} for name in conf["services"]}}
    if core:
        # Explicit private Docker link: actual edge peer, no arbitrary trustProxy.
        override["networks"] = {"core-link": {"ipam": {"config": [{"subnet": LINK_NET}]}}}
        override["services"]["public-api"]["networks"] = {"core-link": {"ipv4_address": LINK_API}}
    path = folder / "rlp05-envelope.json"
    path.write_text(json.dumps(override))
    return command + ["-f", str(path)]


def validate_members(project):
    ids = output("docker", "ps", "-q", "--filter", "label=com.docker.compose.project=" + project).splitlines()
    require(ids, "Disposable project has no running containers")
    for identity in ids:
        pid = int(output("docker", "inspect", "-f", "{{.State.Pid}}", identity))
        membership = Path(f"/proc/{pid}/cgroup").read_text()
        require(f"/{SLICE}/" in membership, "Container escaped common resource envelope")
        require(output("docker", "inspect", "-f", "{{.State.OOMKilled}}", identity) == "false",
                "Container killed by memory limit")
    return len(ids)


class Edge:
    def __init__(self, core):
        self.project = "mzt-ci-rlp-edge-" + uuid.uuid4().hex[:10]
        folder = core.folder / "edge"
        folder.mkdir(mode=0o700)
        secrets = folder / "secrets"
        secrets.mkdir(mode=0o700)
        for name in ("public_cert", "public_key"):
            shutil.copy2(core.folder / "secrets" / name, secrets / name)
        revision = output("git", "-C", str(ROOT), "rev-parse", "HEAD")
        images = {"EDGE_IMAGE": f"mzt-ci-edge:{revision}", "WEB_IMAGE": f"mzt-ci-web:{revision}"}
        values, modules, flags = preflight.design("edge", {
            "MZT_DEPLOY_ENV": "staging", "PUBLIC_HOST": SHOP, "PUBLIC_BIND_IP": "127.0.0.1",
            "PUBLIC_TLS_PORT": str(SHOP_PORT), "LINK_MODE": "private", "CORE_API_ADDR": LINK_API + ":3000",
        }, secrets)
        command, self.env, conf = preflight.compose(values, "edge", modules, secrets, images, self.project, True)
        preflight.hardened(conf, True)
        preflight.validate_topology(conf, "edge", values, flags, modules)
        preflight.verify_secrets(conf, "edge", values, flags, secrets, None)
        for name, _, _, _, _, owner, _, _ in preflight.schema_inventory():
            if name in conf["secrets"]:
                run("sudo", "-n", "chown", owner, str(secrets / name))
        self.command = add_limits(command, self.env, folder)
        self.core = core

    def dc(self, *args, **kwargs):
        return run(*self.command, *args, env=self.env, **kwargs)

    def start(self):
        self.dc("up", "-d", "web", "public-edge")
        identity = self.dc("ps", "-q", "public-edge", capture_output=True).stdout.strip()
        require(identity, "Missing real split public edge")
        # An isolated Docker bridge models the private transport. No public listener
        # or external network/credential is contacted.
        run("docker", "network", "connect", "--ip", LINK_EDGE, self.core.project + "_core-link", identity)
        validate_members(self.project)

    def close(self):
        # Remove the connected edge before Core destroys its private bridge.
        self.dc("down", "-v", "--remove-orphans", stdout=subprocess.DEVNULL)


def request(fixture, realm, path, *, method="GET", cookie="", body=None, extra=None):
    host, port, origin = (SHOP, SHOP_PORT, SHOP_ORIGIN) if realm == "public" else (HOST, PORT, ORIGIN)
    headers = {"Host": f"{host}:{port}", "Origin": origin}
    if cookie:
        headers["Cookie"] = cookie
    if body is not None:
        headers["Content-Type"] = "application/json"
    if extra:
        headers.update(extra)
    connection = LocalTLS(host, port, context=fixture.context, timeout=10)
    start = time.monotonic()
    try:
        connection.request(method, path, None if body is None else json.dumps(body), headers)
        response = connection.getresponse()
        raw = response.read(1024*1024+1)
        require(len(raw) <= 1024*1024, "Unexpected oversized fixture response")
        data = json.loads(raw) if raw and "application/json" in response.headers.get("Content-Type", "") else None
        return response.status, data, response.headers, (time.monotonic()-start)*1000
    finally:
        connection.close()


def expect(fixture, realm, path, code=200, **kwargs):
    result = request(fixture, realm, path, **kwargs)
    require(result[0] == code, f"{fixture.role} {realm} {path}: expected {code}, received {result[0]}")
    return result


def login_customer(fixture, email, password):
    result = expect(fixture, "public", "/api/auth/login", method="POST",
                    body={"email": email, "password": password})
    cookie = SimpleCookie()
    for item in result[2].get_all("Set-Cookie", []):
        cookie.load(item)
    access = cookie["vpn_at"]
    require(access["secure"] and access["httponly"] and access["samesite"].lower() == "lax",
            "Unexpected public access cookie policy")
    return "; ".join(f"{name}={value.value}" for name, value in cookie.items() if value.value)


def customers(fixture):
    # Direct setup of synthetic verified rows, not an authentication bypass:
    # both sessions are issued by the real HTTP password login route.
    password = "synthetic-" + uuid.uuid4().hex
    hashed = fixture.dc("exec", "-T", "public-api", "node", "-e",
        'const {hash}=require("@node-rs/argon2");const p=require("fs").readFileSync(0,"utf8");'
        'hash(p,{memoryCost:19456,timeCost:2,parallelism:1}).then(x=>console.log(x)).catch(()=>process.exit(1))',
        input=password, capture_output=True).stdout.strip()
    require(re.fullmatch(r"\$argon2id\$[A-Za-z0-9=,+/$]+", hashed) is not None, "Fixture password hash unavailable")
    rows = []
    for i in range(2):
        actor, identity = str(uuid.uuid4()), str(uuid.uuid4())
        email = f"rlp05-{i}@example.invalid"
        rows.append((actor, email))
        sql = f"""
        INSERT INTO "User"(id,email,"emailVerifiedAt","updatedAt") VALUES ('{actor}','{email}',now(),now());
        INSERT INTO "AuthIdentity"(id,"userId",provider,"providerId","passwordHash","verifiedAt")
        VALUES ('{identity}','{actor}','EMAIL','{email}','{hashed}',now());
        """
        fixture.dc("exec", "-T", "db", "psql", "-Xq", "-U", "postgres", "-d", "vpnshop", "-v", "ON_ERROR_STOP=1",
                   input=sql, capture_output=True)
    cookies = [login_customer(fixture, email, password) for actor, email in rows]
    for (actor, email), cookie in zip(rows, cookies):
        body = expect(fixture, "public", "/api/auth/me", cookie=cookie)[1]
        require(body["user"]["id"] == actor, "Wrong live customer identity")
    return cookies, rows, password


def distribution(values):
    values = sorted(values)
    return {k: round(values[math.ceil(q*len(values))-1], 3) for k, q in
            (("p50", .5), ("p95", .95), ("p99", .99), ("max", 1))} if values else {}


def samples(fixture, realm, path, cookie, total, width, enabled):
    started = time.monotonic()
    def one(_):
        status, body, headers, ms = request(fixture, realm, path, cookie=cookie)
        if status != 200:
            require(enabled and status in (429, 503), "Unexpected controlled-read response")
            code = "RATE_LIMIT_EXCEEDED" if status == 429 else "ADMISSION_CAPACITY"
            require(body == {"error": {"code": code}}, "Wrong admission error envelope")
            require(headers.get("Retry-After", "").isdigit() and 1 <= int(headers["Retry-After"]) <= 60,
                    "Invalid admission Retry-After through edge")
        return status, ms
    with ThreadPoolExecutor(max_workers=width) as pool:
        results = list(pool.map(one, range(total)))
    counts = Counter(status for status, _ in results)
    emit(role=fixture.role, realm=realm, phase="burst", enabled=enabled, offered=total, counts=dict(counts),
         seconds=round(time.monotonic()-started, 3),
         latency_by_status={code: distribution([ms for status, ms in results if status == code]) for code in counts})
    require(counts[200] > 0, "No admitted traffic")
    if enabled:
        require(counts[429] > 0, "No observed verified quota rejection in bounded burst")
    else:
        require(counts == {200: total}, "Legacy control changed ordinary behavior")
    return counts


def measurements(fixture, cookies, enabled):
    # Matched paced quiet loads, equal counts and endpoints. No automatic
    # mutation retry. Measure the common cgroup, not only API processes.
    started = time.monotonic()
    before, db_before = kv(CG / "cpu.stat"), fixture.transactions()
    memory = []
    latencies = {"public": [], "admin": []}
    for second in range(24):
        time.sleep(max(0, started+second-time.monotonic()))
        latencies["public"].append(expect(fixture, "public", "/api/auth/me", cookie=cookies[0])[3])
        latencies["admin"].append(expect(fixture, "admin", "/api/me", cookie=fixture.cookie)[3])
        memory.append(int((CG/"memory.current").read_text()))
    time.sleep(max(0, started+24-time.monotonic()))
    after = kv(CG / "cpu.stat")
    emit(role=fixture.role, enabled=enabled, phase="paced", seconds=round(time.monotonic()-started, 3),
         counts={key:len(v) for key,v in latencies.items()}, latency={key:distribution(v) for key,v in latencies.items()},
         cpu_usec=after["usage_usec"]-before["usage_usec"],
         throttled_usec=after.get("throttled_usec",0)-before.get("throttled_usec",0),
         sampled_memory_peak=max(memory), db_transactions=fixture.transactions()-db_before)
    fixture.worker_ready()


def prom_value(fixture, expression):
    def read():
        try:
            return [fixture.prom(expression)]
        except subprocess.CalledProcessError:
            return None
    return fixture.wait(read, "Prometheus series not observed", timeout=90)[0]


def metrics(fixture, enabled, counts=None):
    for realm in ("public", "admin"):
        job = realm + "-api"
        select = f'job="{job}"'
        # All series including zero-valued disabled policies. Fixed schema only.
        n = prom_value(fixture, f'count({{__name__=~"mzt_admission_.*|mzt_http_selected_status_total",{select}}})')
        require(n == 35, "Admission metric series cardinality changed")
        for policy in ("verified_read", "password"):
            value = prom_value(fixture, f'mzt_admission_policy_enabled{{{select},policy="{policy}"}}')
            require(value == int(enabled), "Incorrect enabled mode in actual scrape")
        if counts is not None:
            denied = prom_value(fixture, f'mzt_admission_read_decisions_total{{{select},stage="actor",outcome="quota"}}')
            require(denied >= counts[realm][429] if enabled else denied == 0, "Scraped quota counter does not cover HTTP evidence")
            require(prom_value(fixture, f'mzt_admission_lane_active{{{select},lane="read_handler"}}') == 0,
                    "Handler lane did not recover")
        emit(role=fixture.role, enabled=enabled, phase="scrape", realm=realm, series=n, quota=None if counts is None else denied)


def diagnostic_pressure(fixture, enabled, cookie):
    # RLP-05C regression: ordinary source saturation must not block healthy
    # probes in either realm; probes themselves remain bounded.
    time.sleep(61)
    for realm, actor, identity_path, total in (
        ("public", cookie, "/api/auth/me", 135),
        ("admin", fixture.cookie, "/api/me", 315),
    ):
        expect(fixture, realm, "/api/ready")
        before = fixture.transactions()
        started = time.monotonic()
        def ordinary(_):
            status, _, headers, ms = request(fixture, realm, "/api/config")
            require(status in (200, 429), "Unexpected status during ordinary source pressure")
            if status == 429:
                require(headers.get("Retry-After", "").isdigit(), "Missing legacy Retry-After")
            return status, ms
        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(ordinary, range(total)))
        counts = Counter(status for status, _ in results)
        require(counts[200] > 0 and counts[429] > 0, "Ordinary budget was not saturated")
        health = request(fixture, realm, "/api/health")[0]
        ready = request(fixture, realm, "/api/ready")[0]
        selected = request(fixture, realm, identity_path, cookie=actor)[0]
        # Diagnostic admission cannot become a bypass for other routes.
        require(selected == (200 if enabled else 429), "Ordinary/selected source budget changed")
        emit(role=fixture.role, realm=realm, enabled=enabled, phase="diagnostic_pressure",
             gate="PASS_SAME_SOURCE_CASE" if health == ready == 200 else "FAIL",
             ordinary_counts=dict(counts), edge_health=health, edge_ready=ready,
             selected_live_actor=selected, seconds=round(time.monotonic()-started,3),
             db_transactions=fixture.transactions()-before,
             latency_by_status={code:distribution([ms for st,ms in results if st == code]) for code in counts})
        require(health == ready == 200, "Healthy edge diagnostics starved by ordinary source budget")

        # Direct probe pressure is separately bounded, and exhausting health
        # cannot exhaust readiness. The actual loopback probe is independent.
        for path, offered in (("/api/health",20),("/api/ready",12)):
            statuses = Counter()
            for _ in range(offered):
                status, body, headers, _ = request(fixture, realm, path)
                require(status in (200,429), "Unexpected sequential diagnostic response")
                if status == 429:
                    require(body == {"error":{"code":"RATE_LIMIT_EXCEEDED"}}
                            and headers.get("Retry-After","").isdigit(), "Incorrect diagnostic quota contract")
                statuses[status] += 1
            require(statuses[200] and statuses[429], "Unbounded or unavailable diagnostic lane")
            emit(role=fixture.role,realm=realm,enabled=enabled,phase="diagnostic_quota",path=path,counts=dict(statuses))
        service = realm + "-api"
        prefix = "http://127.0.0.1:3000/api/" if realm == "public" else "http://127.0.0.1:3001/"
        local = fixture.dc("exec", "-T", service, "node", "-e",
            'Promise.all(["health","ready"].map(async p=>(await fetch(process.argv[1]+p,{signal:AbortSignal.timeout(3000)})).status))'
            '.then(x=>console.log(JSON.stringify(x))).catch(()=>process.exit(1))',
            prefix,capture_output=True).stdout.strip()
        local_status = json.loads(local)
        require(local_status == [200,200], "Loopback diagnostics starved by edge pressure")
        fixture.worker_ready()
        emit(role=fixture.role,realm=realm,enabled=enabled,phase="diagnostic_local",statuses=local_status)
    time.sleep(61)
    for realm,actor,identity_path in (("public",cookie,"/api/auth/me"),("admin",fixture.cookie,"/api/me")):
        expect(fixture,realm,"/api/health")
        expect(fixture,realm,"/api/ready")
        expect(fixture,realm,identity_path,cookie=actor)
        emit(role=fixture.role,realm=realm,enabled=enabled,phase="diagnostic_recovery",result="PASS")
    fixture.worker_ready()


def exercise(fixture, enabled):
    fixture.login()
    expect(fixture, "public", "/api/ready")
    expect(fixture, "public", "/api/metrics", 404)
    expect(fixture, "admin", "/api/metrics", 404)
    cookies, rows, password = customers(fixture)
    expect(fixture, "public", "/api/auth/me", 401)
    expect(fixture, "admin", "/api/me", 401, cookie=cookies[0])
    metrics(fixture, enabled)
    measurements(fixture, cookies, enabled)
    # Fresh actor allowance after paced work; legacy fixed-window default
    # also resets. No frozen clocks or injected handlers in this run.
    time.sleep(61)
    public = samples(fixture, "public", "/api/auth/me", cookies[0], 90, 4, enabled)
    # Another live actor on the same network must not inherit the noisy budget.
    for _ in range(12):
        expect(fixture, "public", "/api/auth/me", cookie=cookies[1])
    expect(fixture, "public", "/api/health")
    admin = samples(fixture, "admin", "/api/me", fixture.cookie, 150, 2, enabled)
    fixture.worker_ready()
    if enabled:
        time.sleep(2)
    expect(fixture, "public", "/api/auth/me", cookie=cookies[0])
    expect(fixture, "admin", "/api/me", cookie=fixture.cookie)
    # Financial restriction remains in its legacy path: no order or payment
    # may be created when payment provider admission is disabled.
    financial = expect(fixture, "public", "/api/orders", 503, method="POST", cookie=cookies[1],
                       body={"offerVersionId":str(uuid.uuid4())}, extra={"Idempotency-Key":str(uuid.uuid4())})
    require(financial[1] == {"error":{"code":"PAYMENTS_DISABLED"}}, "Financial restriction changed")
    count = fixture.dc("exec", "-T", "db", "psql", "-XqAt", "-U", "postgres", "-d", "vpnshop",
                       "-v", "ON_ERROR_STOP=1", "-c",
                       'SELECT (SELECT count(*) FROM "Order") + (SELECT count(*) FROM "Payment")',
                       capture_output=True).stdout.strip()
    require(count == "0", "Unexpected financial write in disabled fixture")
    # Real and dummy password paths remain indistinguishable on bad secrets.
    for email in (rows[0][1], "rlp05-missing@example.invalid"):
        r = expect(fixture, "public", "/api/auth/login", 401, method="POST", body={"email":email,"password":password+"wrong"})
        require(r[1] == {"error":{"code":"INVALID_CREDENTIALS"}}, "Password anti-enumeration contract changed")
    # Actual native work burst with bad credentials, never a real user's account.
    # Six extra calls, within the existing ten-attempt login route policy.
    def bad_login(index):
        email = rows[0][1] if index % 2 == 0 else "rlp05-missing@example.invalid"
        status, data, headers, ms = request(fixture, "public", "/api/auth/login", method="POST",
                                            body={"email":email,"password":password+"wrong"})
        if status == 503:
            require(enabled and data == {"error":{"code":"ADMISSION_CAPACITY"}}
                    and headers.get("Retry-After") == "1", "Unexpected password refusal")
        else:
            require(status == 401 and data == {"error":{"code":"INVALID_CREDENTIALS"}},
                    "Unexpected login result or anti-enumeration change")
        return status, ms
    with ThreadPoolExecutor(max_workers=6) as pool:
        outcomes = list(pool.map(bad_login, range(6)))
    emit(role=fixture.role, enabled=enabled, phase="password_burst",
         counts=dict(Counter(status for status, _ in outcomes)),
         latency_by_status={code:distribution([ms for st,ms in outcomes if st == code])
                            for code in set(st for st,_ in outcomes)})
    # Real native timing is not deterministic: a burst without refusal is
    # recorded rather than represented as proof that the lane was saturated.
    # Wait one actual Prometheus scrape period before counter comparison.
    time.sleep(35)
    metrics(fixture, enabled, {"public":public,"admin":admin})
    fixture.worker_ready()
    require(prom_value(fixture, 'mzt_worker_progress_ready{job="worker"}') == 1, "Worker progress scrape not ready")
    expect(fixture, "public", "/api/ready")
    expect(fixture, "admin", "/api/me", cookie=fixture.cookie)
    expect(fixture, "public", "/api/auth/logout", 204, method="POST", cookie=cookies[1])
    expect(fixture, "public", "/api/auth/me", 401, cookie=cookies[1])
    emit(role=fixture.role, enabled=enabled, phase="functional", result="PASS")
    diagnostic_pressure(fixture, enabled, cookies[0])


def main():
    require(os.environ.get("GITHUB_ACTIONS") == "true" and os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted",
            "RLP-05 requires a disposable GitHub-hosted runner")
    require(output("docker","info","-f","{{.CgroupDriver}}:{{.CgroupVersion}}") == "systemd:2",
            "Expected Docker cgroup v2 systemd driver")
    os.umask(0o077)
    for role in ("single", "core"):
        # Alternate order between topologies; no shared process or database.
        for enabled in ((False, True) if role == "single" else (True, False)):
            with envelope(), tempfile.TemporaryDirectory(prefix="mzt-rlp05-") as directory:
                if role == "core":
                    run("sudo","-n","ip","address","add",CORE_IP+"/32","dev","lo")
                fixture = edge = None
                try:
                    folder = Path(directory)
                    # The enabled case proves the real absent-setting defaults;
                    # the legacy control verifies explicit disable still works.
                    settings = {} if enabled else {"READ_ADMISSION_MODE":"legacy",
                                "PUBLIC_PASSWORD_ADMISSION_SLOTS":"0", "ADMIN_PASSWORD_ADMISSION_SLOTS":"0"}
                    if role == "core":
                        settings["CORE_PROXY_PEER_IP"] = LINK_EDGE
                    fixture = Fixture(role, folder, settings_overrides=settings)
                    fixture.command = add_limits(fixture.command, fixture.env, folder, core=role=="core")
                    fixture.start()
                    if role == "core":
                        edge = Edge(fixture)
                        edge.start()
                    members = validate_members(fixture.project)
                    # Nginx and real app reachability, no stub upstream.
                    fixture.wait(lambda: expect_ready(fixture), "Public edge did not become ready", timeout=90)
                    exercise(fixture, enabled)
                    validate_members(fixture.project)
                    if edge:
                        validate_members(edge.project)
                    events = kv(CG/"memory.events")
                    require(events["oom"] == 0 and events["oom_kill"] == 0, "Shared slice OOM")
                    emit(role=role, enabled=enabled, phase="envelope", core_members=members,
                         cpu_max=(CG/"cpu.max").read_text().strip(), memory_max=int((CG/"memory.max").read_text()),
                         memory_peak=int((CG/"memory.peak").read_text()), oom=events["oom"], oom_kill=events["oom_kill"])
                finally:
                    try:
                        if edge:
                            edge.close()
                    finally:
                        try:
                            if fixture:
                                fixture.close()
                        finally:
                            if role == "core":
                                run("sudo","-n","ip","address","del",CORE_IP+"/32","dev","lo")
    emit(phase="complete", result="PASS", scope="short enabled/default same-host Single and private Split; independent diagnostic budget in both realms")


def expect_ready(fixture):
    try:
        return request(fixture, "public", "/api/ready")[0] == 200
    except (OSError, http.client.HTTPException, ValueError):
        return False


if __name__ == "__main__":
    main()

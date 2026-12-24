#!/usr/bin/env python3
"""OC-01F: real OWNER, TLS, Compose and Prometheus on an exclusive hosted runner.

No live shop, external providers, published ports for monitoring, or private design sources.
Short same-build measurements are descriptive, not RM-06 or a production capacity gate.
"""
import base64
import hmac
import http.client
import json
import math
import os
from pathlib import Path
import socket
import ssl
import statistics
import subprocess
import tempfile
import time
import uuid
from http.cookies import SimpleCookie

import preflight
from test_v2_compose import synthetic_material

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
HOST = "admin.example.test"
PORT = 18444
ORIGIN = f"https://{HOST}:{PORT}"
API = "/api/operations/metrics/"
CORE_IP = "100.92.0.1"
SERVICES = ("db", "public-api", "admin-api", "worker", "exporter", "prometheus")
WINDOW = 35


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def run(*args, **kwargs):
    return subprocess.run(args, check=True, text=True, **kwargs)


class LocalTLS(http.client.HTTPSConnection):
    def connect(self):
        self.sock = self._context.wrap_socket(
            socket.create_connection(("127.0.0.1", self.port), self.timeout),
            server_hostname=self.host,
        )


class Fixture:
    def __init__(self, role, folder, *, settings_overrides=None):
        self.role = role
        self.cookie = ""
        self.folder = folder
        self.project = "mzt-ci-oc01-" + role + "-" + uuid.uuid4().hex[:10]
        directory = folder / "secrets"
        directory.mkdir(mode=0o700)
        synthetic_material(directory)
        self.context = ssl.create_default_context(cafile=str(directory / "fixture-ca" / "cert"))
        revision = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
        image_names = {
            "APPLICATION_IMAGE": "application", "MIGRATOR_IMAGE": "migrator", "DATABASE_IMAGE": "db",
            "WEB_IMAGE": "web", "ADMIN_IMAGE": "admin", "EDGE_IMAGE": "edge", "BACKUP_IMAGE": "backup",
        }
        require(set(image_names) == preflight.IMAGES, "Candidate image inventory changed")
        release = {key: f"mzt-ci-{name}:{revision}" for key, name in image_names.items()}
        settings = {
            "PUBLIC_ORIGIN": "https://shop.example.test:18443",
            "ADMIN_HOSTNAME": HOST, "ADMIN_ORIGIN": ORIGIN, "ADMIN_BIND_IP": "127.0.0.1",
            "ADMIN_CLIENT_CIDRS": "127.0.0.1/32,172.30.74.1/32", "ADMIN_TLS_PORT": str(PORT),
            "ADMIN_ACCESS_MODE": "local", "ADMIN_2FA_POLICY": "required",
            "MZT_DEPLOY_ENV": "staging", "REMNAWAVE_ENABLED": "false",
        }
        if role == "single":
            settings.update(PUBLIC_HOST="shop.example.test", PUBLIC_BIND_IP="127.0.0.1", PUBLIC_TLS_PORT="18443",
                            MZT_ENABLE_SMTP_EGRESS="1", MAIL_FROM="OC01 <fixture@example.invalid>")
        else:
            settings.update(CORE_LISTEN_IP=CORE_IP, EDGE_PEER_IP="100.92.0.2", LINK_MODE="private")
        settings.update(settings_overrides or {})
        resources = folder / "resources.env"
        resources.write_text("RESOURCE_PROFILE=micro\n")
        values, modules, flags = preflight.design(role, settings, directory)
        self.command, self.env, conf = preflight.compose(
            values, role, modules, directory, release, self.project, True, resources_path=resources,
        )
        preflight.hardened(conf, True)
        preflight.validate_topology(conf, role, values, flags, modules)
        preflight.verify_secrets(conf, role, values, flags, directory, None)
        # Detect a mismatched build tag before any container is started.
        for image in sorted(set(service["image"] for service in conf["services"].values()
                                if service["image"].startswith("mzt-ci-"))):
            run("docker", "image", "inspect", image, stdout=subprocess.DEVNULL)
        for name, _, _, _, _, owner, _, _ in preflight.schema_inventory():
            if name in conf["secrets"]:
                run("sudo", "-n", "chown", owner, str(directory / name))
        self.services = [*SERVICES, "admin", "admin-edge", "billing", "alertmanager", "alert-sink"]
        if role == "single":
            self.services += ["web", "public-edge", "notifications"]

    def dc(self, *args, **kwargs):
        return run(*self.command, *args, env=self.env, **kwargs)

    def start(self):
        self.dc("up", "-d", "--wait", "db")
        self.dc("run", "--rm", "--no-deps", "migrator")
        self.dc("up", "-d", "--wait", "--wait-timeout", "120", *self.services)
        for name in ("admin-api", "prometheus", "exporter", "worker"):
            identity = self.dc("ps", "-q", name, capture_output=True).stdout.strip()
            require(bool(identity), "Missing service " + name)
            require(not run("docker", "port", identity, capture_output=True).stdout.strip(),
                    "Unexpected published internal service " + name)

    def request(self, path, status=200, *, body=None, method="GET", authenticated=True, cookie=None):
        headers = {"Host": f"{HOST}:{PORT}", "Origin": ORIGIN}
        # Fastify rejects an empty body advertised as JSON before reaching logout.
        if body is not None:
            headers["Content-Type"] = "application/json"
        if cookie is not None:
            headers["Cookie"] = cookie
        elif authenticated and self.cookie:
            headers["Cookie"] = self.cookie
        connection = LocalTLS(HOST, PORT, context=self.context, timeout=8)
        try:
            connection.request(method, path, body=None if body is None else json.dumps(body), headers=headers)
            response = connection.getresponse()
            data = response.read(1024 * 1024 + 1)
            require(len(data) <= 1024 * 1024, "Oversized fixture response")
            require(response.status == status, f"{self.role} {path}: expected HTTP {status}, got {response.status}")
            if path.startswith(API):
                require("no-store" in response.headers.get("Cache-Control", ""), "Missing metrics no-store")
            cookie_headers = response.headers.get_all("Set-Cookie", [])
            for raw in cookie_headers:
                parsed = SimpleCookie()
                parsed.load(raw)
                if "vpn_admin" in parsed and parsed["vpn_admin"].value:
                    value = parsed["vpn_admin"]
                    require(value["secure"] and value["httponly"] and value["samesite"].lower() == "strict",
                            "Unsafe administrative cookie")
                    self.cookie = "vpn_admin=" + value.value
            return json.loads(data) if data and status == 200 else None
        finally:
            connection.close()

    def login(self):
        password = "synthetic-" + uuid.uuid4().hex
        self.dc("run", "-T", "--rm", "--no-deps", "admin-local", "bootstrap",
                input=json.dumps({"username": "oc01-owner", "password": password, "correlationId": str(uuid.uuid4())}),
                capture_output=True)
        result = self.request("/api/auth/login", method="POST", body={"username": "oc01-owner", "password": password})
        require(result["step"] == "enroll_2fa", "Expected enrollment of real OWNER")
        stage = {"stageToken": result["stageToken"]}
        secret = self.request("/api/auth/2fa/enroll/start", method="POST", body=stage)["secret"]
        key = base64.b32decode(secret + "=" * (-len(secret) % 8))
        digest = hmac.digest(key, (int(time.time()) // 30).to_bytes(8, "big"), "sha1")
        offset = digest[-1] & 15
        code = f"{(int.from_bytes(digest[offset:offset+4], 'big') & 0x7fffffff) % 1000000:06d}"
        self.request("/api/auth/2fa/enroll/confirm", method="POST", body=stage | {"code": code})
        require(bool(self.cookie) and self.request("/api/me")["user"]["role"] == "OWNER", "Live owner login failed")

    def prom(self, expression):
        # Fixed test expressions only; output is the aggregate, never upstream labels.
        js = """
          const params = new URLSearchParams({query:process.argv[1],timeout:"4s"});
          fetch("http://prometheus:9090/api/v1/query", {method:"POST",body:params,signal:AbortSignal.timeout(6000)})
            .then(async r=>{if(!r.ok)throw Error();return r.json()})
            .then(x=>{const rows=x.data.result;if(rows.length!==1)throw Error();
              const n=Number(rows[0].value[1]);if(!Number.isFinite(n))throw Error();
              console.log(JSON.stringify(n))}).catch(()=>process.exit(1));
        """
        return json.loads(self.dc("exec", "-T", "admin-api", "node", "-e", js, expression, capture_output=True).stdout)

    def snapshot(self):
        return {r["id"]: r for r in self.request(API + "snapshot")["values"]}

    def wait(self, operation, label, timeout=105):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            result = operation()
            if result:
                return result
            time.sleep(6)
        raise RuntimeError(self.role + ": " + label)

    def ready_metrics(self):
        def ready():
            rows = self.snapshot()
            for key in ("up_worker", "up_public-api", "up_admin-api", "postgres_up", "postgres_max_connections", "jobs_ready"):
                if rows[key]["status"] != "available":
                    return None
            if any(rows[key]["value"] != 1 for key in ("up_worker", "up_public-api", "up_admin-api", "postgres_up")):
                return None
            return rows
        return self.wait(ready, "Fresh actual scrape/regular snapshot missing")

    def correlation(self):
        rows = self.ready_metrics()
        for metric, expression in (("postgres_max_connections", 'mzt_postgres_max_connections{job="postgres-operations"}'),
                                   ("jobs_ready", 'mzt_jobs_ready{job="postgres-operations"}')):
            require(rows[metric]["value"] == self.prom(expression), "Aggregate differs from Prometheus: " + metric)
        require(rows["jobs_ready"]["value"] == 0, "Empty fixture must preserve observed zero")
        require(rows["jobs_ready"]["observedAt"] > 0 and rows["jobs_ready"]["lastSuccess"] > 0, "Missing freshness evidence")
        require(rows["panel_observation_age_seconds"]["status"] == "disabled", "Disabled panel misreported")
        if self.role == "core":
            require(rows["up_notifications"]["status"] == "disabled", "Disabled SMTP misreported")
        def history():
            result = self.request(API + "history?metric=jobs_ready&period=900")
            if result["status"] != "available":
                return None
            require(0 < len(result["points"]) <= 720, "Invalid history size")
            require(all(v is None or v == 0 for v in result["points"]), "History differs from constant empty queue")
            return result
        series = self.wait(history, "No historical samples")
        # Instant samples may precede the first completed 30-second range bucket.
        jobs = ("public-api", "admin-api", "worker", "postgres-operations")
        def observed_pulse():
            pulse = self.request(API + "pulse")["result"]
            for job in jobs:
                if job in pulse:
                    require(len(pulse[job]) == 30 and all(v in (None, 0, 1) for v in pulse[job]),
                            "Invalid availability history: " + job)
            missing = [job for job in jobs if 1 not in pulse.get(job, [])]
            if missing:
                print(json.dumps({"role": self.role, "pulse_pending": missing}), flush=True)
                return None
            return pulse
        self.wait(observed_pulse, "No observed availability sample after bounded scrape warmup")
        tiles = self.request(API + "tiles")["result"]
        require(all(len(a) == 12 for a in tiles.values()), "Invalid KPI history")
        print(json.dumps({"role": self.role, "correlation": "PASS", "ready_jobs": 0,
                          "max_connections": rows["postgres_max_connections"]["value"],
                          "history_slots": len(series["points"]), "observed_slots": sum(v is not None for v in series["points"])}), flush=True)

    def boundaries(self):
        for path in ("capabilities", "snapshot", "pulse", "tiles", "history?metric=jobs_ready&period=900"):
            self.request(API + path, 401, authenticated=False)
        self.request(API + "snapshot", 401, cookie="vpn_at=synthetic-cross-realm-cookie")
        for path in ("snapshot?query=up", "snapshot?url=http://invalid.example", "history?metric=jobs_ready&period=86401"):
            self.request(API + path, 400)
        js = """
          fetch(process.argv[1],{signal:AbortSignal.timeout(3000)})
            .then(r=>process.exit(r.status===404?0:1)).catch(()=>process.exit(1))
        """
        self.dc("exec", "-T", "public-api", "node", "-e", js, "http://127.0.0.1:3000" + API + "capabilities")
        self.dc("exec", "-T", "admin-api", "node", "-e", js, "http://172.30.77.11:3001" + API + "capabilities")
        print(json.dumps({"role": self.role, "http_boundary": "PASS"}), flush=True)

    def transactions(self):
        return int(self.dc("exec", "-T", "db", "psql", "-XqAt", "-U", "postgres", "-d", "vpnshop",
                           "-v", "ON_ERROR_STOP=1", "-c",
                           "SELECT xact_commit+xact_rollback FROM pg_stat_database WHERE datname=current_database()",
                           capture_output=True).stdout.strip())

    def worker_ready(self):
        self.dc("exec", "-T", "worker", "node", "-e",
                'fetch("http://127.0.0.1:3002/ready").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))')

    def measure(self, opened):
        mode = "open" if opened else "closed"
        identities = [name + "=" + self.dc("ps", "-q", name, capture_output=True).stdout.strip() for name in SERVICES]
        before = self.transactions()
        self.worker_ready()
        sampler = subprocess.Popen(["sudo", "-n", "python3", "-B", str(HERE / "runtime_observe.py"),
                                    str(WINDOW), *identities], stdout=subprocess.PIPE, text=True)
        started = time.monotonic()
        delays, metric_calls, metric_bytes = [], 0, 0
        try:
            for second in range(WINDOW):
                time.sleep(max(0, started + second - time.monotonic()))
                now = time.monotonic()
                self.request("/api/me")
                delays.append((time.monotonic() - now) * 1000)
                if opened and second in (0, 30):
                    paths = ["snapshot", "pulse", "history?metric=jobs_ready&period=900"]
                    if second == 0:
                        paths += ["capabilities", "tiles"]
                    for path in paths:
                        data = self.request(API + path)
                        metric_bytes += len(json.dumps(data, separators=(",", ":")).encode())
                        metric_calls += 1
            time.sleep(max(0, started + WINDOW - time.monotonic()))
            output, _ = sampler.communicate(timeout=20)
            require(sampler.returncode == 0, "Cgroup measurement failed")
        finally:
            if sampler.poll() is None:
                sampler.terminate()
                sampler.communicate(timeout=10)
        self.worker_ready()
        delays.sort()
        print(output.strip(), flush=True)
        print(json.dumps({"role": self.role, "mode": mode, "seconds": round(time.monotonic()-started, 2),
                          "admin_samples": len(delays), "median_ms": round(statistics.median(delays), 3),
                          "p95_ms": round(delays[math.ceil(len(delays)*.95)-1], 3),
                          "max_ms": round(max(delays), 3), "metrics_requests": metric_calls,
                          "metrics_json_estimate_bytes": metric_bytes,
                          "db_transaction_delta": self.transactions()-before}), flush=True)
        for item in identities:
            identity = item.split("=", 1)[1]
            require(run("docker", "inspect", "--format", "{{.State.OOMKilled}}", identity,
                        capture_output=True).stdout.strip() == "false", "OOM in short fixture")

    def failure_recovery(self):
        self.dc("stop", "-t", "20", "prometheus")
        self.wait(lambda: self.snapshot()["jobs_ready"]["status"] == "unavailable", "Stopped Prometheus masquerades as healthy")
        self.wait(lambda: self.request(API + "history?metric=jobs_ready&period=900")["status"] == "unavailable",
                  "History did not report upstream failure")
        self.request("/api/me")
        self.worker_ready()
        self.dc("up", "-d", "--no-deps", "prometheus")
        self.ready_metrics()
        print(json.dumps({"role": self.role, "prometheus_outage_recovery": "PASS"}), flush=True)
        # Deliberate manual Compose override in this disposable fixture only.
        self.env["OPERATIONS_MONITORING"] = "false"
        self.dc("up", "-d", "--wait", "--no-deps", "--force-recreate", "admin-api")
        require(self.request(API + "capabilities")["config"]["monitoring"] is False, "Monitoring OFF capability")
        require(all(row["status"] == "disabled" and row["value"] is None for row in self.snapshot().values()),
                "Monitoring OFF snapshot")
        require(self.request(API + "history?metric=jobs_ready&period=900")["status"] == "disabled", "Monitoring OFF history")
        require(self.request(API + "pulse")["result"] == {} and self.request(API + "tiles")["result"] == {},
                "Monitoring OFF charts")
        revoked_cookie = self.cookie
        self.request("/api/auth/logout", 204, method="POST")
        self.request(API + "snapshot", 401, cookie=revoked_cookie)
        print(json.dumps({"role": self.role, "monitoring_off_and_revocation": "PASS"}), flush=True)

    def close(self):
        self.dc("down", "-v", "--remove-orphans", stdout=subprocess.DEVNULL)


def main():
    require(os.environ.get("GITHUB_ACTIONS") == "true" and os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted",
            "OC-01 acceptance requires an exclusive disposable GitHub-hosted runner")
    os.umask(0o077)
    for role in ("single", "core"):
        print("::group::OC-01F " + role, flush=True)
        added = role == "core"
        if added:
            run("sudo", "-n", "ip", "address", "add", CORE_IP + "/32", "dev", "lo")
        try:
            with tempfile.TemporaryDirectory(prefix="mzt-oc01-") as folder:
                fixture = Fixture(role, Path(folder))
                try:
                    fixture.start()
                    fixture.login()
                    fixture.boundaries()
                    fixture.correlation()
                    fixture.measure(False)
                    fixture.measure(True)
                    fixture.failure_recovery()
                finally:
                    fixture.close()
        finally:
            if added:
                run("sudo", "-n", "ip", "address", "del", CORE_IP + "/32", "dev", "lo")
            print("::endgroup::", flush=True)
    print("OC-01 deployed Single and Split Core functional acceptance PASS; short same-build resource observations only.",
          flush=True)


if __name__ == "__main__":
    main()

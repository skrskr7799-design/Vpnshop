"""Compare isolated probe processes for success, failure and latency on loopback."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import resource
import statistics
import subprocess
from threading import Thread
from time import perf_counter


class Fixture(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200 if self.path == "/ready" else 503)
        self.end_headers()

    def log_message(self, *_):
        pass


def child_cpu():
    child = resource.getrusage(resource.RUSAGE_CHILDREN)
    return child.ru_utime + child.ru_stime


def experiment(samples):
    probes = {
        "node-fetch": ["node", "-e", "fetch(process.argv[1]).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"],
        "node-http": ["node", "-e", "const req=require('node:http').get(process.argv[1],r=>{r.resume();"
                      "r.once('end',()=>process.exit(r.statusCode>=200&&r.statusCode<300?0:1))});"
                      "req.setTimeout(3500,()=>req.destroy());req.on('error',()=>process.exit(1));"],
        "host-curl": ["curl", "--noproxy", "*", "--fail", "--silent", "--max-time", "3.5", "--output", "/dev/null"],
    }
    fixture = ThreadingHTTPServer(("127.0.0.1", 0), Fixture)
    port = fixture.server_port
    base = f"http://127.0.0.1:{port}"
    thread = Thread(target=fixture.serve_forever, daemon=True)
    thread.start()
    try:
        for name, args in probes.items():
            walls = []
            before = child_cpu()
            for _ in range(samples):
                started = perf_counter()
                subprocess.run(args + [base + "/ready"], check=True, timeout=4)
                walls.append((perf_counter() - started) * 1000)
            cpu_ms = (child_cpu() - before) * 1000 / samples
            started = perf_counter()
            unavailable = subprocess.run(args + [base + "/unavailable"], timeout=4)
            if not unavailable.returncode:
                raise RuntimeError(f"{name} accepted HTTP 503")
            report = {"probe": name, "samples": samples, "mean_child_cpu_ms": round(cpu_ms, 2),
                      "median_ready_wall_ms": round(statistics.median(walls), 2),
                      "p95_ready_wall_ms": round(sorted(walls)[(samples * 95 + 99) // 100 - 1], 2),
                      "peak_ready_wall_ms": round(max(walls), 2),
                      "http_503_probe_wall_ms": round((perf_counter() - started) * 1000, 2)}
            print(json.dumps(report, separators=(",", ":")))
    finally:
        fixture.shutdown()
        fixture.server_close()
        thread.join()
    for name, args in probes.items():
        if subprocess.run(args + [base + "/ready"], timeout=4).returncode == 0:
            raise RuntimeError(f"{name} accepted connection refusal")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--samples", choices=(20, 40, 100), type=int, default=40)
    experiment(parser.parse_args().samples)

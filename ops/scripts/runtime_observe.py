"""Read-only Linux cgroup experiment for the disposable deployment smoke."""
import json
from pathlib import Path
import statistics
import subprocess
import sys
import time


def cgroup(identity):
    pid = subprocess.check_output(["docker", "inspect", "--type", "container", "--format",
                                   "{{.State.Pid}}", identity], text=True).strip()
    entry, = (row[3:] for row in Path(f"/proc/{int(pid)}/cgroup").read_text().splitlines() if row.startswith("0::"))
    return Path("/sys/fs/cgroup") / entry.lstrip("/")


def counters(folder):
    cpu = dict(line.split() for line in (folder / "cpu.stat").read_text().splitlines())
    io = {"rbytes": 0, "wbytes": 0}
    for row in (folder / "io.stat").read_text().splitlines():
        for item in row.split()[1:]:
            key, value = item.split("=")
            if key in io:
                io[key] += int(value)
    return {"cpu": int(cpu["usage_usec"]), "throttles": int(cpu.get("nr_throttled", 0)),
            "throttled": int(cpu.get("throttled_usec", 0)), **io}


def percentile(values, fraction):
    return sorted(values)[max(0, (len(values) * fraction + 99) // 100 - 1)]


def measure(services, duration):
    started = time.monotonic()
    initial = {name: counters(folder) for name, folder in services.items()}
    final = initial
    memory, pids, cpu = ({name: [] for name in services} for _ in range(3))
    window_time, window = started, initial
    while time.monotonic() - started < duration:
        for name, folder in services.items():
            memory[name].append(int((folder / "memory.current").read_text()))
            pids[name].append(int((folder / "pids.current").read_text()))
        now = time.monotonic()
        if now - window_time >= 1:
            final = {name: counters(folder) for name, folder in services.items()}
            for name in services:
                cpu[name].append((final[name]["cpu"] - window[name]["cpu"]) / ((now - window_time) * 10_000))
            window_time, window = now, final
        time.sleep(.1)
    reports = []
    for name in services:
        change = {key: final[name][key] - initial[name][key] for key in final[name]}
        report = {"service": name, "seconds": round(window_time - started, 1), "mean_cpu_percent": round(
            change["cpu"] / ((window_time - started) * 10_000), 2), "p95_cpu_percent_1s": round(percentile(cpu[name], 95), 2),
            "p99_cpu_percent_1s": round(percentile(cpu[name], 99), 2), "peak_cpu_percent_1s": round(max(cpu[name]), 2),
            "median_memory_mib": round(statistics.median(memory[name]) / 2**20, 2),
            "peak_memory_mib": round(max(memory[name]) / 2**20, 2), "min_pids": min(pids[name]), "peak_pids": max(pids[name]),
            "cgroup_throttled_ms": round(change["throttled"] / 1000, 2), "throttled_periods": change["throttles"],
            "block_read_bytes": change["rbytes"], "block_write_bytes": change["wbytes"]}
        reports.append(report)
    # Keep the entire sample below the Actions per-step annotation limit.
    print("::notice title=Runtime observation::" + json.dumps(reports, separators=(",", ":")), flush=True)


if __name__ == "__main__":
    duration = int(sys.argv[1])
    targets = dict(item.split("=", 1) for item in sys.argv[2:])
    measure({name: cgroup(identity) for name, identity in targets.items()}, duration)

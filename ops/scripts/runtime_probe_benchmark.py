"""Use the accepted measurement harness with both clients in the candidate image."""
import os
from pathlib import Path
import random
import subprocess
import sys

RESEARCH_SHA = "c25ee301db962473a3a5d2df7da5643f731f63b5"


def main(research, output):
    sys.path.insert(0, str(research))
    import run as harness
    from summarize import report

    output.mkdir(parents=True, exist_ok=True)
    original = harness.command

    def command(variant, url):
        if variant == "go":
            assert url == "http://127.0.0.1:3000/api/ready"
            return ["/usr/local/bin/mzt-probe", "public-api"]
        return original(variant, url)

    harness.command = command
    harness.IMAGES["go"] = harness.IMAGES["fetch"]
    cpus = ",".join(map(str, sorted(os.sched_getaffinity(0))[:2]))
    meta = output / "method.txt"
    meta.write_text(f"research={RESEARCH_SHA}\ncpus={cpus}\nimage={harness.BASE}\n"
                    "quota=0.5 cores/container\nmemory=256m/container\n"
                    "four containers, 12 cycles per condition, 2 repeats, 36 idle cycles before and after\n")
    harness.benchmark_phase(output, "idle", "synchronous", 0, 36, cpus)
    schedule = [(variant, mode) for variant in ("fetch", "go") for mode in ("synchronous", "staggered")]
    for repeat in (1, 2):
        random.Random(241 + repeat).shuffle(schedule)
        for variant, mode in schedule:
            harness.benchmark_phase(output, variant, mode, repeat, 12, cpus)
    harness.benchmark_phase(output, "idle", "synchronous", 3, 36, cpus)
    report(output)


if __name__ == "__main__":
    directory = Path(sys.argv[1]).resolve()
    revision = subprocess.check_output(["git", "-c", f"safe.directory={directory}", "-C", directory, "rev-parse", "HEAD"], text=True).strip()
    if revision != RESEARCH_SHA:
        raise SystemExit("Measurement harness revision does not match the accepted research")
    main(directory / "ops/research/healthcheck", Path(sys.argv[2]).resolve())

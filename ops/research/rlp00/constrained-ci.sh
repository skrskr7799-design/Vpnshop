#!/usr/bin/env bash
# Dedicated ephemeral GitHub-hosted runner only. Never run against an existing
# installation or service DB. Keep the standard integration suite intact.
set -Eeuo pipefail
umask 077
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
[[ "$(docker info -f '{{.CgroupDriver}}')" == systemd && "$(docker info -f '{{.CgroupVersion}}')" == 2 ]]
root=$(git rev-parse --show-toplevel)
cd "$root"
out="${RUNNER_TEMP:?}/rlp00-constrained"
mkdir -p "$out"
unit=/run/systemd/system/rlp00.slice
cg=/sys/fs/cgroup/rlp00.slice
[[ ! -e "$unit" && ! -e "$cg" ]]
cleanup() {
  sudo systemctl stop rlp00.slice || true
  sudo rm -f "$unit"
  sudo systemctl daemon-reload
}
trap cleanup EXIT
printf '[Slice]\nCPUQuota=200%%\nMemoryMax=4G\nMemorySwapMax=0\n' | sudo tee "$unit" >/dev/null
sudo systemctl daemon-reload
sudo systemctl start rlp00.slice
read -r quota period <"$cg/cpu.max"
[[ "$quota" =~ ^[0-9]+$ && "$period" =~ ^[0-9]+$ ]]
(( quota == 2 * period ))
[[ "$(cat "$cg/memory.max")" == 4294967296 && "$(cat "$cg/memory.swap.max")" == 0 ]]
snapshot() {
  for name in cpu.max memory.max memory.swap.max cpu.stat memory.current memory.peak memory.events cpu.pressure memory.pressure; do
    if [[ -r "$cg/$name" ]]; then
      printf '\n[%s]\n' "$name"
      cat "$cg/$name"
    fi
  done
}
git rev-parse HEAD >"$out/revision"
snapshot >"$out/before.txt"
# The driver/Vitest, migration CLI and the fresh database all run under the
# same parent. Docker daemon and host services remain outside. No claim of
# complete deployed topology or separate external driver.
status=0
sudo systemd-run --scope --quiet --unit=rlp00-suite.scope --slice=rlp00.slice -- \
  sudo -u "$(id -un)" -- env -i PATH="$PATH" HOME="$HOME" \
  GITHUB_ACTIONS=true RUNNER_ENVIRONMENT=github-hosted VPNSHOP_RLP_CGROUP=rlp00.slice \
  RLP00_OUTPUT="$out/measurements.jsonl" \
  bash "$root/apps/api/scripts/integration/run.sh" || status=$?
snapshot >"$out/after.txt"
if (( status != 0 )); then exit "$status"; fi
test -s "$out/measurements.jsonl"
awk '$1=="oom" || $1=="oom_kill" {if($2!=0)exit 1; found++} END{if(found!=2)exit 1}' "$cg/memory.events"
python3 - "$out/measurements.jsonl" <<'PY'
import json, sys
with open(sys.argv[1]) as f:
    rows = [json.loads(line) for line in f]
envs = [r for r in rows if r.get("kind") == "environment"]
assert len(envs) == 1 and envs[0]["sharedEnvelope"]["member"]
names = {r["name"] for r in rows if "name" in r}
assert len(names) == 35, sorted(names)
assert sum(r.get("kind") == "overlap" for r in rows) == 10
print("RLP00: complete constrained measurement set, all integration tests passed, no slice OOM events.")
PY

#!/bin/bash
set -Eeuo pipefail
[[ $RUNNER_ENVIRONMENT == github-hosted && $(docker info -f '{{.CgroupDriver}}') == systemd ]]
out=$RUNNER_TEMP/evidence
export MZT_V2_SMOKE=1 VPNSHOP_DB_CPUS=1 VPNSHOP_DB_MEMORY=1024m VPNSHOP_DB_SHARED_BUFFERS=128MB VPNSHOP_DB_WORK_MEM=4MB
# Reuse only the original fresh-project, secret, TLS and preflight preparation.
sed '/^dc up -d --wait db$/,$d' ops/scripts/smoke.sh > "$RUNNER_TEMP/setup"
# smoke.sh computes its root relative to $0.
if [[ $0 != ops/scripts/smoke.sh ]]; then exec bash -c 'source "$LAB/stack.sh"' ops/scripts/smoke.sh; fi
source "$RUNNER_TEMP/setup"
trap 'echo "::error title=Integrated lab::${phase:-setup} failed at line $LINENO"' ERR
[[ $COMPOSE_PROJECT_NAME == mzt-ci-single-* ]]
echo '127.0.0.1 public.mzt.test admin.mzt.test' | sudo tee -a /etc/hosts >/dev/null
printf '[Slice]\nCPUQuota=200%%\nMemoryMax=4G\nMemorySwapMax=0\n' | sudo tee /run/systemd/system/rte08.slice >/dev/null
sudo systemctl daemon-reload
sudo systemctl start rte08.slice
dc config --format json | jq '{services:(.services|map_values({cgroup_parent:"rte08.slice"}))} |
  .services.db.command = $command' --argjson command "$(dc config --format json | jq '.services.db.command+["-c","shared_preload_libraries=pg_stat_statements","-c","track_commit_timestamp=on"]')" >"$tmp/limits.json"
stack+=(-f "$tmp/limits.json")
transient() { echo "$1 $(awk '/^usage_usec/{print $2}' /sys/fs/cgroup/rte08.slice/cpu.stat) $(cat /sys/fs/cgroup/rte08.slice/memory.current)" >> "$out/transient"; }
transient init
phase=initialization
begin=$(date +%s%N)
dc up -d --wait db
dc run -T --rm --no-deps migrator
sql8() { dc exec -T db psql -XqAt -U postgres -d vpnshop -v ON_ERROR_STOP=1; }
echo 'CREATE EXTENSION pg_stat_statements;' | sql8
echo "$((($(date +%s%N)-begin)/1000000))" > "$out/db-init-ms"
services=(public-api admin-api worker notifications web admin public-edge admin-edge prometheus exporter alertmanager alert-sink)
decide() {
  billing=()
  state=legacy
  if [[ $VARIANT == candidate ]]; then
    dc config --format json | jq '{billing:.services.billing, "public-api":.services["public-api"]}' >"$tmp/config"
    state=$(PYTHONPATH=ops/scripts python3 "$LAB/lifecycle.py" "$tmp/config" "$tmp/settings" "${stack[@]}")
    [[ $state == "$1" ]]
  fi
  if [[ $state != empty ]]; then billing=(billing); fi
}
boot() {
  local start
  transient "$1-before"
  start=$(date +%s%N)
  dc up -d --wait --wait-timeout 150 "${services[@]}" "${billing[@]}"
  echo "$1 $state $((($(date +%s%N)-start)/1000000))" >>"$out/start-ms"
  transient "$1-ready"
}
run_window() {
  phase=$1
  # Read-only GET requests do not extend the 30 min admin idle window.
  if [[ $1 == overlap || $1 == parallel || $1 == backlog ]]; then bash "$LAB/login.sh" "$tmp" verify; fi
  sleep 35
  sudo -n /usr/bin/python3 -B "$LAB/lab.py" "$1" "$VARIANT" "$duration" "$out" "$tmp" "$COMPOSE_PROJECT_NAME"
}
duration=900
if [[ $LANE == trial ]]; then duration=48; fi
if [[ $LANE == idle || $LANE == trial ]]; then
  decide empty
  boot clean
  run_window clean
fi
if [[ $LANE == aligned || $LANE == api || $LANE == trial ]]; then
  decide empty
  boot login
  bash "$LAB/login.sh" "$tmp" "${stack[@]}"
fi
sql8 <ops/scripts/v2_bundle_acceptance.sql
decide retained
boot retained
case $LANE in
  idle) run_window retained ;;
  aligned) run_window control; run_window overlap ;;
  api) run_window ordinary; run_window parallel; run_window backlog ;;
  jobs) run_window rare; run_window dense; run_window busy ;;
  trial) run_window backlog ;;
esac
if [[ $LANE == mocks || $LANE == trial ]]; then
  phase=mock
  driver=$(docker run -d --network "${COMPOSE_PROJECT_NAME}_migration-db" --cgroup-parent rte08.slice --cpus .75 --memory 512m     --read-only --cap-drop ALL --security-opt no-new-privileges --tmpfs /tmp:rw,nosuid,nodev,noexec     -v "$tmp/secrets/migrator_url:/run/secrets/migrator_url:ro" -e DATABASE_URL_FILE=/run/secrets/migrator_url     -e EVENTS=$(((duration-8)/40*10)) -e NODE_ENV=test --label rte08.driver="$COMPOSE_PROJECT_NAME" rte08-driver)
  trap 'docker rm -f "$driver" >/dev/null; cleanup' EXIT
  [[ $(docker inspect -f "{{.State.Running}}" "$driver") == true ]]
  run_window mock
  docker logs "$driver" 2>/dev/null | grep -Fx RTE08_COMPLETE
  docker logs "$driver" 2>&1 | grep '^RTE08 ' | cut -d' ' -f2- > "$out/mock-times.jsonl"
  [[ $(wc -l < "$out/mock-times.jsonl") == $(((duration-8)/40*10)) ]]
  docker stop "$driver"
  phase=faults
  sudo -n /usr/bin/python3 -B "$LAB/faults.py" "$VARIANT" "$out" "$COMPOSE_PROJECT_NAME" "$tmp"
fi
phase=shutdown
begin=$(date +%s%N)
dc stop -t 30 "${services[@]}" "${billing[@]}"
for unit in public-api admin-api notifications worker billing; do
  [[ $(docker inspect -f '{{.State.ExitCode}}:{{.State.OOMKilled}}' "$(dc ps -aq "$unit")") == 0:false ]]
done
echo "$((($(date +%s%N)-begin)/1000000))" > "$out/stop-ms"
boot restart
echo "::notice title=Lifecycle::$(tr '\n' ' ' <"$out/start-ms")"

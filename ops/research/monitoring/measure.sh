# Sourced after smoke.sh in the same disposable shell with its original cleanup trap.
[[ $GITHUB_ACTIONS == true && $COMPOSE_PROJECT_NAME =~ ^mzt-ci-single-[0-9]+-[0-9]+$ ]]
lab="$GITHUB_WORKSPACE/ops/research/monitoring"
out="$RUNNER_TEMP/evidence"
mkdir "$out"
git rev-parse HEAD > "$out/revision"
dc start public-api worker
wait_readiness public-api 3000 /api/ready 200
sleep 65
ids=()
for svc in $(dc ps --services --status running); do
  ids+=("$svc=$(dc ps -q "$svc")")
done
sudo -n python3 -B "$lab/observe.py" 900 "${ids[@]}" > "$out/cgroups.jsonl"
dc exec -T exporter node --input-type=module < "$lab/read.mjs" > "$out/prom.json"
dc exec -T alert-sink node -e 'fetch("http://127.0.0.1:9180/health").then(r=>r.json()).then(({sent,resolved})=>console.log(JSON.stringify({sent,resolved})))' > "$out/alerts.json"
python3 "$lab/report.py" "$out"

# Prevent synthetic jobs from entering any handlers. Keep monitoring online.
dc stop -t 25 worker billing public-api admin-api
sql7() { dc exec -T db psql -XqAt -U postgres -d vpnshop -v ON_ERROR_STOP=1; }
sql7 < "$lab/queue.sql"
{ echo 'CREATE TEMP TABLE rte07_disposable(id int);'; cat "$lab/fixture.sql"; } | sql7
python3 "$lab/plans.py" generate | sql7 > "$out/plans.jsons"
python3 "$lab/plans.py" "$out/plans.jsons"

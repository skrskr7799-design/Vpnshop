#!/usr/bin/env bash
# A synthetic HTTP service with the shipped Node probe and Docker health timings.
set -euo pipefail
container=$(docker run -d --network none --cap-drop ALL --security-opt no-new-privileges \
  --health-cmd "node -e \"fetch('http://127.0.0.1:3000/api/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))\"" \
  --health-interval 5s --health-timeout 4s --health-retries 15 --entrypoint node "$1" \
  -e 'require("node:http").createServer((_req,res)=>{
    res.statusCode=require("node:fs").existsSync("/tmp/fixture-unready")?503:200; res.end();
  }).listen(3000,"127.0.0.1")')
trap 'docker rm -f "$container" >/dev/null' EXIT
wait_for_health() {
  local expected=$1 end=$((SECONDS + $2))
  while (( SECONDS < end )); do
    if [[ $(docker inspect --format '{{.State.Health.Status}}' "$container") == "$expected" ]]; then
      return
    fi
    sleep 1
  done
  printf '::error::Synthetic health status did not reach %s\n' "$expected"
  return 1
}
started=$SECONDS
wait_for_health healthy 20
printf '::notice title=Docker health experiment::initial_healthy_seconds=%s\n' "$((SECONDS - started))"
docker exec "$container" node -e 'require("node:fs").writeFileSync("/tmp/fixture-unready","")'
started=$SECONDS
wait_for_health unhealthy 120
printf '::notice title=Docker health experiment::sustained_http_503_to_unhealthy_seconds=%s\n' "$((SECONDS - started))"
docker exec "$container" node -e 'require("node:fs").unlinkSync("/tmp/fixture-unready")'
started=$SECONDS
wait_for_health healthy 20
printf '::notice title=Docker health experiment::restored_http_200_to_healthy_seconds=%s\n' "$((SECONDS - started))"

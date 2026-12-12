#!/bin/bash
set -Eeuo pipefail
umask 077
trap 'echo "::error::Fixture login failed at line $LINENO"' ERR
tmp=$1
shift
request8() {
  local host=$1 path=$2
  shift 2
  curl -fsS --max-time 10 --noproxy '*' --cacert "$tmp/ca.crt" -H "Origin: https://$host" -H 'Content-Type: application/json' "https://$host/api/auth/$path" "$@"
}
if [[ ${1:-} == verify ]]; then
  admin=admin.mzt.test:18444
  request8 "$admin" login --data-binary @"$tmp/staff" | jq -e 'select(.step=="verify_2fa") | {stageToken}' >"$tmp/start"
  python3 ops/scripts/totp_fixture_payload.py "$tmp/start" "$tmp/totp" >"$tmp/confirm"
  request8 "$admin" 2fa/verify -c "$tmp/cookies" --data-binary @"$tmp/confirm" >/dev/null
  exit 0
fi
jq -nc --arg password "df5-$(openssl rand -hex 24)" '{email:"df5@example.invalid",password:$password,name:"DF5_Fixture"}' >"$tmp/reg"
request8 public.mzt.test:18443 register --data-binary @"$tmp/reg" >/dev/null
jq 'del(.name)' "$tmp/reg" >"$tmp/login"
jq -nc --arg id "$(cat /proc/sys/kernel/random/uuid)" '{username:"isolated-owner",password:("synthetic-"+$id),correlationId:$id}' >"$tmp/bootstrap"
docker compose --env-file "$tmp/settings" --profile monitoring "$@" run -T --rm --no-deps admin-local bootstrap <"$tmp/bootstrap" >/dev/null
jq 'del(.correlationId)' "$tmp/bootstrap" >"$tmp/staff"
admin=admin.mzt.test:18444
request8 "$admin" login --data-binary @"$tmp/staff" | jq -e '{stageToken}' >"$tmp/start"
request8 "$admin" 2fa/enroll/start --data-binary @"$tmp/start" >"$tmp/totp"
python3 ops/scripts/totp_fixture_payload.py "$tmp/start" "$tmp/totp" >"$tmp/confirm"
request8 "$admin" 2fa/enroll/confirm -c "$tmp/cookies" --data-binary @"$tmp/confirm" >/dev/null

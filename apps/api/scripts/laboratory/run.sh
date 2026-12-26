#!/usr/bin/env bash
# Standalone, owned fixtures only. No compose network, published port or host DSN.
set -Eeuo pipefail
umask 077
cd "$(dirname "$0")/../.."
[[ ${1:-} == --confirm-disposable && -n ${2:-} && -n ${3:-} && ! -e $3 ]] || {
  echo 'usage: run.sh --confirm-disposable LOCAL_APPLICATION_IMAGE NEW_PROTOCOL_FILE' >&2; exit 2; }
image=$(docker image inspect "$2" --format '{{.Id}}')
protocol=$3
(set -C; : >"$protocol")
export LAB_RUN LAB_QUEUE_DSN LAB_KEY LAB_DSN DATABASE_URL ADMIN_ENCRYPTION_KEY COOKIE_SECRET JWT_SECRET
LAB_RUN=$(cat /proc/sys/kernel/random/uuid)
LAB_KEY=$(openssl rand -hex 32)
ADMIN_ENCRYPTION_KEY=$(openssl rand -base64 32)
COOKIE_SECRET=$(openssl rand -hex 32)
JWT_SECRET=$(openssl rand -hex 32)
q=$(openssl rand -hex 24); s=$(openssl rand -hex 24); p=$(openssl rand -hex 24)
DATABASE_URL=postgresql://lab_store:$s@127.0.0.1:5432/lab_shop
LAB_QUEUE_DSN=postgresql://lab_billing:$q@127.0.0.1:5432/lab_shop
LAB_DSN=postgresql://lab_truth:$p@127.0.0.1:5432/lab_provider
db=$(docker run --pull never -d --network none --label "mzt.pay04=$LAB_RUN" --tmpfs /var/lib/postgresql/data \
  -e POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256 -e POSTGRES_PASSWORD="$(openssl rand -hex 32)" postgres:17-alpine@sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32)
owned() { [[ $(docker inspect -f '{{index .Config.Labels "mzt.pay04"}}:{{.HostConfig.NetworkMode}}' "$db") == "$LAB_RUN:none" ]]; }
sql() { docker exec -i "$db" psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d "$1"; }
cleanup() {
  local status=$?
  owned || return 1
  printf '{"run":"%s","exit":%d}\n' "$LAB_RUN" "$status" >>"$protocol"
  if [[ $ready == yes ]]; then
    [[ $(sql lab_provider <<<'SELECT id FROM lab_marker') == "$LAB_RUN" ]]
    sql lab_provider <<<'SELECT row_to_json(j) FROM journal j ORDER BY n' >>"$protocol"
  fi
  [[ -s "$protocol" ]] && docker rm -f "$db" >/dev/null
}
ready=no
trap cleanup EXIT
for _ in {1..45}; do
  if docker exec "$db" pg_isready -h 127.0.0.1 -q; then break; fi
  sleep 1
done
owned
sql postgres <<SQL
CREATE ROLE lab_billing LOGIN NOINHERIT PASSWORD '$q';
CREATE ROLE lab_store LOGIN NOINHERIT PASSWORD '$s';
CREATE ROLE lab_truth LOGIN NOINHERIT PASSWORD '$p';
CREATE DATABASE lab_shop;
CREATE DATABASE lab_provider;
REVOKE CONNECT ON DATABASE lab_shop,lab_provider,postgres,template1 FROM PUBLIC;
GRANT CONNECT ON DATABASE lab_shop TO lab_store,lab_billing;
GRANT CONNECT ON DATABASE lab_provider TO lab_truth;
SQL
for name in lab_shop lab_provider; do
  sql "$name" <<SQL
CREATE TABLE lab_marker(id uuid PRIMARY KEY);
INSERT INTO lab_marker VALUES ('$LAB_RUN');
SQL
done
sql lab_provider <scripts/laboratory/provider.sql
sql lab_provider <<<'GRANT SELECT ON lab_marker TO lab_truth;'
ready=yes
# Require an explicit authorization error, not an arbitrary connection failure.
for pair in store queue truth; do
  user=lab_store; secret=$s; other=lab_provider
  if [[ $pair == queue ]]; then user=lab_billing; secret=$q; fi
  if [[ $pair == truth ]]; then user=lab_truth; secret=$p; other=lab_shop; fi
  if msg=$(docker exec -e PGPASSWORD="$secret" "$db" psql -X -h 127.0.0.1 -U "$user" -d "$other" -c 'SELECT 1' 2>&1); then exit 1; fi
  [[ $msg == *'permission denied for database'* ]]
  printf '{"deny":"%s -> %s"}\n' "$user" "$other" >>"$protocol"
done
for f in prisma/migrations/*/migration.sql; do cat "$f"; echo; done | sql lab_shop >/dev/null
sql lab_shop <<'SQL'
CREATE TABLE lab_sink(id text PRIMARY KEY,revision int NOT NULL,enabled boolean NOT NULL);
GRANT INSERT ON lab_sink TO lab_store;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO lab_store;
GRANT INSERT,UPDATE ON "User","Plan","PlanPrice","OfferVersion","Order","Payment","MerchantAccount","PaymentCase",
 "WebhookEvent","Subscription","ReversalWork","ServiceHold","FulfillmentJob","RefundIntent","AdminOperationalSettings",
 "StaffCredential","StaffChallenge","AdminSession","AdminTotp","AdminConfirmation","AdminRecoveryCode","StaffOperationalRead" TO lab_store;
GRANT DELETE ON "StaffChallenge","AdminRecoveryCode","StaffOperationalRead" TO lab_store;
GRANT INSERT ON "PaymentTransaction","OrderAllocation","PeriodGrant","Adjustment","DesiredAssignment","AuditLog","MovementProof",
 "DisputeEvidence","RefundPolicy","RefundDecision","CaseCause","AdminCommand","ProviderKey","MerchantRevision","RoutingPolicy" TO lab_store;
GRANT EXECUTE ON FUNCTION mzt_lock_offer_plan(text),mzt_lock_order(text) TO lab_store;
GRANT USAGE ON SCHEMA mzt_finance TO lab_store;
GRANT SELECT,INSERT,UPDATE ON mzt_finance.scope,mzt_finance.task,mzt_finance.lane,mzt_finance.manifest,mzt_finance.progress,mzt_finance.page TO lab_store;
GRANT DELETE ON mzt_finance.task TO lab_store;
GRANT SELECT ON lab_marker TO lab_billing;
GRANT USAGE ON SCHEMA mzt_finance TO lab_billing;
GRANT SELECT ON mzt_finance.scope,mzt_finance.task,mzt_finance.lane,mzt_finance.flight TO lab_billing;
GRANT UPDATE(last_claim) ON mzt_finance.scope,mzt_finance.lane TO lab_billing;
GRANT INSERT ON mzt_finance.lane TO lab_billing;
GRANT INSERT,UPDATE,DELETE ON mzt_finance.task TO lab_billing;
GRANT INSERT,DELETE ON mzt_finance.flight TO lab_billing;
GRANT EXECUTE ON FUNCTION mzt_finance.schedule(text,text,text,timestamptz) TO lab_billing;
GRANT EXECUTE ON FUNCTION mzt_finance.schedule(text,text,text,timestamptz) TO lab_store;
BEGIN;

INSERT INTO mzt_finance.scope(account,epoch,revision,horizon) VALUES('probe',gen_random_uuid(),1,interval '1 day');
SET LOCAL ROLE lab_billing;
SELECT mzt_finance.schedule('probe','lookup','probe',now());
SELECT mzt_finance.schedule('probe','lookup','probe',now());
DO $$ BEGIN
 IF NOT EXISTS(SELECT FROM mzt_finance.task WHERE account='probe' AND generation=1) THEN RAISE EXCEPTION 'schedule failed'; END IF;
 BEGIN
   UPDATE mzt_finance.scope SET dispatch=true WHERE account='probe';
   RAISE EXCEPTION 'dispatch grant leaked';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   DELETE FROM public."PaymentTransaction" WHERE false;
   RAISE EXCEPTION 'money grant leaked';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT mzt_finance.schedule('probe','lookup','probe',NULL);
ROLLBACK;
SQL
run() {
  echo "lab phase $1" >&2
  timeout 70 docker run --rm --network "container:$db" --cap-drop ALL --security-opt=no-new-privileges --read-only --tmpfs /tmp \
    -e NODE_ENV=test -e LAB_RUN -e LAB_QUEUE_DSN -e LAB_KEY -e DATABASE_URL -e LAB_DSN -e ADMIN_ENABLED=true \
    -e COOKIE_SECRET -e JWT_SECRET -e ADMIN_ENCRYPTION_KEY --entrypoint node "$image" dist/laboratory.js --disposable "$1" | tee -a "$protocol"
}
run setup
if [[ ${4:-} == matrix ]]; then
  run matrix
  exit 0
fi
docker exec "$db" pg_dump -Fc -U postgres -f /tmp/shop.dump lab_shop
run pay
run refund
sql lab_provider <<<'UPDATE scenario SET closed=true'
owned
[[ $(sql lab_shop <<<'SELECT id FROM lab_marker') == "$LAB_RUN" ]]
sql postgres <<'SQL'
DROP DATABASE lab_shop;
CREATE DATABASE lab_shop;
REVOKE CONNECT ON DATABASE lab_shop FROM PUBLIC;
SQL
docker exec "$db" pg_restore --exit-on-error --single-transaction -U postgres -d lab_shop /tmp/shop.dump
sql lab_shop <<'SQL'
UPDATE mzt_finance.scope SET dispatch=false,epoch=(SELECT gen_random_uuid());
GRANT CONNECT ON DATABASE lab_shop TO lab_store,lab_billing;
SQL
run restore
run resume
# Same DSN and marker but no independent provider snapshot must fail before any dispatch.
sql lab_provider <<<'UPDATE scenario SET version=0'
if run resume; then exit 1; else [[ $? == 42 ]]; fi
printf '{"missingSnapshot":"DENY"}\n' >>"$protocol"

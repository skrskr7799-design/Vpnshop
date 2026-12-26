#!/usr/bin/env bash
# Isolated, disposable comparison of the commercial baseline and PAY-A.
set -euo pipefail
cd "$(dirname "$0")/../../../.."
db=$(docker run -d --network none --rm --tmpfs /var/lib/postgresql/data -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine@sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32)
trap 'docker stop "$db" >/dev/null' EXIT
for _ in {1..60}; do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 1
done
compare() {
cat <<'SQL'
ANALYZE;
EXPLAIN (ANALYZE,BUFFERS) SELECT * FROM "Payment" WHERE "orderId"='drill-order' AND "requestKeyHash"='k40000';
EXPLAIN (ANALYZE,BUFFERS) SELECT * FROM "PaymentCase" WHERE "accountId"='merchant' AND "objectKey"='c40000' AND status<>'RESOLVED';
EXPLAIN (ANALYZE,BUFFERS) SELECT * FROM "PaymentTransaction" WHERE "accountId"='merchant' AND "movementKey"='m40000';
SQL
}
{
for f in apps/api/prisma/migrations/*/migration.sql; do
  if [[ $f < apps/api/prisma/migrations/20261226 ]]; then cat "$f"; echo; fi
done
cat ops/backup/drill-fixture.sql
cat <<'SQL'
SHOW server_version;
CREATE TEMP VIEW history AS SELECT 'fact' AS k,to_jsonb(t) AS v FROM "PaymentTransaction" t
 UNION ALL SELECT 'grant',to_jsonb(g) FROM "PeriodGrant" g
 UNION ALL SELECT 'allocation',to_jsonb(a) FROM "OrderAllocation" a
 UNION ALL SELECT 'intent',to_jsonb(i) FROM "RefundIntent" i
 UNION ALL SELECT 'payment',jsonb_build_array(id,provider,"externalId","merchantReference","accountId",status,amount,currency) FROM "Payment";
INSERT INTO "MerchantAccount"(id,provider,environment,merchant)
 SELECT 'a'||i,'PLATEGA','MOCK','bank'||i FROM generate_series(1,100) i;
INSERT INTO "Payment"(id,"orderId",provider,status,amount,currency,"accountId","externalId","merchantReference","requestKeyHash",channel,"expiresAt","updatedAt")
 SELECT 'p'||i,'drill-order','PLATEGA','SUCCEEDED',10000,'RUB','merchant','e'||i,'r'||i,'k'||i,'SBP',now(),now() FROM generate_series(1,50000) i;
INSERT INTO "PaymentTransaction"(id,"accountId","movementKey",kind,"amountMinor",currency,"providerTime",evidence,"externalPaymentId","merchantReference","paymentId")
 SELECT 'f'||i,'merchant','m'||i,'CAPTURE',10000,'RUB',now(),'LOOKUP','e'||i,'r'||i,'p'||i FROM generate_series(1,50000) i;
INSERT INTO "PaymentCase"(id,"accountId","objectKey",kind,reason,status,details,"updatedAt")
 SELECT 'c'||i,'merchant','c'||i,'CHECK','CHECK',(CASE WHEN i%100=0 THEN 'OPEN' ELSE 'RESOLVED' END)::"PaymentCaseStatus",'{}',now() FROM generate_series(1,50000) i;
INSERT INTO "WebhookEvent"(id,provider,"eventKey",payload,"signatureValid","accountId",fingerprint,evidence,"processedAt","nextCheckAt")
 SELECT 'w'||i,'PLATEGA','key'||i,jsonb_build_object('externalPaymentId','unknown'||i),true,'merchant','hash'||i,'WEBHOOK',
 CASE WHEN i%1000<>0 THEN now() END,CASE WHEN i%1000=0 THEN now() END FROM generate_series(1,20000) i;
CREATE TEMP TABLE before AS TABLE history;
SELECT k,count(*) FROM before GROUP BY k;
EXPLAIN (ANALYZE,BUFFERS) SELECT * FROM "MerchantAccount" WHERE provider='PLATEGA' AND environment='MOCK' AND merchant='bank90';
EXPLAIN (ANALYZE,BUFFERS) SELECT * FROM "PaymentTransaction" WHERE id='f40000';
SQL
compare
cat <<'SQL'
EXPLAIN (ANALYZE,BUFFERS) SELECT EXISTS (
 SELECT FROM "WebhookEvent" e WHERE "accountId"='merchant' AND "processedAt" IS NULL
 AND (payload->>'externalPaymentId' IS NULL OR payload->>'externalPaymentId'='e40000'
 OR payload->>'merchantReference'='r40000' OR payload#>>'{movement,originalMovementKey}'='m40000'
 OR EXISTS (SELECT FROM "Payment" p WHERE p."orderId"='drill-order' AND p."accountId"='merchant'
 AND (p."merchantReference"=e.payload->>'merchantReference' OR p."externalId"=e.payload->>'externalPaymentId'))));
SQL
for f in apps/api/prisma/migrations/20261226*/migration.sql; do cat "$f"; echo; done
cat <<'SQL'
DO $$ BEGIN IF EXISTS ((table before except all table history) union all (table history except all table before)) THEN RAISE EXCEPTION 'history changed'; END IF; END $$;
INSERT INTO "MovementProof"("movementId",version,source,"sourceKey",digest,assertion,conflict)
 SELECT 'f'||i,1,'LOOKUP','source','digest','{}',false FROM generate_series(1,50000) i;
INSERT INTO "MerchantRevision"("accountId",version,config) SELECT id,1,jsonb_build_object('fixture',repeat('x',400)) FROM "MerchantAccount" WHERE id<>'merchant';
UPDATE "MerchantAccount" SET lifecycle='ACTIVE',"configVersion"=1 WHERE id<>'merchant';
-- Exercise old enum-only writer after the expansion.
INSERT INTO "MerchantAccount"(id,provider,environment,merchant) VALUES ('old','PLATEGA','MOCK','old');
DO $$ BEGIN IF NOT EXISTS (SELECT FROM "MerchantAccount" WHERE id='old' AND "providerKey"='PLATEGA') THEN RAISE EXCEPTION 'old writer'; END IF; END $$;
SQL
compare
cat <<'SQL'
EXPLAIN (ANALYZE,BUFFERS) SELECT * FROM "MerchantRevision" WHERE "accountId"='a90' AND version=1;
EXPLAIN (ANALYZE,BUFFERS) SELECT m.*,r.config FROM "MerchantAccount" m JOIN "MerchantRevision" r ON r."accountId"=m.id AND r.version=m."configVersion" WHERE m.lifecycle='ACTIVE' AND m.environment='MOCK';
EXPLAIN (ANALYZE,BUFFERS) SELECT * FROM "MovementProof" WHERE "movementId"='f40000' AND source='LOOKUP' AND "sourceKey"='source' AND digest='digest';
EXPLAIN (ANALYZE,BUFFERS) SELECT * FROM mzt_effective_movement WHERE id='f40000';
EXPLAIN (ANALYZE,BUFFERS) SELECT pending FROM public.mzt_capture_pending WHERE id='f40000' AND "orderId"='drill-order';
SQL
} | docker exec -i "$db" psql -Xq -v ON_ERROR_STOP=1 -U postgres

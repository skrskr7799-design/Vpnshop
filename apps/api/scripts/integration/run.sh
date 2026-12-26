#!/usr/bin/env bash
set -Eeuo pipefail
phase=setup
trap 'if [[ "${GITHUB_ACTIONS:-}" == true ]]; then echo "::error::Disposable PostgreSQL phase $phase failed at line $LINENO"; fi' ERR
cd "$(dirname "$0")/../.."

# Ignore ambient database URLs (including developers' local .env). Only the newly
# allocated PostgreSQL credentials below are used by Prisma and Vitest.
unset DATABASE_URL TEST_DATABASE_URL TEST_PASSKEY_DATABASE_URL TEST_WORKER_DATABASE_URL PGHOST PGPORT PGUSER PGDATABASE PGPASSWORD
tmp=$(mktemp -d)
owned_container=
monitor_pid=
stop_monitor() {
  if [[ -n "$monitor_pid" ]]; then
    kill "$monitor_pid" 2>/dev/null || true
    wait "$monitor_pid" 2>/dev/null || true
    monitor_pid=
  fi
}
cleanup() {
  stop_monitor
  if [[ -n "$owned_container" ]]; then docker rm -f "$owned_container" >/dev/null; fi
  rm -rf -- "$tmp"
}
trap cleanup EXIT
password=$(openssl rand -hex 20)
export VPNSHOP_TEST_MARKER
VPNSHOP_TEST_MARKER=$(openssl rand -hex 16)
# The research workflow uses a fresh owned DB, never the ordinary CI service.
# Both this process and PostgreSQL must be descendants of the verified slice.
research_parent=()
if [[ -n "${VPNSHOP_RLP_CGROUP:-}" ]]; then
  [[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
  [[ "$VPNSHOP_RLP_CGROUP" == rlp00.slice && -z "${VPNSHOP_SERVICE_ID:-}" ]]
  [[ "$(docker info -f '{{.CgroupDriver}}')" == systemd && "$(docker info -f '{{.CgroupVersion}}')" == 2 ]]
  [[ "$(awk -F: '$1=="0"{print $3}' /proc/self/cgroup)" == /rlp00.slice/* ]]
  read -r quota period </sys/fs/cgroup/rlp00.slice/cpu.max
  [[ "$quota" =~ ^[0-9]+$ && "$period" =~ ^[0-9]+$ ]]
  (( quota == 2 * period ))
  [[ "$(cat /sys/fs/cgroup/rlp00.slice/memory.max)" == 4294967296 ]]
  [[ "$(cat /sys/fs/cgroup/rlp00.slice/memory.swap.max)" == 0 ]]
  research_parent=(--cgroup-parent rlp00.slice)
fi
if [[ -n "${VPNSHOP_SERVICE_ID:-}" ]]; then
  [[ "${GITHUB_ACTIONS:-}" == true && "$VPNSHOP_SERVICE_ID" =~ ^[a-f0-9]{64}$ ]]
  container=$VPNSHOP_SERVICE_ID
else
  owned_container=$(docker run -d --rm "${research_parent[@]}" --publish 127.0.0.1::5432 \
    -e "POSTGRES_PASSWORD=$password" -e VPNSHOP_DISPOSABLE=integration \
    postgres:17-alpine@sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32)
  container=$owned_container
fi
[[ "$(docker exec "$container" printenv VPNSHOP_DISPOSABLE)" == integration ]]
if [[ -n "${VPNSHOP_RLP_CGROUP:-}" ]]; then
  pg_pid=$(docker inspect -f '{{.State.Pid}}' "$container")
  [[ "$pg_pid" =~ ^[1-9][0-9]*$ ]]
  [[ "$(awk -F: '$1=="0"{print $3}' "/proc/$pg_pid/cgroup")" == /rlp00.slice/* ]]
  echo "RLP00: verified API test process and fresh PostgreSQL under shared 2 CPU / 4 GiB / no swap cgroup."
fi
port=$(docker inspect --format '{{(index (index .NetworkSettings.Ports "5432/tcp") 0).HostPort}}' "$container")
[[ "$port" =~ ^[0-9]+$ ]]
for _ in {1..45}; do
  if docker exec "$container" pg_isready -h 127.0.0.1 -q; then break; fi
  sleep 1
done
sql() { docker exec -i "$container" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$1"; }
# CREATE fails on reuse. The setup never adopts existing databases or roles.
sql postgres <<SQL
CREATE ROLE vpnshop_migrator LOGIN PASSWORD '$password';
CREATE ROLE vpnshop_suite LOGIN PASSWORD '$VPNSHOP_TEST_MARKER';
CREATE DATABASE vpnshop_suite OWNER vpnshop_migrator;
CREATE DATABASE vpnshop_legacy OWNER vpnshop_migrator;
REVOKE ALL ON DATABASE vpnshop_suite, vpnshop_legacy FROM PUBLIC;
GRANT CONNECT ON DATABASE vpnshop_suite TO vpnshop_suite;
SQL
base="postgresql://vpnshop_migrator:$password@127.0.0.1:$port"
export DATABASE_URL="$base/vpnshop_suite"
phase=clean-deploy
pnpm exec prisma migrate deploy
pnpm exec prisma migrate deploy
pnpm exec prisma migrate status
phase=clean-schema
check_schema() {
  local output
  if ! output=$(pnpm exec prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --exit-code 2>&1); then
    printf '%s\n' "$output"
    if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
      printf '%s\n' "$output" | sed -n '/\[~\]\|\[+\]\|\[-\]\|^  [+-]\|^Error:/s/^/::error::/p'
    fi
    return 1
  fi
}
check_schema
phase=legacy-baseline

# Build the pre-migration catalog independently from the versioned baseline SQL.
# This blob belongs to apps/api/prisma/schema.prisma at the accepted FND-01 commit.
git show 43dd45835c2280c6ee831c0a3ca0f96f151a8ae2:apps/api/prisma/schema.prisma > "$tmp/legacy.prisma"
export DATABASE_URL="$base/vpnshop_legacy"
pnpm exec prisma migrate diff --from-empty --to-schema-datamodel "$tmp/legacy.prisma" --script > "$tmp/legacy.sql"
sql vpnshop_legacy < <(printf 'SET ROLE vpnshop_migrator;\n'; cat "$tmp/legacy.sql")
sql vpnshop_legacy < scripts/integration/legacy.sql
legacy_diff() {
  pnpm exec prisma migrate diff --from-schema-datasource "$tmp/legacy.prisma" --to-schema-datamodel "$tmp/legacy.prisma" --exit-code
}
# Prove a drifted legacy fixture stops before recording any migration history.
sql vpnshop_legacy <<< 'CREATE INDEX fnd02_drift_probe ON "Order"(amount)'
drift_status=0
legacy_diff || drift_status=$?
[[ "$drift_status" == 2 ]]
sql vpnshop_legacy <<< 'DROP INDEX fnd02_drift_probe'
legacy_diff

snapshot() {
  # Compare the original columns of tables that received additive migrations.
  {
    docker exec "$container" pg_dump -U postgres -d vpnshop_legacy --data-only --schema=public \
      --exclude-table=public._prisma_migrations --exclude-table='public."ProviderKey"'  --exclude-table='public."Subscription"' --exclude-table='public."FulfillmentJob"' --exclude-table='public."AdminSession"' --exclude-table='public."Plan"' --exclude-table='public."AuditLog"' --exclude-table='public."User"' --exclude-table='public."AuthIdentity"' --exclude-table='public."PendingRegistration"' --exclude-table='public."Session"' --exclude-table='public."Order"' --exclude-table='public."Payment"' --exclude-table='public."WebhookEvent"' --exclude-table='public."VerificationToken"' --inserts --no-owner --no-privileges |
      sed -n '/^INSERT INTO /p'
    sql vpnshop_legacy <<'SQL'
COPY (SELECT id, "userId", "tokenHash", ip, "userAgent", "createdAt", "lastSeenAt", "idleExpiresAt", "expiresAt" FROM "AdminSession") TO STDOUT;
COPY (SELECT id, code, name, "deviceLimit", "isActive", "sortOrder" FROM "Plan") TO STDOUT;
COPY (SELECT id, "actorId", action, entity, "entityId", data, ip, "createdAt" FROM "AuditLog") TO STDOUT;
COPY (SELECT id, email, "emailVerifiedAt", role, status, "remnawaveUserId", "createdAt", "updatedAt" FROM "User") TO STDOUT;
COPY (SELECT id, "userId", provider, "providerId", "passwordHash", "verifiedAt", "createdAt" FROM "AuthIdentity") TO STDOUT;
COPY (SELECT id,email,"passwordHash","tokenHash","expiresAt","createdAt" FROM "PendingRegistration") TO STDOUT;
COPY (SELECT id, "userId", "familyId", "tokenHash", "userAgent", ip, "expiresAt", "revokedAt", "rotatedAt", "createdAt" FROM "Session") TO STDOUT;
COPY (SELECT id, "userId", "planId", "durationMonths", "deviceLimit", currency, amount,
  status, "expiresAt", "paidAt", "fulfilledAt", "createdAt", "updatedAt" FROM "Order") TO STDOUT;
COPY (SELECT id, "orderId", provider, "externalId", status, amount, currency, "providerData",
  "paidAt", "createdAt", "updatedAt" FROM "Payment") TO STDOUT;
COPY (SELECT id, "userId", type, "tokenHash", "expiresAt", "usedAt", "createdAt" FROM "VerificationToken") TO STDOUT;
COPY (SELECT id, provider, "eventKey", payload, "signatureValid", "receivedAt", "processedAt", error
  FROM "WebhookEvent") TO STDOUT;
COPY (SELECT id, "orderId", status, attempts, "nextAttemptAt", "targetExpireAt", "lockedAt",
  "lastError", "completedAt", "createdAt" FROM "FulfillmentJob") TO STDOUT;
SQL
  } | LC_ALL=C sort
}
snapshot > "$tmp/before"
[[ "$(wc -l < "$tmp/before")" -eq 15 ]]
pnpm exec prisma migrate resolve --applied 20261121000000_baseline
for pass in 1 2; do
  phase=legacy-deploy-$pass
  pnpm exec prisma migrate deploy
  pnpm exec prisma migrate status
  phase=legacy-schema-$pass
  check_schema
  phase=legacy-invariants-$pass
  # Re-execute the exact idempotent DML from the migration.
  awk '/^-- BEGIN legacy subscription backfill$/{copy=1; next}
       /^-- END legacy subscription backfill$/{copy=0} copy'     prisma/migrations/20261121040000_subscription_allocation/migration.sql > "$tmp/subscription-backfill.sql"
  [[ -s "$tmp/subscription-backfill.sql" ]]
  sql vpnshop_legacy < "$tmp/subscription-backfill.sql"
  sql vpnshop_legacy < scripts/integration/constraints.sql
  sql vpnshop_legacy <<'SQL'
DO $$ BEGIN
 IF (SELECT array_agg(id ORDER BY id) FROM "ProviderKey") IS DISTINCT FROM
    (SELECT array_agg(k::text ORDER BY k::text) FROM unnest(enum_range(NULL::"PaymentProvider")) k)
 OR EXISTS (SELECT FROM "Payment" WHERE "providerKey" IS DISTINCT FROM provider::text OR "configVersion" IS NOT NULL)
 OR EXISTS (SELECT FROM "WebhookEvent" WHERE "providerKey" IS DISTINCT FROM provider::text OR "configVersion" IS NOT NULL)
 THEN RAISE EXCEPTION 'Provider catalog backfill mismatch'; END IF;
END $$;
SQL
  snapshot > "$tmp/after"
  cmp "$tmp/before" "$tmp/after"
  echo "Legacy pass $pass: 15 fixture rows preserved, sha256 $(sha256sum "$tmp/after" | cut -d' ' -f1)" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
done
phase=staff-v2-legacy-cutover
sql postgres <<< 'CREATE DATABASE vpnshop_staff_legacy OWNER vpnshop_migrator'
mkdir -p "$tmp/staff-base/migrations"
git show db4624ad6d9899bb4cde0f07801309165d8f215b:apps/api/prisma/schema.prisma > "$tmp/staff-base/schema.prisma"
cp prisma/migrations/migration_lock.toml "$tmp/staff-base/migrations/"
for migration in prisma/migrations/2026112[1-3]*; do
  cp -R "$migration" "$tmp/staff-base/migrations/"
done
export DATABASE_URL="$base/vpnshop_staff_legacy"
pnpm exec prisma migrate deploy --schema "$tmp/staff-base/schema.prisma"
sql vpnshop_staff_legacy < scripts/integration/staff-v2.sql
pnpm exec prisma migrate deploy
pnpm exec prisma migrate deploy
sql vpnshop_staff_legacy < scripts/integration/staff-v2-check.sql

phase=v200-release-upgrade
sql postgres <<< 'CREATE DATABASE vpnshop_v200 OWNER vpnshop_migrator'
mkdir "$tmp/v200"
git -C ../.. archive 594476766180425c08e7aeada6668bb4799207e2 apps/api/prisma | tar -x -C "$tmp/v200"
export DATABASE_URL="$base/vpnshop_v200"
pnpm exec prisma migrate deploy --schema "$tmp/v200/apps/api/prisma/schema.prisma"
sql vpnshop_v200 <<'SQL'
INSERT INTO "User" (id, role, "updatedAt") VALUES ('baseline-owner', 'OWNER', NOW());
INSERT INTO "StaffCredential" ("userId", username, "passwordHash")
  VALUES ('baseline-owner','baseline-owner','retained-staff-fixture-hash');
INSERT INTO "User" (id, email, "updatedAt") VALUES ('baseline-client','old@example.invalid', NOW());
INSERT INTO "AuthIdentity" (id, "userId", provider, "providerId", "passwordHash")
  VALUES ('baseline-identity','baseline-client','EMAIL','old@example.invalid','retained-fixture-hash');
INSERT INTO "PendingRegistration" (id,email,"passwordHash","tokenHash","expiresAt")
  VALUES ('baseline-claim','pending@example.invalid','pending-fixture-hash','retained-fixture-token', NOW() + INTERVAL '1 day');
SQL
pnpm exec prisma migrate deploy
check_schema
sql vpnshop_v200 <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM "User" u JOIN "StaffCredential" s ON s."userId" = u.id
                 WHERE u.id = 'baseline-owner' AND u.role = 'OWNER' AND s."passwordHash" = 'retained-staff-fixture-hash') OR
     NOT EXISTS (SELECT FROM "AuthIdentity" WHERE "userId" = 'baseline-client' AND "passwordHash" = 'retained-fixture-hash') OR
     NOT EXISTS (SELECT FROM "PendingRegistration" WHERE id = 'baseline-claim' AND "passwordHash" = 'pending-fixture-hash'
                 AND "tokenHash" = 'retained-fixture-token' AND "approvalHash" IS NULL) THEN
    RAISE EXCEPTION 'V2.0.0 account or credential was changed during upgrade';
  END IF;
END
$$;
SQL

phase=v201-release-upgrade
sql postgres <<< 'CREATE DATABASE vpnshop_v201 OWNER vpnshop_migrator'
mkdir "$tmp/v201"
git -C ../.. archive 8849e848ea78d0bf5d6032fd34c184ebbc64d762 apps/api/prisma | tar -x -C "$tmp/v201"
export DATABASE_URL="$base/vpnshop_v201"
pnpm exec prisma migrate deploy --schema "$tmp/v201/apps/api/prisma/schema.prisma"
sql vpnshop_v201 <<'SQL'
INSERT INTO "User" (id,email,"updatedAt") VALUES
  ('v201-customer','v201@example.invalid',NOW()), ('v201-permanent','v201-permanent@example.invalid',NOW());
INSERT INTO "AuthIdentity" (id,"userId",provider,"providerId","verifiedAt")
  VALUES ('v201-identity','v201-customer','GOOGLE','fixture-google-sub',NOW());
INSERT INTO "AuthIdentity" (id,"userId",provider,"providerId","passwordHash")
  VALUES ('v201-regular','v201-permanent','EMAIL','v201-permanent@example.invalid','keep-fixture-hash');
INSERT INTO "AuthIdentity" (id,"userId",provider,"providerId","passwordHash","temporaryPasswordExpiresAt")
  VALUES ('v201-retired','v201-customer','EMAIL','v201@example.invalid','retire-fixture-hash',NOW()+INTERVAL '1 day');
INSERT INTO "SessionFamily" (id,"userId","expiresAt")
  VALUES ('v201-family','v201-customer',NOW()+INTERVAL '1 day');
INSERT INTO "AdminOperationalSettings" (id,version,"paymentLagWarnSeconds") VALUES ('default',5,300);
INSERT INTO "Plan" (id,code,name,"deviceLimit") VALUES ('v201-plan','baseline','Before upgrade',4);
INSERT INTO "PlanPrice" (id,"planId","durationMonths",currency,amount) VALUES ('v201-price','v201-plan',1,'RUB',42000);
INSERT INTO "OfferVersion" (id,"planPriceId",version,name,"durationMonths","deviceLimit",currency,amount,"publishedAt")
VALUES ('v201-offer','v201-price',1,'Before upgrade',1,4,'RUB',42000,NOW());
INSERT INTO "Order" (id,"userId","planId","durationMonths","deviceLimit",currency,amount,"offerVersionId","checkoutKeyHash","checkoutPolicyVersion","expiresAt","updatedAt")
  VALUES ('v201-order','v201-customer','v201-plan',1,4,'RUB',42000,'v201-offer','v201-checkout-identity',1,NOW()+INTERVAL '1 day',NOW());
INSERT INTO "Payment" (id,"orderId",provider,"externalId",amount,currency,"updatedAt")
  VALUES ('v201-payment','v201-order','PLATEGA','v201-external-payment',42000,'RUB',NOW());
INSERT INTO "Subscription" (id,"userId") VALUES ('v201-subscription','v201-customer');
INSERT INTO "PanelBinding" ("subscriptionId","panelInstance",origin,username,marker,"remoteUserId")
  VALUES ('v201-subscription','v201-panel','https://panel.example.invalid','Existing_Panel_Name','v201-marker',420);
SQL
pnpm exec prisma migrate deploy
check_schema
sql vpnshop_v201 <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM "User" u JOIN "SessionFamily" f ON f."userId" = u.id
                 JOIN "AuthIdentity" i ON i."userId" = u.id
                 WHERE u.id = 'v201-customer' AND u.email = 'v201@example.invalid'
                   AND u."subscriptionLinkPolicy" = 'INHERIT' AND u."panelRotationUses" = 0 AND NOT u."marketingNoticesOptIn" AND f.id = 'v201-family'
                   AND f."loginMethod" IS NULL AND f."revokedAt" IS NULL
                   AND i."providerId" = 'fixture-google-sub' AND i."verifiedAt" IS NOT NULL) OR
     NOT EXISTS (SELECT FROM "AdminOperationalSettings" WHERE id = 'default' AND version = 5
                 AND "paymentLagWarnSeconds" = 300 AND "subscriptionLinkAllowed") OR
     NOT EXISTS (SELECT FROM "OfferVersion" WHERE id = 'v201-offer' AND amount = 42000 AND "withdrawnAt" IS NULL) OR
     EXISTS (SELECT FROM "PanelInventory" WHERE "purchasePauseUntil" IS NOT NULL) OR
     EXISTS (SELECT FROM "MztName") OR
     EXISTS (SELECT FROM "User" WHERE id LIKE 'v201-%' AND "mztNameRequired") OR
     EXISTS (SELECT FROM "AudienceCampaign") OR
     NOT EXISTS (SELECT FROM "AuthIdentity" WHERE id = 'v201-regular' AND "passwordHash" = 'keep-fixture-hash' AND NOT "passwordRecoveryRequired") OR
     NOT EXISTS (SELECT FROM "Payment" p JOIN "Order" o ON o.id = p."orderId"
                 WHERE p.id = 'v201-payment' AND p."externalId" = 'v201-external-payment' AND p.amount = 42000
                   AND o.id = 'v201-order' AND o."offerVersionId" = 'v201-offer') OR
     NOT EXISTS (SELECT FROM "Subscription" s JOIN "PanelBinding" b ON b."subscriptionId" = s.id
                 WHERE s.id = 'v201-subscription' AND s."userId"='v201-customer' AND b.username = 'Existing_Panel_Name'
                   AND b."remoteUserId" = 420 AND b.marker = 'v201-marker') OR
     NOT EXISTS (SELECT FROM "AuthIdentity" WHERE id = 'v201-retired' AND "passwordHash" IS NULL AND "passwordRecoveryRequired") THEN
    RAISE EXCEPTION 'V2.0.1 session, identity or operator settings changed during upgrade';
  END IF;
END
$$;
SQL

phase=v203-release-upgrade
sql postgres <<< 'CREATE DATABASE vpnshop_v203 OWNER vpnshop_migrator'
mkdir "$tmp/v203"
git -C ../.. archive f1d0a66aadc44d9bde416bf4c18f6a6dfd166da2 apps/api/prisma | tar -x -C "$tmp/v203"
export DATABASE_URL="$base/vpnshop_v203"
pnpm exec prisma migrate deploy --schema "$tmp/v203/apps/api/prisma/schema.prisma"
sql vpnshop_v203 <<'SQL'
INSERT INTO "User" (id, email, "updatedAt") VALUES ('v203-customer','v203@example.invalid',NOW());
INSERT INTO "User" (id, role, "updatedAt") VALUES ('v203-staff','OWNER',NOW());
INSERT INTO "StaffCredential" ("userId", username, "passwordHash") VALUES ('v203-staff','v203-owner','v203-fixture-password-hash');
INSERT INTO "SessionFamily" (id,"userId","expiresAt","loginMethod") VALUES ('v203-session','v203-customer',NOW()+INTERVAL '1 day','GOOGLE');
SQL
pnpm exec prisma migrate deploy
pnpm exec prisma migrate deploy
check_schema
sql vpnshop_v203 <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM "SessionFamily" WHERE id='v203-session' AND "loginMethod"='GOOGLE'
      AND NOT "passkeyLogin" AND "revokedAt" IS NULL) OR
     NOT EXISTS (SELECT FROM "StaffCredential" WHERE "userId"='v203-staff' AND version=1
      AND "passwordHash"='v203-fixture-password-hash' AND "passkeyInvalidatedAt" IS NULL) OR
     EXISTS (SELECT FROM "PasskeyCredential") OR EXISTS (SELECT FROM "PasskeyChallenge") THEN
    RAISE EXCEPTION 'v2.0.3 sign-in state was not preserved';
  END IF;
END $$;
SQL

phase=passkey-runtime-roles
sql postgres <<SQL
CREATE ROLE mzt_public LOGIN PASSWORD '$password';
CREATE ROLE mzt_admin LOGIN PASSWORD '$password';
CREATE ROLE mzt_worker LOGIN PASSWORD '$password';
CREATE ROLE mzt_billing;
CREATE ROLE mzt_notifications;
CREATE ROLE mzt_backup;
CREATE ROLE mzt_monitor;
CREATE DATABASE vpnshop_worker TEMPLATE vpnshop_suite OWNER vpnshop_migrator;
REVOKE CONNECT ON DATABASE vpnshop_worker FROM PUBLIC;
GRANT CONNECT ON DATABASE vpnshop_worker TO mzt_worker;
CREATE DATABASE vpnshop_passkeys TEMPLATE vpnshop_suite OWNER vpnshop_migrator;
CREATE DATABASE vpnshop_v210 OWNER vpnshop_migrator;
REVOKE CONNECT ON DATABASE vpnshop_passkeys, vpnshop_v210 FROM PUBLIC;
GRANT CONNECT ON DATABASE vpnshop_passkeys, vpnshop_v210 TO mzt_public, mzt_admin;
SQL
sql vpnshop_worker < ../../ops/db/grants.sql
export TEST_WORKER_DATABASE_URL="$base/vpnshop_worker"
sql vpnshop_passkeys < ../../ops/db/grants.sql
export TEST_PASSKEY_DATABASE_URL="$base/vpnshop_passkeys"

phase=financial-role-boundary
# Keep the synthetic fixture inside one transaction. The ACL probe ends with ROLLBACK.
{ sed '/^COMMIT;/d' ../../ops/backup/drill-fixture.sql; cat scripts/integration/financial-acl.sql; } | sql vpnshop_passkeys

phase=v261-existing-profile-upgrade
mkdir "$tmp/v261"
git -C ../.. archive d342f0ada378963dd4a275c03e69371dd16aff57 apps/api/prisma | tar -x -C "$tmp/v261"
sql postgres <<'SQL'
CREATE DATABASE vpnshop_v261 OWNER vpnshop_migrator;
SQL
export DATABASE_URL="$base/vpnshop_v261"
pnpm exec prisma migrate deploy --schema "$tmp/v261/apps/api/prisma/schema.prisma"
sql vpnshop_v261 <<'SQL'
INSERT INTO "User" (id,"updatedAt") VALUES ('existing',now());
INSERT INTO "Subscription" (id,"userId",revision) VALUES ('s','existing',1);
INSERT INTO "PanelBinding" ("subscriptionId","panelInstance",origin,username,marker,"remoteUserId","confirmedRevision","confirmedAt")
VALUES ('s','instance','https://example.invalid','previous','vpnshop:previous',713,1,now());
INSERT INTO "DesiredAssignment" (id,"subscriptionId",revision,enabled,reason,"createdAt")
VALUES ('d','s',1,false,'PANEL_ADOPTION_BASELINE',now());
INSERT INTO "PanelObservation" (id,"assignmentId","panelInstance",revision,"remoteUserId",status,"expiresAt","deviceLimit",squads,"observedAt",owner,generation,comparison)
VALUES ('e','d','instance',1,713,'ACTIVE','2029-01-01',5,ARRAY['11111111-1111-4111-8111-111111111111'],now(),'lease',1,'PANEL_PROFILE_ADOPTED');
INSERT INTO "PeriodGrant" (id,"subscriptionId",serial,"startAt","endAt","createdAt","calendarVersion","deviceLimit","panelObservationId")
VALUES ('g','s',1,'2026-01-01','2029-01-01','2026-01-01',1,5,'e');
SQL
phase=v263-contact-upgrade
mkdir "$tmp/v263"
git -C ../.. archive 7453226a3fc0d78cdfd5c471c95bea34b5114cb4 apps/api/prisma | tar -x -C "$tmp/v263"
pnpm exec prisma migrate deploy --schema "$tmp/v263/apps/api/prisma/schema.prisma"
sql vpnshop_v261 <<'SQL'
INSERT INTO "User" (id,"updatedAt",email,"emailVerifiedAt") VALUES ('legacy',now(),'legacy@example.invalid',now());
INSERT INTO "Subscription" (id,"userId",revision) VALUES ('ls','legacy',1);
INSERT INTO "PanelBinding" ("subscriptionId","panelInstance",origin,username,marker,"remoteUserId","legacyCreatedAt")
VALUES ('ls','instance','https://example.invalid','old_user','legacy:v1:'||repeat('a',64),714,now());
SQL
phase=v264-commercial-upgrade
mkdir "$tmp/v264"
git -C ../.. archive bd4cabbfac4dac27856a68a05b6133f8f01950f0 apps/api/prisma | tar -x -C "$tmp/v264"
pnpm exec prisma migrate deploy --schema "$tmp/v264/apps/api/prisma/schema.prisma"
sql vpnshop_v261 <<'SQL'
INSERT INTO "AdminOperationalSettings" (id,version,"legacyAdoption") VALUES ('default',7,'{"mode":"MANUAL"}');
INSERT INTO "PanelInventory" (id,"panelInstance","panelOrigin") VALUES ('lookup','instance','https://example.invalid');
SQL
phase=v265-identity-upgrade
mkdir "$tmp/v265"
git -C ../.. archive 6126afbc62e2f9e8c9beaba3209fc7e034c9406f apps/api/prisma | tar -x -C "$tmp/v265"
pnpm exec prisma migrate deploy --schema "$tmp/v265/apps/api/prisma/schema.prisma"
pnpm exec prisma migrate deploy
sql vpnshop_v261 <<'SQL'
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM "AdminOperationalSettings" WHERE id='default' AND version=7
       AND "legacyAdoption"->>'mode'='MANUAL' AND "commercialCreation" IS NULL AND "identityRules" IS NULL AND "activationRules" IS NULL)
     OR EXISTS (SELECT FROM "PanelBinding" WHERE "commercialReservation" IS NOT NULL)
     OR NOT EXISTS (SELECT FROM "PanelInventory" WHERE id='lookup' AND "discoveryUserId" IS NULL AND status='QUEUED')
  THEN RAISE EXCEPTION 'commercial policy or existing discovery changed on upgrade'; END IF;
  IF NOT EXISTS (SELECT FROM "Subscription" s JOIN "PeriodGrant" g ON g."subscriptionId"=s.id
    WHERE s."adoptedProfile" AND s."adoptedDeviceLimit"=5 AND s."adminDeviceLimit" IS NULL
      AND NOT s."adminDeviceLimitInherited" AND cardinality(s."adoptedSquads")=1
      AND g.id='g' AND g."deviceLimit"=5 AND g."endAt"='2029-01-01' AND g."panelObservationId"='e')
  THEN RAISE EXCEPTION 'v2.6.1 profile upgrade failed'; END IF;
  IF (SELECT count(*) FROM "PanelBinding" WHERE marker IN ('vpnshop:previous','legacy:v1:'||repeat('a',64))) <> 2
    OR EXISTS (SELECT FROM "PanelInventory" WHERE "discoveryUserId" IS NOT NULL)
    OR EXISTS (SELECT FROM "AdminOperationalSettings" WHERE "legacyAdoption"->>'mode'='AUTO')
  THEN RAISE EXCEPTION 'v2.6.3 binding or opt-in changed'; END IF;
END $$;
SQL

phase=v250-binding-upgrade
# v2.5.0 and accepted 01A.3 have the same Prisma tree (7f77310d).
mkdir "$tmp/v250"
git -C ../.. archive 5d4f2e75d7e6fb9660138f23518cd1f311e3be6c apps/api/prisma | tar -x -C "$tmp/v250"
sql postgres <<'SQL'
CREATE DATABASE vpnshop_v250 OWNER vpnshop_migrator;
SQL
export DATABASE_URL="$base/vpnshop_v250"
pnpm exec prisma migrate deploy --schema "$tmp/v250/apps/api/prisma/schema.prisma"
sql vpnshop_v250 <<'SQL'
INSERT INTO "User" (id, "updatedAt") VALUES ('prior', NOW());
INSERT INTO "Subscription" (id, "userId", revision) VALUES ('prior-sub','prior',1);
INSERT INTO "PanelBinding" ("subscriptionId","panelInstance",origin,username,marker,"remoteUserId","createDispatched","confirmedRevision","confirmedAt")
VALUES ('prior-sub','staging-test','https://panel.example.invalid','previous','vpnshop:previous',713,true,1,NOW());
INSERT INTO "PeriodGrant" (id,"subscriptionId",serial,"startAt","endAt","createdAt","calendarVersion","deviceLimit","adminCommandId")
VALUES ('prior-grant','prior-sub',1,'2026-10-01','2027-10-01','2026-10-01',1,5,'previous-command');
INSERT INTO "AdminOperationalSettings" (id,version) VALUES ('default',17);
INSERT INTO "User" (id,role,status,"updatedAt") VALUES ('owner04','OWNER','ACTIVE',now()),('retired04','SUPPORT','BLOCKED',now());
INSERT INTO "StaffCredential" ("userId",username,"passwordHash","deactivatedAt")
VALUES ('owner04','owner04','fixture',NULL), ('retired04','retired04','fixture',now());
INSERT INTO "AdminSession" (id,"userId","tokenHash","idleExpiresAt","expiresAt") VALUES ('session04','owner04','fixture',now()+interval '1 hour',now()+interval '1 day');
INSERT INTO "PasskeyCredential" (id,"userId",realm,"rpId","credentialId","userHandle","publicKey",counter,"deviceType","backedUp",label)
SELECT id,id,'STAFF','example.invalid',id,id,'fixture',0,'singleDevice',false,'fixture' FROM "User" WHERE id IN ('owner04','retired04');
INSERT INTO "StaffInvite" (id,"issuedBy",email,role,"tokenHash","expiresAt","consumedAt")
SELECT id,'owner04',id||'@example.invalid','ADMIN',id,deadline,used FROM (VALUES
  ('active',now()+interval '1 day',NULL), ('expired',now()-interval '1 day',NULL), ('used',now()+interval '1 day',now())) f(id,deadline,used);
INSERT INTO "StaffReset" (id,"userId","actorId",version,"caseId","expiresAt","approvedBy")
SELECT id,'retired04','owner04',1,'case04',"expiresAt",CASE WHEN id='used' THEN 'prior-approver' END FROM "StaffInvite";
SQL
pnpm exec prisma migrate deploy
check_schema
sql vpnshop_v250 <<'SQL'
DO $$
BEGIN
  IF EXISTS (SELECT FROM "StaffInvite" WHERE "consumedAt" IS NULL AND "expiresAt" > now())
    OR EXISTS (SELECT FROM "StaffReset" WHERE "approvedBy" IS NULL AND "expiresAt" > now())
    OR NOT EXISTS (SELECT FROM "StaffInvite" WHERE id='active' AND "revocationReason"='MIGRATION' AND "revokedAt"="expiresAt")
    OR NOT EXISTS (SELECT FROM "StaffReset" WHERE id='active' AND "cancellationReason"='MIGRATION' AND "canceledAt"="expiresAt")
    OR EXISTS (SELECT FROM "StaffInvite" WHERE id<>'active' AND "revokedAt" IS NOT NULL)
    OR EXISTS (SELECT FROM "StaffReset" WHERE id<>'active' AND "canceledAt" IS NOT NULL OR "requesterVersion" IS NOT NULL)
    OR NOT EXISTS (SELECT FROM "StaffReset" WHERE id='used' AND "approvedBy"='prior-approver')
    OR NOT EXISTS (SELECT FROM "StaffInvite" WHERE id='used' AND "consumedAt" IS NOT NULL)
    OR NOT EXISTS (SELECT FROM "AdminSession" WHERE id='session04' AND "revokedAt" IS NULL)
    OR NOT EXISTS (SELECT FROM "PasskeyCredential" WHERE id='owner04' AND "revokedAt" IS NULL)
    OR NOT EXISTS (SELECT FROM "PasskeyCredential" WHERE id='retired04' AND "revokedAt" IS NOT NULL)
    OR NOT EXISTS (SELECT FROM "StaffCredential" WHERE "userId"='retired04' AND "archivedAt" IS NULL AND "deactivatedAt" IS NOT NULL)
  THEN RAISE EXCEPTION 'Staff upgrade changed historical evidence or left authority live'; END IF;
  BEGIN
    UPDATE "StaffCredential" SET "archivedAt"=now() WHERE "userId"='owner04';
    RAISE EXCEPTION 'Archive check missing';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM "PanelBinding" WHERE "subscriptionId"='prior-sub' AND "remoteUserId"=713
      AND username='previous' AND marker='vpnshop:previous' AND "createDispatched" AND "confirmedRevision"=1 AND "legacyCreatedAt" IS NULL)
    OR NOT EXISTS (SELECT FROM "PeriodGrant" WHERE id='prior-grant' AND "deviceLimit"=5 AND "endAt"='2027-10-01')
    OR NOT EXISTS (SELECT FROM "AdminOperationalSettings" WHERE version=17 AND "legacyAdoption" IS NULL AND "allowActivationWithoutReference" IS FALSE)
  THEN RAISE EXCEPTION 'v2.5.0 binding, rights or policy changed'; END IF;
END $$;
SQL

phase=v210-release-upgrade
mkdir "$tmp/v210"
git -C ../.. archive 54803aefff8098e1918ee9612d2d2c13933c7b39 apps/api/prisma | tar -x -C "$tmp/v210"
export DATABASE_URL="$base/vpnshop_v210"
pnpm exec prisma migrate deploy --schema "$tmp/v210/apps/api/prisma/schema.prisma"
sql vpnshop_v210 <<'SQL'
INSERT INTO "User" (id, "updatedAt") VALUES ('v210-owner', NOW());
INSERT INTO "PasskeyCredential" (id,"userId",realm,"rpId","credentialId","userHandle","publicKey",counter,transports,"deviceType","backedUp",label)
VALUES ('v210-key','v210-owner','CUSTOMER','shop.example.invalid','fixture-credential','fixture-user-handle',decode('01','hex'),0,'{}','multiDevice',true,'existing key');
INSERT INTO "SessionFamily" (id,"userId","expiresAt","passkeyLogin") VALUES ('v210-session','v210-owner',NOW()+INTERVAL '1 day',true);
SQL
pnpm exec prisma migrate deploy
check_schema
sql vpnshop_v210 < ../../ops/db/grants.sql
sql vpnshop_v210 <<'SQL'
BEGIN;
INSERT INTO "AdminOperationalSettings" (id,"legacyAdoption") VALUES ('default',jsonb_build_object(
  'mode','MANUAL','instance','test','origin','https://example.invalid','commandId',gen_random_uuid()));
SET LOCAL ROLE mzt_public;
INSERT INTO "User" (id,email,"emailVerifiedAt","updatedAt") VALUES ('contact','verified@example.org',now(),now());
DO $$ BEGIN
  IF has_table_privilege(current_user,'public."PanelInventory"','INSERT')
    OR has_column_privilege(current_user,'public."AdminOperationalSettings"','legacyAdoption','SELECT')
    OR has_function_privilege(current_user,'public.mzt_queue_contact_discovery()','EXECUTE')
  THEN RAISE EXCEPTION 'discovery grants leaked'; END IF;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF (SELECT count(*) FROM "PanelInventory" WHERE "discoveryUserId"='contact') <> 1
  THEN RAISE EXCEPTION 'registration did not enqueue discovery'; END IF;
END $$;
ROLLBACK;
SET ROLE mzt_public;
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM "PasskeyCredential" WHERE id='v210-key' AND "revokedAt" IS NULL AND "backedUp")
     OR NOT EXISTS (SELECT FROM "SessionFamily" WHERE id='v210-session' AND "passkeyLogin" AND "revokedAt" IS NULL)
     OR has_table_privilege(current_user,'public."PasskeyChallenge"','UPDATE') THEN
    RAISE EXCEPTION 'v2.1.0 passkey or runtime grants not preserved';
  END IF;
END $$;
SQL

phase=customer-key-restore
# Match the ACL-free logical restore. No runtime connections before grants.
sql postgres <<'SQL'
CREATE DATABASE vpnshop_restored OWNER vpnshop_migrator TEMPLATE template0;
REVOKE CONNECT ON DATABASE vpnshop_restored FROM PUBLIC;
SQL
docker exec "$container" pg_dump -U postgres --role=mzt_backup --enable-row-security --no-owner --no-acl -Fc vpnshop_v210 |
  docker exec -i "$container" pg_restore -U postgres --role=vpnshop_migrator --exit-on-error --single-transaction \
    --no-owner --no-acl -d vpnshop_restored
for pass in 1 2; do
  { echo 'SET ROLE vpnshop_migrator;'; cat ../../ops/db/grants.sql; } | sql vpnshop_restored
done
sql vpnshop_restored <scripts/integration/runtime-metrics.sql
sql vpnshop_restored <<'SQL'
DO $$ BEGIN
  IF has_function_privilege('mzt_monitor','mzt_panel_cooldown(text,bigint)','EXECUTE') OR
     NOT has_function_privilege('mzt_worker','mzt_panel_cooldown(text,bigint)','EXECUTE') OR
     has_table_privilege('mzt_public','"PanelCooldown"','UPDATE') THEN RAISE EXCEPTION 'Invalid restored cooldown ACL'; END IF;
END $$;
SET ROLE vpnshop_migrator;
DO $$
BEGIN
  IF (SELECT count(*) FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
      AND p.proname IN ('mzt_customer_passkey_metadata','mzt_revoke_customer_passkey')
      AND pg_get_userbyid(p.proowner)=current_user AND p.prosecdef AND p.proconfig=ARRAY['search_path=pg_catalog']
      AND has_function_privilege('mzt_admin',p.oid,'EXECUTE')
      AND NOT EXISTS (SELECT FROM pg_roles r WHERE r.rolname LIKE 'mzt_%' AND r.rolname <> 'mzt_admin'
                      AND has_function_privilege(r.oid,p.oid,'EXECUTE'))) <> 2 THEN
    RAISE EXCEPTION 'Incorrect restored owner or ACL';
  END IF;
END $$;
SET ROLE mzt_public;
DO $$ BEGIN
  IF has_table_privilege(current_user,'public."CustomerIdentityLimit"','SELECT')
    OR has_table_privilege(current_user,'public."ContactQuarantine"','SELECT')
    OR has_column_privilege(current_user,'public."AdminOperationalSettings"','identityRules','SELECT')
    OR has_column_privilege(current_user,'public."PanelBinding"','contactTransition','UPDATE')
    OR mzt_identity_permissions('v210-owner','v210-session') IS NULL
    OR mzt_identity_permissions('another','v210-session') IS NOT NULL
    OR mzt_stage_contact('another','v210-session','wrong','email','foreign@example.invalid',null)
    OR has_function_privilege('mzt_worker','mzt_stage_contact(text,text,text,text,text,text)','EXECUTE')
    OR has_function_privilege(current_user,'mzt_rearm_contact(text,text,text,text,text,integer)','EXECUTE')
    OR has_function_privilege('mzt_worker','mzt_rearm_contact(text,text,text,text,text,integer)','EXECUTE')
    OR NOT has_function_privilege('mzt_admin','mzt_rearm_contact(text,text,text,text,text,integer)','EXECUTE')
    THEN RAISE EXCEPTION 'Invalid account policy ACL after restore'; END IF;
END $$;
SET ROLE mzt_admin;
DO $$
BEGIN
  IF EXISTS (SELECT FROM "PasskeyCredential" WHERE id='v210-key')
    OR NOT EXISTS (SELECT FROM public.mzt_customer_passkey_metadata('v210-owner','shop.example.invalid',1,NULL,NULL) WHERE id='v210-key')
    OR NOT EXISTS (SELECT FROM "SessionFamily" WHERE id='v210-session' AND "revokedAt" IS NULL)
  THEN RAISE EXCEPTION 'Restored customer key, session or realm isolation failed'; END IF;
END $$;
SET ROLE vpnshop_migrator;
REVOKE EXECUTE ON FUNCTION public.mzt_customer_passkey_metadata(text,text,integer,timestamp,text),
  public.mzt_revoke_customer_passkey(text,text,text) FROM mzt_admin;
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_proc p CROSS JOIN pg_roles r WHERE r.rolname LIKE 'mzt_%'
      AND p.proname IN ('mzt_customer_passkey_metadata','mzt_revoke_customer_passkey')
      AND has_function_privilege(r.oid,p.oid,'EXECUTE')) THEN
    RAISE EXCEPTION 'Incompatible writer still has customer key access';
  END IF;
END $$;
SQL

export DATABASE_URL="$base/vpnshop_suite"
export MAIL_TRANSPORT_ENABLED=true
phase=suite-grants
# Only the runtime schema is writable, with DML privileges on application tables.
sql vpnshop_suite <<SQL
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA test_guard;
CREATE TABLE test_guard.instance (marker text PRIMARY KEY);
CREATE FUNCTION test_guard.fail_audit_fixture() RETURNS trigger LANGUAGE plpgsql AS \$\$
BEGIN
  IF NEW.reason = 'fixture audit insert failure' THEN RAISE EXCEPTION 'test audit failure'; END IF;
  RETURN NEW;
END \$\$;
CREATE TRIGGER fixture_audit_failure BEFORE INSERT ON "AuditLog"
FOR EACH ROW EXECUTE FUNCTION test_guard.fail_audit_fixture();

INSERT INTO test_guard.instance VALUES ('$VPNSHOP_TEST_MARKER');
GRANT USAGE ON SCHEMA test_guard, public TO vpnshop_suite;
GRANT EXECUTE ON FUNCTION mzt_lock_offer_plan(text), mzt_lock_order(text) TO vpnshop_suite;
GRANT SELECT ON "_prisma_migrations" TO vpnshop_suite;
GRANT EXECUTE ON FUNCTION mzt_lock_notice_recipient(text), mzt_lock_panel_profile_owner(text) TO vpnshop_suite;
GRANT SELECT, INSERT, UPDATE, DELETE ON "NotificationOutbox", "CustomerNotice", "OfferPublication", "CustomerSegment", "AdminAudiencePreview", "AudienceCampaign", "AudienceCampaignRecipient", "PanelInventory", "PanelInventoryFinding", "MztName" TO vpnshop_suite;
GRANT SELECT, INSERT, UPDATE, DELETE ON "PanelAccessAction" TO vpnshop_suite;
GRANT EXECUTE ON FUNCTION mzt_revoke_customer_passkeys(text) TO vpnshop_suite;
-- Only the disposable combined-role suite needs this additional fixture ACL.
GRANT EXECUTE ON FUNCTION public.mzt_managed_create_receipt(text) TO vpnshop_suite;
GRANT EXECUTE ON FUNCTION public.mzt_paid_assignment(text,text), public.mzt_creation_block(text,text,text,text),
  public.mzt_contact_progress(text,text,text) TO vpnshop_suite;
GRANT SELECT ON test_guard.instance TO vpnshop_suite;
GRANT SELECT, INSERT, UPDATE, DELETE ON "User","AuthIdentity","Session","PendingRegistration",
  "VerificationToken","AdminTotp","AdminRecoveryCode","AdminSession","Plan","PlanPrice","OfferVersion","Order",
  "Payment","WebhookEvent","FulfillmentJob","FulfillmentLease","MerchantAccount","PaymentCase","SessionFamily","OAuthFlow","IdentityProof","AuthMailWindow" TO vpnshop_suite;
GRANT SELECT, INSERT, UPDATE, TRUNCATE ON "RefundIntent" TO vpnshop_suite;
GRANT SELECT, INSERT, TRUNCATE ON "RefundPolicy","RefundDecision","DisputeEvidence" TO vpnshop_suite;
GRANT SELECT, INSERT, UPDATE, TRUNCATE ON "ReversalWork" TO vpnshop_suite;
GRANT SELECT, INSERT, UPDATE, DELETE ON "AdminOperationalSettings", "WorkerHeartbeat" TO vpnshop_suite;
GRANT SELECT, INSERT, TRUNCATE ON "AuditLog" TO vpnshop_suite;
GRANT SELECT, INSERT, UPDATE, DELETE ON "StaffCredential","StaffChallenge","StaffInvite","StaffReset","AdminConfirmation","AdminCommand" TO vpnshop_suite;
GRANT SELECT, INSERT, UPDATE, DELETE ON "SupportCase", "SupportReadCursor" TO vpnshop_suite;
GRANT SELECT, INSERT, DELETE ON "SupportMessage", "SupportEvent" TO vpnshop_suite;
GRANT SELECT, INSERT, UPDATE, DELETE ON "PasskeyCredential", "PasskeyChallenge", "StaffOperationalRead" TO vpnshop_suite;
-- TRUNCATE permits guarded suite reset without allowing ledger UPDATE/DELETE.
GRANT SELECT, INSERT, TRUNCATE ON "MovementProof","CaseCause" TO vpnshop_suite;
GRANT USAGE ON SCHEMA mzt_finance TO vpnshop_suite;
GRANT SELECT,INSERT,UPDATE,DELETE,TRUNCATE ON ALL TABLES IN SCHEMA mzt_finance TO vpnshop_suite;
GRANT EXECUTE ON FUNCTION mzt_finance.schedule(text,text,text,timestamptz) TO vpnshop_suite;
GRANT SELECT ON mzt_effective_movement, mzt_capture_pending, mzt_commerce_movement TO vpnshop_suite;
GRANT SELECT, INSERT ON "ProviderKey" TO vpnshop_suite;
GRANT SELECT, INSERT, TRUNCATE ON "MerchantRevision","RoutingPolicy" TO vpnshop_suite;
GRANT TRUNCATE ON "Payment","WebhookEvent" TO vpnshop_suite;
GRANT TRUNCATE ON "PaymentCase" TO vpnshop_suite;
GRANT SELECT, INSERT, TRUNCATE ON "PaymentTransaction", "OrderAllocation", "PeriodGrant",
  "Adjustment", "DesiredAssignment" TO vpnshop_suite;
GRANT UPDATE ("adminEndAt") ON "PeriodGrant" TO vpnshop_suite;
GRANT SELECT, INSERT, UPDATE, TRUNCATE ON "ServiceHold", "Subscription" TO vpnshop_suite;
GRANT TRUNCATE ON "FulfillmentLease", "FulfillmentJob" TO vpnshop_suite;
GRANT EXECUTE ON FUNCTION mzt_stage_contact(text,text,text,text,text,text) TO vpnshop_suite;
GRANT EXECUTE ON FUNCTION mzt_rearm_contact(text,text,text,text,text,integer) TO vpnshop_suite;
GRANT EXECUTE ON FUNCTION mzt_identity_permissions(text,text) TO vpnshop_suite;
GRANT EXECUTE ON FUNCTION public.mzt_panel_cooldown(text,bigint) TO vpnshop_suite;
GRANT SELECT, INSERT, UPDATE, TRUNCATE ON "CustomerIdentityLimit" TO vpnshop_suite;
GRANT SELECT, INSERT, UPDATE, TRUNCATE ON "PanelBinding" TO vpnshop_suite;
GRANT SELECT, INSERT, TRUNCATE ON "PanelObservation" TO vpnshop_suite;
SQL
export TEST_DATABASE_URL="postgresql://vpnshop_suite:$VPNSHOP_TEST_MARKER@127.0.0.1:$port/vpnshop_suite"
export DATABASE_URL="$TEST_DATABASE_URL"
phase=suite-tests
CHROMIUM_BIN=${CHROMIUM_BIN:-$(command -v google-chrome || command -v chromium)}
export CHROMIUM_BIN
test -x "$CHROMIUM_BIN"
# Observe slow queries on the verified disposable CI service only. Never log
# SQL text, row data, credentials or connection strings. No server tuning.
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
  (
    trap 'exit 0' TERM INT
    while sleep 10; do
      sample=$(timeout 5s docker exec -i "$container" psql -X -A -t -q -v ON_ERROR_STOP=1 \
        -U postgres -d vpnshop_suite <<'SQL' 2>/dev/null || true
SELECT concat('elapsed_s=', round(extract(epoch from clock_timestamp()-query_start)::numeric,1),
              ' state=', state, ' wait=', coalesce(wait_event_type || '/' || wait_event,'CPU/runnable'),
              ' blockers=', cardinality(pg_blocking_pids(pid)))
FROM pg_stat_activity
WHERE datname = 'vpnshop_suite' AND usename = 'vpnshop_suite'
  AND state = 'active' AND clock_timestamp()-query_start > interval '5 seconds';
SQL
)
      if [[ -n "$sample" ]]; then
        printf 'PostgreSQL slow query sample (%s UTC):\n%s\n' "$(date -u +%FT%T)" "$sample"
        if command -v vmstat >/dev/null; then vmstat 1 2 || true; fi
      fi
    done
  ) &
  monitor_pid=$!
fi
vitest_status=0
pnpm exec vitest run --config vitest.integration.config.ts --reporter=default --reporter=json --outputFile.json="$tmp/tests.json" || vitest_status=$?
stop_monitor
node scripts/integration/check-results.mjs "$tmp/tests.json" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
exit "$vitest_status"

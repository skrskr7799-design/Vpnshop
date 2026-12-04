import { Prisma } from "@prisma/client";
import { AppError } from "../../lib/errors";
import { can, type AdminRole } from "./admin.permissions";

function workerAlert(now: Date) {
  const cutoff = new Date(+now - 60_000);
  return Prisma.sql`
    SELECT 'worker:' || h.id || ':' || state.kind || ':' ||
             (extract(epoch FROM state.since) * 1000)::bigint::text AS id,
      state.kind, h.id AS "targetId", state.since AS "createdAt", h."observedAt",
      CASE WHEN state.kind = 'WORKER_STALE' THEN 'STALE' ELSE 'FRESH' END AS freshness
    FROM (
      SELECT id, "observedAt", ready, "readyChangedAt" FROM "WorkerHeartbeat"
      WHERE "observedAt" <= ${now} ORDER BY "observedAt" DESC, id DESC LIMIT 1
    ) h
    CROSS JOIN LATERAL (
      SELECT CASE WHEN h."observedAt" <= ${cutoff} THEN 'WORKER_STALE' ELSE 'WORKER_NOT_READY' END AS kind,
        CASE WHEN h."observedAt" <= ${cutoff} THEN h."observedAt" ELSE h."readyChangedAt" END AS since
    ) state
    WHERE state.since IS NOT NULL AND (state.kind = 'WORKER_STALE' OR NOT h.ready)
      AND NOT EXISTS (
        SELECT 1 FROM "WorkerHeartbeat" live
        WHERE live.ready AND live."observedAt" > ${cutoff} AND live."observedAt" <= ${now}
      )`;
}

export function operationalNotificationSources(role: AdminRole, now: Date) {
  const sources: Prisma.Sql[] = [];
  if (can(role, "users:write")) sources.push(Prisma.sql`
    SELECT 'registration:' || p.id AS id, 'REGISTRATION_REVIEW' AS kind, p.id AS "targetId", p."createdAt",
      NULL::timestamp AS "observedAt", NULL::text AS freshness
    FROM "PendingRegistration" p
    WHERE p."expiresAt" > ${now} AND p."passwordHash" IS NOT NULL AND p."approvalHash" IS NOT NULL`);
  if (can(role, "finance:read")) sources.push(Prisma.sql`
    SELECT 'payment:' || c.id AS id, 'PAYMENT_CASE' AS kind, c.id AS "targetId", c."createdAt",
      NULL::timestamp AS "observedAt", NULL::text AS freshness
    FROM "PaymentCase" c JOIN "MerchantAccount" a ON a.id = c."accountId"
    WHERE c.status IN ('OPEN', 'INVESTIGATING') AND a.environment <> 'MOCK'`);
  if (can(role, "jobs:read")) sources.push(Prisma.sql`
    SELECT 'job:' || j.id || ':' || j."verificationEpoch" AS id, 'FULFILLMENT_REVIEW' AS kind, j.id AS "targetId",
      coalesce(j."completedAt", j."createdAt") AS "createdAt", NULL::timestamp AS "observedAt", NULL::text AS freshness
    FROM "FulfillmentJob" j
    LEFT JOIN "DesiredAssignment" d ON d.id = j."assignmentId"
    LEFT JOIN "Subscription" s ON s.id = d."subscriptionId" AND s.revision = d.revision
    LEFT JOIN "Order" o ON o.id = j."orderId" AND j."assignmentId" IS NULL
    WHERE j.status IN ('FAILED', 'NEEDS_REVIEW') AND (s.id IS NOT NULL OR o.status = 'PAID')`);
  if (can(role, "ops:read")) sources.push(workerAlert(now));
  return sources.length ? Prisma.join(sources, " UNION ALL ") : Prisma.sql`
    SELECT NULL::text AS id, NULL::text AS kind, NULL::text AS "targetId", NULL::timestamp AS "createdAt",
      NULL::timestamp AS "observedAt", NULL::text AS freshness WHERE false`;
}

export async function markOperationRead(db: Prisma.TransactionClient, role: AdminRole, userId: string, id: string, now: Date) {
  const sources = operationalNotificationSources(role, now);
  const [event] = await db.$queryRaw<{ id: string }[]>`SELECT source.id FROM (${sources}) source WHERE source.id = ${id}`;
  if (!event) throw new AppError(404, "NOT_FOUND");
  await db.staffOperationalRead.createMany({ data: [{ readerId: userId, eventId: id, readAt: now }], skipDuplicates: true });

  // Keep receipts for active objects even if an employee's role no longer exposes that source.
  // Prune only resolved older entries, on a bounded write. They cannot reappear by pagination or polling.
  const all = operationalNotificationSources("OWNER", now);
  await db.$executeRaw`DELETE FROM "StaffOperationalRead" r WHERE r."readerId" = ${userId} AND r."eventId" IN (
    SELECT old."eventId" FROM "StaffOperationalRead" old
    WHERE old."readerId" = ${userId} AND old."readAt" < ${new Date(+now - 90 * 86_400_000)}
      AND NOT EXISTS (SELECT 1 FROM (${all}) current WHERE current.id = old."eventId")
    ORDER BY old."readAt" LIMIT 32
  )`;
}

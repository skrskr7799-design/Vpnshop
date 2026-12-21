import { effectiveLimit } from "../subscriptions/device-policy";
import { AppError } from "../../lib/errors";
import { wakeWorker } from "../../lib/wake";
import { randomUUID } from "node:crypto";
import { Prisma, type Subscription } from "@prisma/client";
import { stagingPanelSettings } from "../../config/staging-panel";
import { prisma } from "../../lib/prisma";
import { dbNow } from "../commerce/offers";
import { writeAudit } from "../admin/admin.audit";

export type Db = Prisma.TransactionClient;

export async function subscriptionTransaction<T>(operation: (db: Db) => Promise<T>): Promise<T> {
  for (let retry = 0; ; retry++) {
    try {
      return await prisma.$transaction(operation, { isolationLevel: "ReadCommitted" });
    } catch (error) {
      const dbError = error as { code?: string; meta?: { code?: string } };
      const retryable = dbError?.code === "P2034" ||
        (dbError?.code === "P2010" && ["40001", "40P01"].includes(dbError.meta?.code ?? ""));
      if (!retryable || retry === 2) throw error;
    }
  }
}

export async function lockSubscription(db: Db, userId: string) {
  const [subscription] = await db.$queryRaw<Subscription[]>`
    SELECT * FROM "Subscription" WHERE "userId" = ${userId} FOR UPDATE`;
  return subscription;
}

export async function createSubscription(db: Db, userId: string, options?: { requireNew: true }) {
  const [legacy] = await db.$queryRaw<{ existing: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM "User" u WHERE u.id = ${userId} AND u."remnawaveUserId" IS NOT NULL
      UNION ALL SELECT 1 FROM "Order" o WHERE o."userId" = ${userId} AND o.status IN ('PAID','FULFILLED')
        AND NOT EXISTS (SELECT 1 FROM "OrderAllocation" a WHERE a."orderId" = o.id)
    ) AS existing`;
  const inserted = await db.$executeRaw`
    INSERT INTO "Subscription" (id, "userId", "legacyUnverified")
    VALUES (${randomUUID()}, ${userId}, ${legacy?.existing ?? false})
    ON CONFLICT ("userId") DO NOTHING`;
  if (options?.requireNew && !inserted) throw new AppError(409, "INITIAL_GRANT_UNAVAILABLE");
  return (await lockSubscription(db, userId))!;
}

export function auditDecision(db: Db, subscriptionId: string, action: string, data: Prisma.InputJsonObject, actorId: string | null = null) {
  return writeAudit(db, { actorId, action, entity: "subscription", entityId: subscriptionId, data });
}

const instantEquals = (a: Date | null, b: Date | null) => a?.getTime() === b?.getTime();

export function periodEnd(grant: { endAt: Date; adminEndAt: Date | null; adjustment?: { effectiveAt: Date } | null }) {
  return new Date(Math.min(+grant.endAt, +(grant.adminEndAt ?? grant.endAt), +(grant.adjustment?.effectiveAt ?? grant.endAt)));
}

export async function periodTail(db: Db, subscriptionId: string) {
  const [tail] = await db.$queryRaw<{ serial: number; endAt: Date | null }[]>`
    SELECT COALESCE(max(serial), 0) AS serial,
      max(COALESCE("adminEndAt", "endAt")) FILTER (WHERE COALESCE("adminEndAt", "endAt") > "startAt") AS "endAt"
    FROM "PeriodGrant" WHERE "subscriptionId" = ${subscriptionId}`;
  return tail!;
}

// Must be called under the subscription row lock.
export async function projectAssignment(db: Db, subscription: Subscription, now: Date, reason: string, force = false, observedSquads?: string[]) {
  const candidates = await db.periodGrant.findMany({
    where: { subscriptionId: subscription.id, endAt: { gt: now } },
    orderBy: { startAt: "asc" }, include: { adjustment: true, panelObservation: { select: { squads: true } } },
  });
  const bounds = candidates.flatMap(grant => {
    const end = periodEnd(grant);
    return end <= now || end <= grant.startAt ? [] : [{ grant, end }];
  });
  const first = bounds[0];
  const active = first && first.grant.startAt <= now ? first : undefined;
  const nextBoundaryAt = active?.end ?? first?.grant.startAt ?? null;
  const held = subscription.legacyUnverified || !!await db.serviceHold.findFirst({
    where: { subscriptionId: subscription.id, releasedAt: null }, select: { id: true },
  });
  const projected = active && !held && reason !== "PANEL_ADOPTION_BASELINE" ? active : null;
  const previous = subscription.revision ? await db.desiredAssignment.findUniqueOrThrow({
    where: { subscriptionId_revision: { subscriptionId: subscription.id, revision: subscription.revision } },
  }) : undefined;
  if (subscription.adminShortenRevision && reason !== "PANEL_ADOPTION_BASELINE") {
    const binding = await db.panelBinding.findUnique({ where: { subscriptionId: subscription.id }, select: { confirmedRevision: true } });
    const applied = binding?.confirmedRevision && binding.confirmedRevision >= subscription.adminShortenRevision &&
      (!projected || await db.desiredAssignment.findFirst({ where: {
        subscriptionId: subscription.id, revision: { gte: subscription.adminShortenRevision, lte: binding.confirmedRevision },
        reason: "ADMIN_SHORTEN", enabled: true,
        observations: { some: { status: "ACTIVE", comparison: "MATCHED" } },
      }, select: { id: true } }));
    if (!applied) reason = "ADMIN_SHORTEN";
  }
  let expiresAt = projected?.end ?? null;
  if (expiresAt && ["ADMIN_EXTEND", "ADMIN_SHORTEN", "PANEL_PROFILE_RESOLVED"].includes(reason)) {
    for (const period of bounds.slice(1)) {
      if (period.grant.startAt > expiresAt) break;
      expiresAt = period.end;
    }
  }
  // Default groups are issuance policy, not a policy for an existing remote account.
  const binding = projected && previous && await db.panelBinding.findUnique({
    where: { subscriptionId: subscription.id }, select: { remoteUserId: true, createDispatched: true },
  });
  const issued = !!binding && (binding.remoteUserId !== null || binding.createDispatched);
  const lastEnabled = issued && (previous?.enabled ? previous : await db.desiredAssignment.findFirst({
    where: { subscriptionId: subscription.id, enabled: true }, orderBy: { revision: "desc" },
    select: { internalSquads: true },
  }));
  const data = {
    internalSquads: projected
      ? subscription.adoptedProfile ? subscription.adoptedSquads
        : observedSquads ?? (issued ? (lastEnabled ? lastEnabled.internalSquads : []) :
          projected.grant.panelObservation?.squads ?? stagingPanelSettings()?.REMNAWAVE_STAGING_SQUADS ?? previous?.internalSquads ?? [])
      : [],
    subscriptionId: subscription.id, enabled: projected !== null,
    grantId: projected?.grant.id ?? null, deviceLimit: projected ? effectiveLimit(subscription, projected.grant.deviceLimit) : null,
    expiresAt, nextBoundaryAt,
  };
  if (previous && !force) {
    if (previous.grantId === data.grantId && previous.enabled === data.enabled &&
        previous.deviceLimit === data.deviceLimit && previous.internalSquads.join(",") === data.internalSquads.join(",") &&
        instantEquals(previous.expiresAt, data.expiresAt) &&
        instantEquals(previous.nextBoundaryAt, nextBoundaryAt)) return previous;
  }
  const assignment = await db.desiredAssignment.create({
    data: { ...data, revision: subscription.revision + 1, createdAt: now, reason },
  });
  await db.subscription.update({
    where: { id: subscription.id }, data: { revision: assignment.revision, nextBoundaryAt },
  });
  await db.fulfillmentJob.create({ data: { assignmentId: assignment.id, nextAttemptAt: now } });
  await wakeWorker(db, assignment.enabled && !assignment.internalSquads.length && !subscription.adoptedProfile && !issued);
  return assignment;
}

// Shared by the advisory scan and the authoritative locked selection. Old revisions,
// intentionally empty adopted profiles and dispatched creates never consume page slots.
export const pausedSource = Prisma.sql`
  FROM "DesiredAssignment" a
  JOIN "Subscription" s ON s.id = a."subscriptionId" AND s.revision = a.revision
  WHERE a.enabled AND cardinality(a."internalSquads") = 0 AND NOT s."adoptedProfile"
    AND NOT EXISTS (SELECT 1 FROM "PanelBinding" b WHERE b."subscriptionId" = s.id
      AND (b."remoteUserId" IS NOT NULL OR b."createDispatched"))`;

// Reserve at least half of a mixed pass for calendar transitions. Unused capacity
// goes to recovery. Each ID is attempted once, including locked and unchanged rows.
export async function refreshDueAssignments(limit = 20, recoverPausedAssignments = false,
  stopping = () => false, pausedIds?: string[]) {
  const candidates = recoverPausedAssignments ? pausedIds ?? (await prisma.$queryRaw<{ id: string }[]>`
    SELECT a.id ${pausedSource} ORDER BY a.id LIMIT ${limit}`).map(row => row.id) : [];
  const boundaryLimit = pausedIds ? limit - candidates.length : limit - Math.min(candidates.length, Math.floor(limit / 2));
  let processed = 0;
  while (processed < boundaryLimit && !stopping()) {
    const changed = await subscriptionTransaction(async db => {
      const [subscription] = await db.$queryRaw<Subscription[]>`
        SELECT s.* FROM "Subscription" s
        WHERE s."nextBoundaryAt" <= (statement_timestamp() AT TIME ZONE 'UTC')
          AND s."nextBoundaryAt" <= (clock_timestamp() AT TIME ZONE 'UTC')
        ORDER BY s."nextBoundaryAt", s.id LIMIT 1 FOR UPDATE SKIP LOCKED`;
      if (!subscription) return false;
      await projectAssignment(db, subscription, await dbNow(db), "PERIOD_BOUNDARY");
      return true;
    });
    if (!changed) break;
    processed++;
  }
  for (const id of candidates.slice(0, limit - processed)) {
    if (stopping()) break;
    const changed = await subscriptionTransaction(async db => {
      const [subscription] = await db.$queryRaw<Subscription[]>`
        SELECT s.* ${pausedSource} AND a.id = ${id} FOR UPDATE OF s SKIP LOCKED`;
      if (!subscription) return false;
      const projected = await projectAssignment(db, subscription, await dbNow(db), "PERIOD_BOUNDARY");
      return projected.revision !== subscription.revision;
    });
    if (changed) processed++;
  }
  return processed;
}

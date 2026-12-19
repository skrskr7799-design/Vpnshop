import { effectiveLimit } from "../subscriptions/device-policy";
import { Prisma, type JobStatus } from "@prisma/client";
import type { OwnerSubscription } from "@vpn/shared";
import { z } from "zod";
import { keysetBoundary, keysetPage, keysetQuery, newestFirst } from "../../lib/keyset";
import { subscriptionDelivery } from "../account/projections";
import { inventoryContacts } from "../fulfillment/panel-contacts";
import type { AssignmentPanel } from "../remnawave/remnawave.assignment";
import { coverage, effectiveGrantEnd, termType, unlimitedSince } from "../subscriptions/term";

export const registryQuery = keysetQuery.extend({
  userId: z.uuid().optional(), term: z.enum(["UNLIMITED", "FINITE"]).optional(),
  right: z.enum(["ACTIVE", "EXPIRED", "HELD", "SCHEDULED"]).optional(),
  delivery: z.literal("REVIEW").optional(),
});
type Query = z.infer<typeof registryQuery>;
type Facts = {
  id: string | null; endsAt: Date | null; rightStatus: NonNullable<OwnerSubscription["subscription"]>["rightStatus"];
  grantId: string | null; enabled: boolean | null; jobStatus: JobStatus | null;
  currentId: string | null; startAt: Date | null; effectiveEndAt: Date | null; deviceLimit: number | null;
  futureId: string | null; futureStart: Date | null; futureEnd: Date | null;
  unlimited: number; counts: Record<string, number>;
};

// Compute dimensions over the snapshot, then seek. Keep the existing user-scoped
// unlimitedCount; counts below describe the full filtered result, including overlaps.
export function registrySql(now: Date, { userId, term, right, delivery, limit }: Query, key?: ReturnType<typeof keysetBoundary>) {
  const owner = userId ? Prisma.sql`AND "subscriptionId" = (SELECT id FROM "Subscription" WHERE "userId" = ${userId})` : Prisma.empty;
  return Prisma.sql`
    WITH facts AS (
      SELECT c.*, c."endsAt" >= ${unlimitedSince()} AS unlimited,
        d."grantId", d.enabled, j.status AS "jobStatus",
        (c."legacyUnverified" OR j.status = 'NEEDS_REVIEW') IS TRUE AS review,
        CASE WHEN c."legacyUnverified" THEN 'LEGACY_REVIEW'
          WHEN NULLIF(b."blockedReason", '') IS NOT NULL OR h."subscriptionId" IS NOT NULL THEN 'HELD'
          WHEN c."endsAt" IS NOT NULL THEN 'ACTIVE'
          WHEN c."hasRemaining" THEN 'SCHEDULED'
          WHEN history."subscriptionId" IS NOT NULL THEN 'EXPIRED'
          ELSE 'EMPTY' END AS "rightStatus"
      FROM (${coverage(now, userId)}) c
      LEFT JOIN (SELECT DISTINCT "subscriptionId" FROM "ServiceHold" WHERE "releasedAt" IS NULL ${owner}) h
        ON h."subscriptionId" = c.id
      LEFT JOIN (SELECT DISTINCT "subscriptionId" FROM "PeriodGrant" WHERE TRUE ${owner}) history
        ON history."subscriptionId" = c.id
      LEFT JOIN "PanelBinding" b ON b."subscriptionId" = c.id
      LEFT JOIN "DesiredAssignment" d ON d."subscriptionId" = c.id AND d.revision = c.revision
      LEFT JOIN "FulfillmentJob" j ON j."assignmentId" = d.id
    ), filtered AS (
      SELECT * FROM facts WHERE TRUE
        ${term ? Prisma.sql`AND unlimited = ${term === "UNLIMITED"}` : Prisma.empty}
        ${right ? Prisma.sql`AND "rightStatus" = ${right}` : Prisma.empty}
        ${delivery ? Prisma.sql`AND review` : Prisma.empty}
    ), visible AS (
      SELECT * FROM filtered
      ${key ? Prisma.sql`WHERE ("createdAt", id) < (${key.createdAt}, ${key.id})` : Prisma.empty}
      ORDER BY "createdAt" DESC, id DESC LIMIT ${limit + 1}
    ), totals AS (
      SELECT json_build_object('total', count(*),
        'ACTIVE', count(*) FILTER (WHERE "rightStatus" = 'ACTIVE'),
        'EXPIRED', count(*) FILTER (WHERE "rightStatus" = 'EXPIRED'),
        'HELD', count(*) FILTER (WHERE "rightStatus" = 'HELD'),
        'SCHEDULED', count(*) FILTER (WHERE "rightStatus" = 'SCHEDULED'),
        'REVIEW', count(*) FILTER (WHERE review),
        'UNLIMITED', count(*) FILTER (WHERE unlimited)) AS counts,
        (SELECT count(*)::int FROM facts WHERE unlimited) AS unlimited
      FROM filtered
    )
    SELECT v.id, v."endsAt", v."rightStatus", v."grantId", v.enabled, v."jobStatus", totals.*,
      p.id AS "currentId", p."startAt", p."effectiveEndAt", p."deviceLimit",
      f.id AS "futureId", f."startAt" AS "futureStart", f."effectiveEndAt" AS "futureEnd"
    FROM totals LEFT JOIN visible v ON true
    LEFT JOIN LATERAL (
      SELECT g.id, g."startAt", g."deviceLimit", ${effectiveGrantEnd} AS "effectiveEndAt"
      FROM "PeriodGrant" g LEFT JOIN "Adjustment" a ON a."grantId" = g.id
      WHERE g."subscriptionId" = v.id AND g."startAt" <= ${now} AND ${effectiveGrantEnd} > ${now}
      ORDER BY g."startAt", g.serial LIMIT 1
    ) p ON true
    LEFT JOIN LATERAL (
      SELECT g.id, g."startAt", ${effectiveGrantEnd} AS "effectiveEndAt"
      FROM "PeriodGrant" g LEFT JOIN "Adjustment" a ON a."grantId" = g.id
      WHERE g."subscriptionId" = v.id AND g."startAt" > ${now} AND ${effectiveGrantEnd} > g."startAt"
      ORDER BY g."startAt", g.serial LIMIT 1
    ) f ON true`;
}

export async function subscriptionRegistry(db: Prisma.TransactionClient, now: Date, panel: AssignmentPanel | undefined,
  input: Query, mask: (email: string | null) => string | null) {
  const { userId, term, right, delivery, cursor, limit } = input;
  const scope = JSON.stringify(["admin-subscriptions", { userId, term, right, delivery }]);
  const page = await db.$queryRaw<Facts[]>(registrySql(now, input, keysetBoundary(scope, cursor)));
  const facts = new Map(page.map(row => [row.id, row]));
  const rows = await db.subscription.findMany({
    where: { id: { in: page.flatMap(row => row.id ? [row.id] : []) } }, orderBy: newestFirst,
    select: { id: true, userId: true, revision: true, createdAt: true, legacyUnverified: true, nextBoundaryAt: true,
      user: { select: { role: true, email: true, mztName: { select: { name: true } } } },
      adminDeviceLimit: true, adminDeviceLimitInherited: true, adoptedProfile: true, adoptedDeviceLimit: true, panelBinding: true, _count: { select: { holds: { where: { releasedAt: null } }, periods: true } } },
  });
  const contacts = await inventoryContacts(db, rows.filter(r => r.panelBinding?.legacyCreatedAt).map(r => r.userId));
  const items = await Promise.all(rows.map(async row => {
    const { user, adminDeviceLimit, adminDeviceLimitInherited, adoptedProfile, adoptedDeviceLimit, panelBinding, ...base } = row;
    const f = facts.get(row.id)!;
    const confirmation = await subscriptionDelivery(db, panel, now, row, f.rightStatus, f.currentId,
      f.enabled === null ? null : { enabled: f.enabled, grantId: f.grantId, job: f.jobStatus ? { status: f.jobStatus } : null }, contacts);
    return { ...base, customer: user.role === "USER" ? user.mztName?.name ?? mask(user.email) : null,
      right: f.rightStatus, delivery: confirmation.status, observationFresh: confirmation.observationFresh,
      panelBinding: panelBinding && { confirmedAt: panelBinding.confirmedAt, confirmedRevision: panelBinding.confirmedRevision,
        blockedReason: panelBinding.blockedReason },
      termType: termType(f.endsAt), endsAt: f.endsAt, deviceLimit: f.currentId ? effectiveLimit({ adminDeviceLimit, adminDeviceLimitInherited, adoptedProfile, adoptedDeviceLimit }, f.deviceLimit) : null,
      currentPeriod: f.currentId ? { id: f.currentId, startAt: f.startAt, effectiveEndAt: f.effectiveEndAt } : null,
      nextPeriod: f.futureId ? { id: f.futureId, startAt: f.futureStart, effectiveEndAt: f.futureEnd } : null };
  }));
  return { ...keysetPage(scope, items, limit, item => item), unlimitedCount: page[0]!.unlimited, counts: page[0]!.counts, serverTime: now };
}

import { coverage, unlimitedSince } from "../subscriptions/term";
import { type CustomerSegmentKind, Prisma } from "@prisma/client";

const day = 86_400_000;

export const all = { id: "all", kind: "ALL", revision: 0, archived: false } as const;

export async function members(db: Prisma.TransactionClient, kind: CustomerSegmentKind, now: Date,
  scope: { userId?: string; limit: number; marketing?: boolean }): Promise<Prisma.UserWhereInput> {
  const base = { role: "USER", status: "ACTIVE", activationRequired: false, mztNameRequired: false } as const;
  if (kind === "RECENT") return { ...base, createdAt: { gte: new Date(+now - 30 * day) } };
  if (kind === "DORMANT") return { ...base, createdAt: { lt: new Date(+now - 30 * day) },
    sessionFamilies: { none: { createdAt: { gte: new Date(+now - 30 * day) } } } };
  if (kind === "EXPIRING") {
    // Apply the horizon to the current continuous right, not to its first grant.
    const rows = await db.$queryRaw<{ id: string }[]>`
      SELECT u.id FROM (${coverage(now, scope.userId)}) c JOIN "User" u ON u.id = c."userId"
      JOIN "Subscription" s ON s.id = c.id
      WHERE c."endsAt" < ${unlimitedSince()} AND c."endsAt" <= ${new Date(+now + 7 * day)}
        AND NOT s."legacyUnverified" AND NOT EXISTS (
          SELECT FROM "ServiceHold" h WHERE h."subscriptionId" = s.id AND h."releasedAt" IS NULL)
        AND u.role = 'USER' AND u.status = 'ACTIVE' AND NOT u."activationRequired" AND NOT u."mztNameRequired"
        ${scope.marketing ? Prisma.sql`AND u."marketingNoticesOptIn"` : Prisma.empty}
      ORDER BY u.id LIMIT ${scope.limit}`;
    return { ...base, id: { in: rows.map(row => row.id) } };
  }
  return base;
}

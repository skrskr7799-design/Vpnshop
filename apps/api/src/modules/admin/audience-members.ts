import type { CustomerSegmentKind, Prisma } from "@prisma/client";

const day = 86_400_000;

export const all = { id: "all", kind: "ALL", revision: 0, archived: false } as const;

export function members(kind: CustomerSegmentKind, now: Date): Prisma.UserWhereInput {
  const base = { role: "USER", status: "ACTIVE", activationRequired: false, mztNameRequired: false } as const;
  if (kind === "RECENT") return { ...base, createdAt: { gte: new Date(+now - 30 * day) } };
  if (kind === "DORMANT") return { ...base, createdAt: { lt: new Date(+now - 30 * day) },
    sessionFamilies: { none: { createdAt: { gte: new Date(+now - 30 * day) } } } };
  if (kind === "EXPIRING") return { ...base, subscription: {
    legacyUnverified: false, holds: { none: { releasedAt: null } },
    periods: {
      some: { startAt: { lte: now }, endAt: { gt: now, lte: new Date(+now + 7 * day) }, adjustment: { is: null } },
      none: { endAt: { gt: new Date(+now + 7 * day) }, adjustment: { is: null } },
    },
  } };
  return base;
}

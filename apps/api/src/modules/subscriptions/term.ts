import { type DevicePolicy, effectiveLimit } from "../subscriptions/device-policy";
import { periodTail } from "./store";
import { lockPaymentKey } from "../payments/store";
import { Prisma } from "@prisma/client";
import { AppError } from "../../lib/errors";
import { dbNow } from "../commerce/offers";

const threshold = new Date("2099-01-01T00:00:00.000Z");

export function termType(end: Date | null | undefined) {
  if (!end || !Number.isFinite(+end)) return null;
  return end >= threshold ? "UNLIMITED" as const : "FINITE" as const;
}

// Never silently roll 29 February into March. The explicit date command remains available.
export function unlimitedPreset(now: Date) {
  if (!Number.isFinite(+now) || now >= threshold) return null;
  const end = new Date(now);
  end.setUTCFullYear(2099);
  return end.getUTCMonth() === now.getUTCMonth() ? end.toISOString() : null;
}

// SQL equivalent of periodEnd for PeriodGrant g and its optional Adjustment a.
export const effectiveGrantEnd = Prisma.sql`LEAST(g."endAt", g."adminEndAt", a."effectiveAt")`;

// PostgreSQL timestamps store UTC. range_agg coalesces touching [start,end) intervals;
// only the component containing the reference instant is current. Mirrors periodEnd.
export function coverage(now: Date, userId?: string) {
  // A list groups the remaining grants once. A single owner keeps the indexed
  // correlated lookup so checkout and detail never aggregate unrelated periods.
  const ranges = Prisma.sql`
    SELECT g."subscriptionId", range_agg(tsrange(g."startAt", ${effectiveGrantEnd}, '[)')) AS spans
    FROM "PeriodGrant" g LEFT JOIN "Adjustment" a ON a."grantId" = g.id
    WHERE g."endAt" > ${now} AND ${effectiveGrantEnd} > GREATEST(g."startAt", ${now})
      ${userId ? Prisma.sql`AND g."subscriptionId" = s.id` : Prisma.empty}
    GROUP BY g."subscriptionId"`;
  return Prisma.sql`
    SELECT s.id, s."userId", s."createdAt", s."legacyUnverified", s.revision,
      s."adminDeviceLimit", s."adminDeviceLimitInherited", s."adoptedProfile", s."adoptedDeviceLimit",
      upper(r.span) AS "endsAt", m.spans IS NOT NULL AS "hasRemaining"
    FROM "Subscription" s
    LEFT JOIN LATERAL (${ranges}) m ON m."subscriptionId" = s.id
    LEFT JOIN LATERAL unnest(m.spans) AS r(span) ON r.span @> ${now}::timestamp
    ${userId ? Prisma.sql`WHERE s."userId" = ${userId}` : Prisma.empty}`;
}

export async function currentEnd(db: Prisma.TransactionClient, userId: string, now: Date) {
  const [row] = await db.$queryRaw<{ endsAt: Date | null }[]>(coverage(now, userId));
  return row?.endsAt ?? null;
}

export function unlimitedSince() {
  return new Date(threshold);
}

// Public checkout has SELECT only on Subscription. Serialize with term writers even
// before a subscription exists, without granting UPDATE or creating an empty row.
export async function lockTerm(db: Prisma.TransactionClient, userId: string) {
  await lockPaymentKey(db, "subscription-term", userId, userId);
}

// A disconnected grant does not change the current term. The unchanged append-only
// calendar still cannot place a purchase in the gap before a 2099+ tail.
export function beyondRenewalWindow(end: Date | null, now: Date) {
  return !!end && end > now && termType(end) === "UNLIMITED";
}

export async function renewalBlock(db: Prisma.TransactionClient, userId: string, now: Date, offerLimit?: number) {
  const [row] = await db.$queryRaw<(DevicePolicy & { id: string; endsAt: Date | null })[]>(coverage(now, userId));
  if (!row) return null;
  if (termType(row.endsAt) === "UNLIMITED") return "UNLIMITED";
  if ((row.adoptedProfile || row.adminDeviceLimit !== null || row.adminDeviceLimitInherited) && offerLimit !== undefined && effectiveLimit(row, null) !== offerLimit) return "DEVICES";
  return beyondRenewalWindow((await periodTail(db, row.id)).endAt, now) ? "TAIL" : null;
}

export async function requireRenewable(db: Prisma.TransactionClient, userId: string, offerLimit: number) {
  const block = await renewalBlock(db, userId, await dbNow(db), offerLimit);
  if (block === "UNLIMITED") throw new AppError(409, "SUBSCRIPTION_UNLIMITED");
  if (block === "TAIL") throw new AppError(409, "RENEWAL_TERM_CONFLICT");
  if (block === "DEVICES") throw new AppError(409, "RENEWAL_DEVICE_CONFLICT");
}

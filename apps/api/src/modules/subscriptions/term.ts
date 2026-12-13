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

// PostgreSQL timestamps store UTC. range_agg coalesces touching [start,end) intervals;
// only the component containing the reference instant is current. Mirrors periodEnd.
export function coverage(now: Date, userId?: string) {
  return Prisma.sql`
    SELECT s.id, s."userId", s."createdAt", upper(r.span) AS "endsAt"
    FROM "Subscription" s
    LEFT JOIN LATERAL (
      SELECT span FROM unnest((
        SELECT range_agg(tsrange(g."startAt", LEAST(g."endAt", g."adminEndAt", a."effectiveAt"), '[)'))
        FROM "PeriodGrant" g LEFT JOIN "Adjustment" a ON a."grantId" = g.id
        WHERE g."subscriptionId" = s.id AND g."endAt" > ${now}
          AND LEAST(g."endAt", g."adminEndAt", a."effectiveAt") > GREATEST(g."startAt", ${now})
      )) AS span WHERE span @> ${now}::timestamp
    ) r ON true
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

export async function renewalBlock(db: Prisma.TransactionClient, userId: string, now: Date) {
  const [row] = await db.$queryRaw<{ id: string; endsAt: Date | null }[]>(coverage(now, userId));
  if (!row) return null;
  if (termType(row.endsAt) === "UNLIMITED") return "UNLIMITED";
  return beyondRenewalWindow((await periodTail(db, row.id)).endAt, now) ? "TAIL" : null;
}

export async function requireRenewable(db: Prisma.TransactionClient, userId: string) {
  const block = await renewalBlock(db, userId, await dbNow(db));
  if (block === "UNLIMITED") throw new AppError(409, "SUBSCRIPTION_UNLIMITED");
  if (block === "TAIL") throw new AppError(409, "RENEWAL_TERM_CONFLICT");
}

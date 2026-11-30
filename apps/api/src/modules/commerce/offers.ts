import type { OfferVersion, Plan, PlanPrice, Prisma } from "@prisma/client";
import type { Offer } from "@vpn/shared";
import { z } from "zod";
import { AppError } from "../../lib/errors";

export async function dbNow(db: Prisma.TransactionClient): Promise<Date> {
  const [row] = await db.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AT TIME ZONE 'UTC' AS now`;
  return row!.now;
}

// Staff commands take an exclusive lock in the same order as checkout's shared lock.
export async function lockPlanForEdit(db: Prisma.TransactionClient, id: string): Promise<Plan> {
  const [plan] = await db.$queryRaw<Plan[]>`SELECT * FROM "Plan" WHERE id = ${id} FOR UPDATE`;
  if (!plan) throw new AppError(404, "PLAN_NOT_FOUND");
  return plan;
}

export async function withdrawOffer(db: Prisma.TransactionClient, planPriceId: string, now: Date) {
  await db.offerVersion.updateMany({ where: { planPriceId, withdrawnAt: null }, data: { withdrawnAt: now } });
}

// Call while holding the plan lock. PlanPrice remains the editable offer and keeps its stable ID.
export async function publishOffer(db: Prisma.TransactionClient, plan: Plan, price: PlanPrice, now: Date) {
  const latest = await db.offerVersion.findFirst({ where: { planPriceId: price.id }, orderBy: { version: "desc" } });
  const terms = {
    name: plan.name, deviceLimit: plan.deviceLimit, durationMonths: price.durationMonths,
    currency: price.currency, amount: price.amount,
  };
  if (latest && latest.withdrawnAt === null && Object.entries(terms).every(([k, v]) => latest[k as keyof typeof terms] === v)) {
    return latest;
  }
  await withdrawOffer(db, price.id, now);
  return db.offerVersion.create({ data: {
    ...terms, planPriceId: price.id, version: (latest?.version ?? 0) + 1, publishedAt: now,
  } });
}

export const offerTerms = z.strictObject({
  name: z.string().trim().min(1).max(80), deviceLimit: z.number().int().min(1).max(100),
  durationMonths: z.union([z.literal(1), z.literal(3), z.literal(6)]),
  currency: z.enum(["RUB", "USD", "XTR"]), amountMinor: z.number().int().min(1).max(100_000_000),
});

// Immediate and scheduled publications share the same offer lock and versioning rules.
export async function publishPlanTerms(db: Prisma.TransactionClient, plan: Plan, terms: z.infer<typeof offerTerms>, now: Date) {
  if (!plan.isActive) throw new AppError(409, "PLAN_INACTIVE");
  const key = { planId: plan.id, currency: terms.currency, durationMonths: terms.durationMonths };
  const price = await db.planPrice.upsert({ where: { planId_durationMonths_currency: key },
    create: { ...key, amount: terms.amountMinor }, update: { amount: terms.amountMinor, isActive: true } });
  const offer = await publishOffer(db, { ...plan, name: terms.name, deviceLimit: terms.deviceLimit }, price, now);
  const after = await db.plan.update({ where: { id: plan.id }, data: { revision: { increment: 1 } } });
  return { id: offer.id, priceId: price.id, offerVersion: offer.version, version: after.revision, amountMinor: offer.amount,
    currency: offer.currency, durationMonths: offer.durationMonths, deviceLimit: offer.deviceLimit };
}

export async function requireCurrentOffer(db: Prisma.TransactionClient, id: string) {
  const version = await db.offerVersion.findUnique({
    where: { id }, include: { offer: { include: { plan: true } } },
  });
  if (!version || !version.offer.isActive || !version.offer.plan.isActive) throw new AppError(409, "OFFER_UNAVAILABLE");
  if (version.withdrawnAt) throw new AppError(409, "OFFER_CHANGED");
  return version;
}

export function toOffer(version: OfferVersion, planId: string): Offer {
  return {
    id: version.id, offerId: version.planPriceId, planId, version: version.version, name: version.name,
    durationMonths: version.durationMonths, price: { currency: version.currency, amountMinor: version.amount },
    deviceLimit: version.deviceLimit, trafficLimitBytes: null, trafficStrategy: null, availableUntil: null,
  };
}

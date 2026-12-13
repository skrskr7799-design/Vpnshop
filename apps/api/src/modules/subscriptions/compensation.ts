import { lockTerm } from "./term";
import type { Prisma } from "@prisma/client";
import { AppError } from "../../lib/errors";
import { dbNow } from "../commerce/offers";
import { lockSubscription, projectAssignment, periodTail } from "./store";

export function requireCompensationPolicy() {
  if (process.env.ADMIN_COMPENSATION_POLICY !== "incident-append-v1") throw new AppError(409, "COMPENSATION_POLICY_PENDING");
}

export async function appendCompensation(db: Prisma.TransactionClient, userId: string, expectedVersion: string, reason: string,
  input: { incidentId: string; affectedPeriodId: string; durationSeconds: number }) {
  requireCompensationPolicy();
  await lockTerm(db, userId);
  const subscription = await lockSubscription(db, userId);
  if (!subscription || subscription.legacyUnverified) throw new AppError(409, "INELIGIBLE_PERIOD");
  const basis = await db.periodGrant.findFirst({ where: {
    id: input.affectedPeriodId, subscriptionId: subscription.id, orderId: { not: null }, adjustment: { is: null },
  } });
  if (!basis) throw new AppError(409, "INELIGIBLE_PERIOD");
  if (await db.periodGrant.findUnique({ where: { subscriptionId_incidentId: { subscriptionId: subscription.id, incidentId: input.incidentId } } })) {
    throw new AppError(409, "INCIDENT_ALREADY_COMPENSATED");
  }
  if (expectedVersion !== String(subscription.revision)) throw new AppError(409, "VERSION_CONFLICT");
  const tail = await periodTail(db, subscription.id);
  const now = await dbNow(db);
  const startAt = new Date(Math.max(+now, +(tail?.endAt ?? now)));
  const credit = await db.periodGrant.create({ data: { subscriptionId: subscription.id, serial: (tail?.serial ?? 0) + 1,
    incidentId: input.incidentId, basisGrantId: basis.id, compensationReason: reason, calendarVersion: 1,
    startAt, endAt: new Date(+startAt + input.durationSeconds * 1000), deviceLimit: basis.deviceLimit, createdAt: now } });
  const desired = await projectAssignment(db, subscription, now, "SERVICE_COMPENSATION", true);
  return { id: credit.id, startAt: startAt.toISOString(), endAt: credit.endAt.toISOString(), revision: desired.revision };
}

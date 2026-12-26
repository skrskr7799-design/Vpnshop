import { admittedFixture } from "../payments/registry";
import { effective } from "../payments/proof";
import { effectiveLimit } from "./device-policy";
import { lockTerm, beyondRenewalWindow } from "./term";
import type { MerchantAccount, Payment, PaymentTransaction } from "@prisma/client";
import { dbNow } from "../commerce/offers";
import { lockOrder, lockEntitlementAccount, noteCase } from "../payments/store";
import { computeTargetExpireAt } from "../remnawave/remnawave.dates";
import { auditDecision, createSubscription, projectAssignment, periodTail, subscriptionTransaction, type Db } from "./store";

export const CALENDAR_VERSION = 1;

// Admission is limited to the isolated fixture until a real merchant is verified.
export function canUseAccount(account: MerchantAccount) {
  return admittedFixture(account);
}

export async function hasPendingEvidence(db: Db, fact: PaymentTransaction, orderId?: string) {
  if (orderId) {
    // The admin role can check the capture, without access to the Inbox payload.
    const [guard] = await db.$queryRaw<{ pending:boolean }[]>`SELECT pending
      FROM public.mzt_capture_pending WHERE id=${fact.id} AND "orderId"=${orderId}`;
    return guard?.pending ?? true;
  }
  const [row] = await db.$queryRaw<{ pending: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM "WebhookEvent" WHERE "accountId" = ${fact.accountId} AND "processedAt" IS NULL
        AND (payload->>'externalPaymentId' = ${fact.externalPaymentId}
          OR payload->>'merchantReference' = ${fact.merchantReference}::text
          OR payload->'movements' @> jsonb_build_array(jsonb_build_object('originalMovementKey',${fact.movementKey}::text))
          OR payload#>>'{movement,originalMovementKey}' = ${fact.movementKey}
          OR payload->>'externalPaymentId' IS NULL)
    ) AS pending`;
  return row?.pending ?? true;
}

async function hasBlockingCases(db: Db, fact: PaymentTransaction, payment: Payment) {
  const [row] = await db.$queryRaw<{ blocked: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM "PaymentCase"
      WHERE "accountId" = ${fact.accountId} AND status <> 'RESOLVED'
        AND kind <> 'CAPTURE_DISCOVERED_BY_LOOKUP'
        AND ("objectKey" IN (${`order:${payment.orderId}`}, ${`attempt:${payment.id}`},
          ${`invoice:${fact.externalPaymentId}`}, ${`movement:${fact.movementKey}`})
          OR details#>>'{observation,externalPaymentId}' = ${fact.externalPaymentId}
          OR details#>>'{observation,merchantReference}' = ${fact.merchantReference}::text
          OR details#>>'{observation,movement,originalMovementKey}' = ${fact.movementKey})
    ) AS blocked`;
  return row?.blocked ?? true;
}

export async function allocateCapture(captureId: string) {
  return subscriptionTransaction(db => allocateInTransaction(db, captureId));
}

// Only called after validated provider ingress. Allocation and acknowledgement
// share one commit. A later policy revocation blocks POST, never the paid right.
export async function allocateObserved(db: Db, account: MerchantAccount, externalId: string, reference: string | null) {
  if (!canUseAccount(account) || !reference) return;
  await lockEntitlementAccount(db, account.id);
  const payment = await db.payment.findUnique({
    where: {accountId_merchantReference:{accountId:account.id,merchantReference:reference}},
    select:{id:true, allocationCheckAt:true, status:true, externalId:true, order:{select:{userId:true}}},
  });
  if (!payment || payment.status !== "SUCCEEDED" || payment.externalId !== externalId) return;
  const facts = await db.$queryRaw<{id:string}[]>`
    SELECT f.id FROM mzt_effective_movement f WHERE f."accountId"=${account.id}
    AND f.kind='CAPTURE' AND f."externalPaymentId"=${externalId} AND f."merchantReference"=${reference}
    AND f."paymentId"=${payment.id} AND NOT f.conflict
    AND NOT EXISTS (SELECT FROM "OrderAllocation" a WHERE a."captureId"=f.id) LIMIT 2`;
  if (facts.length !== 1) {
    if (payment.allocationCheckAt) await db.payment.update({where:{id:payment.id},data:{allocationCheckAt:null}});
    return;
  }
  const policy = await db.adminOperationalSettings.findUnique({ where: { id: "default" }, select: { commercialCreation: true } });
  if (!payment.allocationCheckAt && !policy?.commercialCreation && !await db.panelBinding.findFirst({ where: {
    subscription: { userId: payment.order.userId }, remoteUserId: { not: null }, confirmedRevision: { not: null },
  }, select: { subscriptionId: true } })) return;
  const result = await allocateInTransaction(db, facts[0]!.id);
  // The movement stays immutable. Retry only temporary local gates, independently
  // of provider polling and even after the creation policy is revoked.
  const delay = result.status === "REVIEW" && result.reason === "INBOX_PENDING" ? 60_000 :
    result.status === "REVIEW" && result.reason === "FINANCIAL_REVIEW" ? 900_000 : null;
  if (delay !== null || payment.allocationCheckAt) await db.payment.update({ where: { id: payment.id },
    data: { allocationCheckAt: delay === null ? null : new Date(+(await dbNow(db)) + delay) } });
}

async function allocateInTransaction(db: Db, captureId: string) {
  const raw = await db.paymentTransaction.findUnique({
    where: { id: captureId }, include: { account: true },
  });
  if (!raw || raw.kind !== "CAPTURE" || !canUseAccount(raw.account)) {
    return { status: "REVIEW" as const, reason: "UNVERIFIED_CAPTURE" };
  }
  await lockEntitlementAccount(db, raw.accountId);
  const fact = { ...await effective(db,captureId), account:raw.account };
  if (!fact.paymentId || fact.conflict) return { status:"REVIEW" as const, reason:"UNVERIFIED_CAPTURE" };
  const initialPayment = await db.payment.findUniqueOrThrow({ where: { id: fact.paymentId } });
  const order = (await lockOrder(db, initialPayment.orderId))!;
  const existing = await db.orderAllocation.findUnique({ where: { orderId: order.id }, include: { grant: true } });
  if (existing?.captureId === captureId && existing.grant) return { status: "ALLOCATED" as const, grant: existing.grant };
  const now = await dbNow(db);
  const review = async (reason: string) => {
    await noteCase(db, fact.account, reason, `movement:${fact.movementKey}`, reason, { orderId: order.id }, now);
    return { status: "REVIEW" as const, reason };
  };
  if (existing) return review("CAPTURE_NOT_ALLOCATED");
  const payment = await db.payment.findUniqueOrThrow({ where: { id: fact.paymentId } });
  if (order.status !== "PENDING" || !order.offerVersionId) return review("ORDER_STATE_REVIEW");
  if (!fact.providerTime) return {status:"REVIEW" as const, reason:"CAPTURE_OUTSIDE_ORDER_WINDOW"};
  if (fact.providerTime < order.createdAt || fact.providerTime >= order.expiresAt ||
      fact.providerTime > now) return review("CAPTURE_OUTSIDE_ORDER_WINDOW");
  if (payment.accountId !== fact.accountId || payment.provider !== fact.account.provider ||
      payment.externalId !== fact.externalPaymentId || payment.merchantReference !== fact.merchantReference ||
      payment.status !== "SUCCEEDED" || !fact.merchantReference || order.currency !== "RUB" ||
      fact.currency !== order.currency || payment.currency !== order.currency ||
      fact.amountMinor !== BigInt(order.amount) || payment.amount !== order.amount) {
    return review("CAPTURE_PROOF_MISMATCH");
  }
  // Before acknowledging ingress or recording a pull, Payments takes the same account lock.
  if (await hasPendingEvidence(db, fact, order.id)) return { status: "REVIEW" as const, reason: "INBOX_PENDING" };
  const reversal = await db.paymentTransaction.findFirst({
    where: { accountId: fact.accountId, kind: { in: ["REFUND", "CHARGEBACK_DEBIT", "CHARGEBACK_REVERSAL"] },
      OR: [{ originalMovementKey: fact.movementKey }, { externalPaymentId: fact.externalPaymentId },
        { merchantReference: fact.merchantReference }] },
    select: { id: true },
  });
  if (reversal) return review("CAPTURE_REVERSED");
  if (await hasBlockingCases(db, fact, payment)) return { status: "REVIEW" as const, reason: "FINANCIAL_REVIEW" };
  await lockTerm(db, order.userId);
  const subscription = await createSubscription(db, order.userId);
  if (subscription.legacyUnverified) return review("LEGACY_ACCESS_UNVERIFIED");
  const tail = await periodTail(db, subscription.id);
  // Clock is read after acquiring the subscription lock, including after lock contention.
  const grantedAt = await dbNow(db);
  // Even after a gap, ordinary allocation appends at the raw calendar tail.
  if (beyondRenewalWindow(tail.endAt, grantedAt)) return review("CAPTURE_NOT_ALLOCATED");
  const startAt = tail.endAt && tail.endAt > grantedAt ? tail.endAt : grantedAt;
  const allocation = await db.orderAllocation.create({ data: { orderId: order.id, captureId, createdAt: grantedAt } });
  const grant = await db.periodGrant.create({ data: {
    orderId: order.id, allocationId: allocation.id, subscriptionId: subscription.id,
    serial: (tail?.serial ?? 0) + 1, startAt, endAt: computeTargetExpireAt(tail?.endAt ?? null, order.durationMonths, grantedAt),
    calendarVersion: CALENDAR_VERSION, deviceLimit: order.deviceLimit, createdAt: grantedAt,
  } });
  // Duration is owed even when the adopted policy changed after checkout.
  // Track the unsatisfied device terms separately, without rewriting either snapshot.
  const limit = effectiveLimit(subscription, grant.deviceLimit);
  if (limit !== grant.deviceLimit) await noteCase(db, fact.account, "COMMERCIAL_DEVICE_CONFLICT",
    "grant:" + grant.id, "COMMERCIAL_DEVICE_CONFLICT", { orderId: order.id, grantId: grant.id,
      purchased: grant.deviceLimit, effective: limit }, grantedAt);
  await projectAssignment(db, subscription, grantedAt, "CAPTURE_ALLOCATED", true);
  await auditDecision(db, subscription.id, "subscription.allocate", {
    captureId, proofVersion: fact.version, orderId: order.id, allocationId: allocation.id, grantId: grant.id,
  });
  return { status: "ALLOCATED" as const, grant };
}

import { effectiveLimit } from "../subscriptions/device-policy";
import { currentEnd, termType } from "../subscriptions/term";
import { periodEnd } from "../subscriptions/store";
import { legacyOwnerMatches } from "../fulfillment/legacy-binding";
import type { PanelContacts } from "../remnawave/remnawave.client";
import { Prisma, type PaymentTransaction, type JobStatus, type PanelBinding } from "@prisma/client";
import type { OwnerOrderSummary, OwnerPayment, OwnerPeriod, OwnerSubscription } from "@vpn/shared";
import { stagingPanelSettings } from "../../config/staging-panel";
import { prisma } from "../../lib/prisma";
import { keysetPage, keysetWhere, newestFirst } from "../../lib/keyset";
import { AppError } from "../../lib/errors";
import { dbNow } from "../commerce/offers";
import { snapshot } from "../commerce/orders";
import type { AssignmentPanel } from "../remnawave/remnawave.assignment";
import { subscriptionLinkAllowed } from "../fulfillment/subscription-link-policy";
import { driftIntervalMs } from "../fulfillment/revision.queue";

const periodInclude = { adjustment: true, order: { include: { offerVersion: true } } } as const;
type PeriodRow = Prisma.PeriodGrantGetPayload<{ include: typeof periodInclude }>;
const boundary = periodEnd;
const periodDto = (grant: PeriodRow): OwnerPeriod => ({
  id: grant.id, orderId: grant.orderId, kind: grant.order ? "PURCHASE" : grant.panelObservationId ? "PANEL" : grant.adminCommandId ? "ADMIN" : "COMPENSATION", deviceLimit: grant.deviceLimit, serial: grant.serial, startAt: grant.startAt.toISOString(), endAt: grant.endAt.toISOString(),
  termType: termType(boundary(grant)), effectiveEndAt: boundary(grant).toISOString(), snapshot: grant.order && snapshot(grant.order),
  adjustments: grant.adjustment ? [{ id: grant.adjustment.id, effectiveAt: grant.adjustment.effectiveAt.toISOString(), kind: grant.adjustment.reason }] : [],
});

type Right = NonNullable<OwnerSubscription["subscription"]>["rightStatus"];

// The binding confirmation is written after read-back. Never probe the panel from a projection.
export async function subscriptionDelivery(db: Prisma.TransactionClient, panel: AssignmentPanel | undefined, now: Date,
  sub: { userId: string; revision: number; panelBinding: PanelBinding | null }, right: Right, currentId: string | null,
  assignment: { enabled: boolean; grantId: string | null; job: { status: JobStatus } | null } | null,
  contacts?: ReadonlyMap<string, PanelContacts>) {
  const binding = sub.panelBinding;
  const observedAt = binding?.confirmedAt ?? null;
  const job = assignment?.job?.status;
  const observationFresh = !!panel && !!binding?.remoteUserId && binding.panelInstance === panel.instance &&
    binding.origin === panel.origin && !!observedAt && observedAt <= now &&
    +now - +observedAt <= 2 * (panel.syncIntervalMs ?? driftIntervalMs) &&
    binding.confirmedRevision === sub.revision && job === "CONFIRMED" &&
    (!binding.legacyCreatedAt || await legacyOwnerMatches(db, sub.userId, binding, undefined, contacts));
  const status = right === "LEGACY_REVIEW" || job === "NEEDS_REVIEW" ? "REVIEW"
    : right === "HELD" ? "HELD" : right === "EXPIRED" ? "EXPIRED" : right === "SCHEDULED" ? "SCHEDULED"
    : right === "EMPTY" ? "NOT_REQUESTED"
    : right === "ACTIVE" && observationFresh && assignment?.enabled && currentId && assignment.grantId === currentId ? "READY" : "WAITING";
  return { status, observedAt: observedAt?.toISOString() ?? null, observationFresh } as const;
}

export async function subscriptionOverview(userId: string, panel?: AssignmentPanel): Promise<OwnerSubscription> {
  return prisma.$transaction(async db => {
    const now = await dbNow(db);
    const serverTime = now.toISOString();
    const sub = await db.subscription.findUnique({ where: { userId }, include: {
      holds: { where: { releasedAt: null }, select: { id: true }, take: 1 }, panelBinding: true,
    } });
    if (!sub) {
      const [progress] = panel ? await db.$queryRaw<{ state: OwnerSubscription["discoveryState"] | null }[]>`
        SELECT public.mzt_contact_progress(${userId},${panel.instance},${panel.origin}) AS state` : [];
      return { serverTime, subscription: null, ...(progress?.state && { discoveryState: progress.state }) };
    }
    const inScope = await db.periodGrant.findMany({
      where: { subscriptionId: sub.id, endAt: { gt: now } }, orderBy: { startAt: "asc" }, include: periodInclude,
    });
    const remaining = inScope.filter(grant => boundary(grant) > now && boundary(grant) > grant.startAt);
    const active = remaining[0] && remaining[0].startAt <= now ? remaining[0] : null;
    const end = await currentEnd(db, userId, now);
    const tail = !remaining.length && await db.periodGrant.findFirst({ where: { subscriptionId: sub.id }, orderBy: { serial: "desc" }, select: { id: true } });
    const last = remaining.findLast(grant => grant.orderId !== null);
    const assignment = await db.desiredAssignment.findUnique({ where: { subscriptionId_revision: {
      subscriptionId: sub.id, revision: sub.revision,
    } }, select: { enabled: true, grantId: true, job: { select: { status: true, lastError: true } } } });
    const rightStatus = sub.legacyUnverified ? "LEGACY_REVIEW" : sub.holds.length || sub.panelBinding?.blockedReason ? "HELD"
      : active ? "ACTIVE" : remaining.length ? "SCHEDULED" : tail ? "EXPIRED" : "EMPTY";
    const delivery = await subscriptionDelivery(db, panel, now, sub, rightStatus, active?.id ?? null, assignment);
    const importing = sub.adoptedProfile && delivery.status === "WAITING" &&
      ["PENDING","RUNNING","RETRY_WAIT","VERIFY_PENDING"].includes(assignment?.job?.status ?? "");
    return { serverTime, ...(importing && { discoveryState: "ADOPTING" as const }), subscription: { id: sub.id, rightStatus, linkAllowed: await subscriptionLinkAllowed(db, userId), currentPeriod: active && { ...periodDto(active), deviceLimit: effectiveLimit(sub, active.deviceLimit) },
      termType: termType(end), coverageEndsAt: end?.toISOString() ?? null, paidThroughAt: last ? boundary(last).toISOString() : null,
      nextBoundaryAt: sub.nextBoundaryAt?.toISOString() ?? null, delivery: {
        ...delivery,
        reasonCode: sub.panelBinding?.blockedReason ?? assignment?.job?.lastError ?? null,
      },
    } };
  }, { isolationLevel: "RepeatableRead" });
}

export async function listPeriods(userId: string, limit: number, cursor?: string) {
  const scope = `periods:${userId}`;
  const rows = await prisma.periodGrant.findMany({ where: {
    subscription: { userId }, ...keysetWhere(scope, cursor),
  }, include: periodInclude, orderBy: newestFirst, take: limit + 1 });
  return keysetPage(scope, rows, limit, periodDto);
}

const orderInclude = {
  offerVersion: true, allocation: true,
  payments: { select: { id:true, accountId:true, status:true } },
  period: { include: { adjustment: true, subscription: { include: {
    panelBinding: true, holds: { where: { releasedAt: null }, select: { id: true }, take: 1 },
  } }, assignments: { include: { job: true }, orderBy: { revision: "desc" }, take: 1 } } },
} satisfies Prisma.OrderInclude;
type OrderRow = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;

type OwnerFact = Pick<PaymentTransaction,"id"|"kind"|"amountMinor"|"currency"|"providerTime"> &
  { paymentId:string; conflict:boolean };

async function ownerMovements(ids:string[]) {
  const byPayment = new Map<string,OwnerFact[]>();
  if (!ids.length) return byPayment;
  const facts = await prisma.$queryRaw<OwnerFact[]>`SELECT * FROM public.mzt_commerce_movement
    WHERE "paymentId" IN (${Prisma.join(ids)}) ORDER BY id`;
  for (const fact of facts) {
    const rows = byPayment.get(fact.paymentId) ?? [];
    rows.push(fact);
    byPayment.set(fact.paymentId,rows);
  }
  return byPayment;
}

function projectOrder(order: OrderRow, now: Date, intervalMs: number, facts: Map<string,OwnerFact[]>) {
  const ledger = order.payments.flatMap(payment => facts.get(payment.id) ?? []);
  const captures = ledger.filter(fact => fact.kind === "CAPTURE");
  const refunds = ledger.filter(fact => fact.kind === "REFUND");
  const grant = order.period;
  const sub = grant?.subscription;
  const assignment = grant?.assignments[0];
  const moneyStatus = ledger.some(row=>row.conflict) ? "REVIEW"
    : captures.some(fact => !fact.providerTime || fact.providerTime >= order.expiresAt) ? "LATE_CAPTURE"
    : captures.some(fact => fact.currency !== order.currency || fact.amountMinor !== BigInt(order.amount)) ||
      captures.length > 1 || ledger.some(fact => fact.kind === "CHARGEBACK_DEBIT") ? "REVIEW"
    : refunds.reduce((total, refund) => total + (refund.currency === order.currency ? refund.amountMinor : 0n), 0n) >= BigInt(order.amount) ? "REFUNDED"
    : refunds.length ? "PARTIAL_REFUND" : captures.length ? "CAPTURE_RECORDED"
    : order.payments.some(payment => ["UNKNOWN", "SUBMITTING"].includes(payment.status)) ? "UNKNOWN"
    : order.status === "PAID" || order.status === "FULFILLED" || order.status === "REFUNDED" ? "LEGACY" : "WAITING";
  const confirmed = sub?.panelBinding?.confirmedAt;
  const deliveryStatus = !grant ? order.allocation ? "WAITING" : "NOT_REQUESTED"
    : boundary(grant) <= now ? "EXPIRED" : sub?.holds.length || sub?.panelBinding?.blockedReason ? "HELD"
    : grant.startAt > now ? "SCHEDULED"
    : assignment?.job?.status === "NEEDS_REVIEW" ? "REVIEW"
    : assignment?.job?.status === "CONFIRMED" && sub?.revision === assignment.revision &&
      assignment.revision === sub?.panelBinding?.confirmedRevision && confirmed && +now - +confirmed <= 2 * intervalMs
      ? "READY" : "WAITING";
  const orderState = order.allocation ? "ALLOCATED" : order.status === "CANCELED" ? "CANCELED"
    : order.status === "EXPIRED" || (order.status === "PENDING" && order.expiresAt <= now) ? "EXPIRED"
    : order.status === "PENDING" ? "OPEN" : "LEGACY";
  const summary = {
    id: order.id, createdAt: order.createdAt.toISOString(), expiresAt: order.expiresAt.toISOString(),
    snapshot: snapshot(order), orderStatus: order.status, orderState, moneyStatus, deliveryStatus, periodId: grant?.id ?? null,
  } satisfies OwnerOrderSummary;
  return { summary, refunds: refunds.filter(row=>!row.conflict).map(row => ({
    id: row.id, amountMinor: row.amountMinor.toString(), currency: row.currency, confirmedAt: row.providerTime?.toISOString() ?? null,
  })) };
}

const orderSyncInterval = () => (stagingPanelSettings()?.REMNAWAVE_SYNC_INTERVAL_SECONDS ?? driftIntervalMs / 1000) * 1000;

export async function listOrders(userId: string, limit: number, cursor?: string) {
  const scope = `orders:${userId}`;
  const now = await dbNow(prisma);
  const rows = await prisma.order.findMany({ where: { userId, ...keysetWhere(scope, cursor) },
    include: orderInclude, orderBy: newestFirst, take: limit + 1 });
  const intervalMs = orderSyncInterval();
  const facts = await ownerMovements(rows.flatMap(order=>order.payments.map(p=>p.id)));
  return keysetPage(scope, rows, limit, order => projectOrder(order, now, intervalMs, facts).summary);
}

export async function orderProjection(userId: string, id: string, now: Date) {
  const order = await prisma.order.findFirst({ where: { id, userId }, include: orderInclude });
  if (!order) throw new AppError(404, "NOT_FOUND");
  const entry = projectOrder(order, now, orderSyncInterval(), await ownerMovements(order.payments.map(p=>p.id)));
  return { ...entry.summary, refunds: entry.refunds };
}

export async function listPayments(userId: string, orderId: string, limit: number, cursor?: string) {
  if (!await prisma.order.findFirst({ where: { id: orderId, userId }, select: { id: true } })) {
    throw new AppError(404, "NOT_FOUND");
  }
  const scope = `payments:${userId}:${orderId}`;
  const rows = await prisma.payment.findMany({ where: { orderId, ...keysetWhere(scope, cursor) },
    orderBy: newestFirst, take: limit + 1 });
  const facts = await ownerMovements(rows.map(row=>row.id));
  return keysetPage(scope, rows, limit, (row): OwnerPayment => ({
    id: row.id, channel: row.channel === "CARD" || row.channel === "SBP" ? row.channel : null,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
    expiresAt: row.expiresAt?.toISOString() ?? null, reasonCode: row.reasonCode,
    status: !row.accountId || row.status === "PAID" || row.status === "PENDING" || row.status === "REFUNDED" ? "LEGACY" : row.status,
    confirmedCaptures: (facts.get(row.id) ?? []).filter(f=>f.kind==="CAPTURE" && !f.conflict).map(fact => ({ id: fact.id, amountMinor: fact.amountMinor.toString(),
      currency: fact.currency, confirmedAt: fact.providerTime?.toISOString() ?? null })),
  }));
}

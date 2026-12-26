import type { MerchantAccount } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { dbNow } from "../commerce/offers";
import { processInbox } from "./inbox";
import { allocateObserved, canUseAccount } from "../subscriptions/allocation";
import { recordLookup } from "./ledger";
import { ProviderRegistry, type CheckoutSource } from "./registry";
import { movementsOf, type Observation } from "./provider";
import { lockEntitlementAccount, nextCheck, noteCase } from "./store";

const MAX_LOOKUP_AGE_MS = 48 * 60 * 60 * 1000;

export async function reconcileAttempts(account: MerchantAccount, adapter: CheckoutSource, limit = 20) {
  const now = await dbNow(prisma);
  const due = await prisma.payment.findMany({
    where: { accountId: account.id, nextCheckAt: { lte: now } },
    orderBy: [{ nextCheckAt: "asc" }, { id: "asc" }], take: limit,
  });
  for (const payment of due) {
    const exhausted = now.getTime() - payment.createdAt.getTime() >= MAX_LOOKUP_AGE_MS;
    const reserved = await prisma.payment.updateMany({
      where: { id: payment.id, nextCheckAt: payment.nextCheckAt, status: payment.status },
      data: {
        nextCheckAt: exhausted ? null : nextCheck(now),
        ...(payment.status === "SUBMITTING" && { status: "UNKNOWN", reasonCode: "CREATE_OUTCOME_UNKNOWN" }),
      },
    });
    if (!reserved.count) continue;

    let observation: Observation | null | undefined;
    let reason: string | undefined;
    if (exhausted) reason = "LOOKUP_DEADLINE";
    else {
      try {
        if (adapter instanceof ProviderRegistry) {
          observation = await adapter.lookup(payment);
        } else {
          if (payment.configVersion || account.provider !== adapter.account.provider ||
              account.merchant !== adapter.account.merchant || account.environment !== adapter.account.environment)
            throw new Error("Unbound lookup");
          observation = payment.externalId
            ? await adapter.getPaymentStatus(payment.externalId)
            : await adapter.findByMerchantReference?.(payment.merchantReference!);
        }
        if (!observation) reason = payment.externalId ? "UNKNOWN_EXTERNAL_PAYMENT" : "CREATE_OUTCOME_UNKNOWN";
        if (observation && (observation.merchantReference !== payment.merchantReference ||
            (payment.externalId && payment.externalId !== observation.externalPaymentId))) {
          reason = "LOOKUP_IDENTITY_MISMATCH";
          observation = null;
        }
      } catch {
        reason = "LOOKUP_UNAVAILABLE";
      }
    }
    if (observation) {
      await recordLookup(account, observation);
      const movement = movementsOf(observation).find(m => m.kind === "CAPTURE");
      if (movement && movement.kind === "CAPTURE") {
        const fact = await prisma.paymentTransaction.findUnique({
          where: { accountId_movementKey: { accountId: account.id, movementKey: movement.key } },
        });
        if (fact?.evidence === "LOOKUP") reason = "CAPTURE_DISCOVERED_BY_LOOKUP";
      }
    }
    if (reason) {
      const issue = reason;
      await prisma.$transaction(async db => {
        await lockEntitlementAccount(db, account.id);
        await noteCase(db, account, issue, `attempt:${payment.id}`, issue, {}, now);
      });
    }
  }
  return due.length;
}

// Local retry only; no provider request and no second financial movement.
export async function reconcileAllocations(account: MerchantAccount, limit = 20) {
  if (!canUseAccount(account)) return 0;
  const now = await dbNow(prisma);
  const due = await prisma.payment.findMany({ where: { accountId: account.id, allocationCheckAt: { lte: now } },
    orderBy: [{ allocationCheckAt: "asc" }, { id: "asc" }], take: limit, select: { id: true } });
  for (const row of due) await prisma.$transaction(async db => {
    await lockEntitlementAccount(db, account.id);
    const payment = await db.payment.findFirst({ where: { id: row.id, accountId: account.id,
      allocationCheckAt: { lte: await dbNow(db) } } });
    if (!payment) return;
    if (payment.externalId && payment.merchantReference) await allocateObserved(db, account, payment.externalId, payment.merchantReference);
    else await db.payment.update({ where: { id: payment.id }, data: { allocationCheckAt: null } });
  }, { isolationLevel: "ReadCommitted" });
  return due.length;
}

// Bounded pass for an independently scheduled processor. Retries of create are never scheduled.
export async function runPaymentMaintenance(account: MerchantAccount, adapter: CheckoutSource) {
  const inbox = await processInbox(account);
  const lookups = await reconcileAttempts(account, adapter);
  const allocations = await reconcileAllocations(account);
  return { inbox, lookups, allocations };
}

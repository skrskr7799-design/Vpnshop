import { lockTerm, requireRenewable, renewalBlock } from "../subscriptions/term";
import { randomUUID } from "node:crypto";
import type { Payment } from "@prisma/client";
import { paymentAttemptSchema, type PaymentChannel } from "@vpn/shared";
import { AppError } from "../../lib/errors";
import { sha256 } from "../../lib/crypto";
import { prisma } from "../../lib/prisma";
import { requirePurchaseAdmission, requirePurchaseName, requireIssuanceConfiguration, issuanceConfigurationBlocked } from "../commerce/purchase-admission";
import { dbNow } from "../commerce/offers";
import { DefinitiveCreateRejection, safeInvoice } from "./provider";
import { invoke, orderMoney, ProviderError, trustedAction, type NextAction } from "./contract";
import { ProviderRegistry, type CheckoutSource } from "./registry";
import { merchantAccount, lockEntitlementAccount, lockOrder, lockPaymentKey, nextCheck, noteCase } from "./store";

export async function createAttempt(
  source: CheckoutSource | undefined,
  userId: string, orderId: string, channel: PaymentChannel, key: string, restriction?: () => string | undefined, requireName = false,
) {
  const requestKeyHash = sha256(key);
  // A disabled build has no write or order-lock privileges. Replay is read-only.
  if (!source) {
    const prior = await prisma.payment.findFirst({where:{orderId,requestKeyHash,order:{userId},accountId:{not:null}}});
    if (!prior) {
      if (!await prisma.order.findFirst({where:{id:orderId,userId},select:{id:true}})) throw new AppError(404,"NOT_FOUND");
      throw new AppError(503,"PAYMENTS_DISABLED");
    }
    if (prior.channel !== channel || (prior.salesChannel && prior.salesChannel !== "WEB")) throw new AppError(409,"IDEMPOTENCY_CONFLICT");
    return prior;
  }
  const reservation = await prisma.$transaction(async db => {
    const order = await lockOrder(db, orderId);
    if (!order || order.userId !== userId) throw new AppError(404, "NOT_FOUND");

    const existing = await db.payment.findUnique({ where: { orderId_requestKeyHash: { orderId, requestKeyHash } } });
    if (existing) {
      if (existing.channel !== channel || !existing.accountId || (existing.salesChannel && existing.salesChannel!=="WEB")) throw new AppError(409, "IDEMPOTENCY_CONFLICT");
      return { attempt: existing, submit: false as const };
    }
    const denied = restriction?.();
    if (denied) throw new AppError(503, denied);
    await requirePurchaseAdmission(db);
    await lockTerm(db, userId);
    await requireIssuanceConfiguration(db, userId);
    await requireRenewable(db, userId, order.deviceLimit);
    if (requireName) await requirePurchaseName(db, userId);
    const now = await dbNow(db);
    if (order.status !== "PENDING" || order.expiresAt <= now) throw new AppError(409, "ORDER_CLOSED");
    const adapter = source instanceof ProviderRegistry ? undefined : source;
    if (order.currency !== "RUB" || !order.offerVersionId || (adapter && !adapter.channels.includes(channel))) {
      throw new AppError(409, "CHANNEL_UNAVAILABLE");
    }
    const blocking = await db.payment.findFirst({
      where: { orderId, OR: [
        { status: { notIn: ["FAILED", "EXPIRED", "CANCELED"] } }, { externalId: { not: null } },
      ] },
      select: { id: true },
    });
    if (blocking) throw new AppError(409, "ATTEMPT_IN_PROGRESS");
    const route = source instanceof ProviderRegistry ? await source.select(db,order.currency,order.amount,channel,"WEB") : undefined;
    const account = route?.account ?? await merchantAccount(adapter!, db);
    const attempt = await db.payment.create({ data: {
      orderId, accountId: account.id, provider: account.provider, status: "CREATED",
      configVersion:route?.context.revision, policyVersion:route?.context.policyRevision, salesChannel:"WEB",
      merchantReference: randomUUID(), requestKeyHash, channel, amount: order.amount, currency: order.currency,
      expiresAt: order.expiresAt, nextCheckAt: nextCheck(now),
    } });
    const submitting = await db.payment.update({ where: { id: attempt.id }, data: { status: "SUBMITTING" } });
    return { attempt: submitting, submit: true as const, account, route, adapter };
  }, { isolationLevel: "ReadCommitted" });

  const attempt = reservation.attempt;
  if (!reservation.submit) return attempt;

  const {account,route,adapter}=reservation;
  let invoice: {externalId:string;redirectUrl?:string;action?:NextAction} | undefined;
  let reasonCode: string | undefined;
  try {
    if (route) {
      const result = await invoke(route.provider,route.context,"createPayment",{
        reference:attempt.merchantReference!, amount:orderMoney(attempt.currency,attempt.amount),
        method:channel,expiresAt:attempt.expiresAt!,
      });
      const action=trustedAction(result.action,route.config.origins);
      if (!/^[A-Za-z0-9._:-]{1,128}$/.test(result.externalPaymentId) ||
          !route.provider.descriptor.actions.includes(action.type)) throw new ProviderError("MALFORMED");
      invoice={externalId:result.externalPaymentId,action};
    } else if (adapter) invoice = safeInvoice(adapter, await adapter.createPayment({
      merchantReference: attempt.merchantReference!, amountMinor: attempt.amount, currency: attempt.currency,
      channel, expiresAt: attempt.expiresAt!,
    }));
  } catch (error) {
    reasonCode = error instanceof DefinitiveCreateRejection || (error instanceof ProviderError && error.effect==="NONE" && error.code==="REJECTED") ? "PROVIDER_REJECTED" : "CREATE_OUTCOME_UNKNOWN";
  }

  return prisma.$transaction(async db => {
    await lockEntitlementAccount(db, account.id);
    if (invoice) await lockPaymentKey(db, "invoice", account.id, invoice.externalId);
    await lockOrder(db, orderId);
    const current = await db.payment.findUniqueOrThrow({ where: { id: attempt.id } });
    const now = await dbNow(db);
    if (invoice) {
      const other = await db.payment.findUnique({
        where: { accountId_externalId: { accountId: account.id, externalId: invoice.externalId } },
      });
      if ((other && other.id !== current.id) || (current.externalId && current.externalId !== invoice.externalId)) {
        invoice = undefined;
        reasonCode = "EXTERNAL_ID_CONFLICT";
      }
    }
    if (reasonCode && reasonCode !== "PROVIDER_REJECTED") {
      await noteCase(db, account, reasonCode, `attempt:${current.id}`, reasonCode, {}, now);
    }
    // Evidence already applied by reconciliation or a callback takes precedence over create.
    if (current.status !== "SUBMITTING" && current.status !== "UNKNOWN") return current;
    if (invoice) return db.payment.update({ where: { id: current.id }, data: {
      ...invoice, status: "AWAITING_CUSTOMER", reasonCode: null, nextCheckAt: nextCheck(now),
    } });
    if (current.status !== "SUBMITTING") return current;
    const rejected = reasonCode === "PROVIDER_REJECTED";
    return db.payment.update({ where: { id: current.id }, data: {
      status: rejected ? "FAILED" : "UNKNOWN", reasonCode, nextCheckAt: rejected ? null : nextCheck(now),
    } });
  });
}

export function paymentDto(payment: Payment) {
  return paymentAttemptSchema.parse({
    id: payment.id, channel: payment.channel, status: payment.status,
    createdAt: payment.createdAt.toISOString(), updatedAt: payment.updatedAt.toISOString(),
    expiresAt: payment.expiresAt?.toISOString(), reasonCode: payment.reasonCode,
  });
}

export async function attemptResult(payment: Payment, userId: string, source?:CheckoutSource) {
  const attempt = paymentDto(payment);
  const wait = {attempt,nextAction:{type:"WAIT" as const}};
  if (!source || !payment.accountId || attempt.status!=="AWAITING_CUSTOMER" || !payment.expiresAt ||
      payment.expiresAt<=await dbNow(prisma) || await issuanceConfigurationBlocked(prisma,userId) ||
      await renewalBlock(prisma,userId,await dbNow(prisma),
        (await prisma.order.findUniqueOrThrow({where:{id:payment.orderId,userId},select:{deviceLimit:true}})).deviceLimit)) return wait;
  try {
    const safe = await prisma.payment.findFirst({where:{
      id:payment.id, status:"AWAITING_CUSTOMER", order:{userId,status:"PENDING"},
      account:{is:{cases:{none:{status:{not:"RESOLVED"},objectKey:{in:[
        "dispute:"+payment.id, "attempt:"+payment.id, "invoice:"+payment.externalId, "order:"+payment.orderId,
      ]}}}}},
    },select:{id:true}});
    if (!safe) return wait;
    if (source instanceof ProviderRegistry) {
      const origins=await source.continuation(payment);
      if (!origins || !payment.action) return wait;
      const action=trustedAction(payment.action,origins);
      return {attempt,nextAction:action.type==="WAIT" || action.type==="NONE" ? action : {...action,expiresAt:attempt.expiresAt}};
    }
    if (!payment.redirectUrl || payment.configVersion) return wait;
    const current=await prisma.merchantAccount.findUnique({where:{id:payment.accountId}});
    if (!current || current.provider!==source.account.provider || current.merchant!==source.account.merchant ||
        current.environment!==source.account.environment || current.lifecycle!=="UNCONFIGURED") return wait;
    const action=trustedAction({type:"REDIRECT",url:payment.redirectUrl},[source.redirectOrigin]);
    return {attempt,nextAction:{...action,expiresAt:attempt.expiresAt}};
  } catch {
    return wait;
  }
}

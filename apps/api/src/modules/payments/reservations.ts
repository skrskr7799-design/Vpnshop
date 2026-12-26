import type { RefundDecision, RefundIntent, RefundState } from "@prisma/client";
import { AppError } from "../../lib/errors";
import { dbNow } from "../commerce/offers";
import { hasPendingEvidence } from "../subscriptions/allocation";
import { effective } from "./proof";
import { lockEntitlementAccount, lockOrder, lockPaymentKey, type Db } from "./store";

export const denied = () => new AppError(409,"NOT_REFUNDABLE");
export const terminal = new Set<RefundState>(["SUCCEEDED","CANCELLED","EXPIRED","DECLINED"]);
export const submitted = new Set<RefundState>(["SUBMITTING","PROCESSING","UNKNOWN","REVIEW"]);

// The same transaction lock protects the empty stream (version zero) and every later epoch.
export async function lockPolicy(db:Db) {
  await db.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(394662,72)`;
  return await db.refundPolicy.findFirst({orderBy:{version:"desc"}}) ??
    {version:0,enabled:false,requests:true,full:false,partial:false};
}

export async function decide(db:Db, prior:RefundDecision, state:RefundState, actor:string,
  options:{commandId?:string;policyVersion?:number;movementId?:string;providerRefundId?:string}={}) {
  // Unique (intentId, version) is the append-only CAS. Never edit an earlier approval.
  return db.refundDecision.create({data:{
    intentId:prior.intentId, accountId:prior.accountId, configVersion:prior.configVersion,
    version:prior.version+1,state,actor,policyVersion:prior.policyVersion,providerRefundId:prior.providerRefundId,
    ...options,
  }});
}

export async function lockedIntent(db:Db,id:string) {
  const [row]=await db.$queryRaw<RefundIntent[]>`SELECT * FROM "RefundIntent" WHERE id=${id} FOR UPDATE`;
  const prior=await db.refundDecision.findFirst({where:{intentId:id},orderBy:{version:"desc"}});
  if (!row || !prior) throw denied(); // Pre-PAY-03 decisions are manual review only.
  return {row,prior};
}

export async function lockSource(db:Db,captureId:string,target?:string) {
  const original=await db.paymentTransaction.findUnique({where:{id:captureId}});
  if (!original) throw denied();
  await lockEntitlementAccount(db,original.accountId);
  const fact=await effective(db,captureId);
  const payment=fact.paymentId && await db.payment.findUnique({where:{id:fact.paymentId}});
  if (!payment || fact.kind!=="CAPTURE" || (target!==undefined && payment.orderId!==target)) throw denied();
  const order=await lockOrder(db,payment.orderId);
  if (!order) throw denied();
  await lockPaymentKey(db,"refund",fact.accountId,captureId);
  return {fact,payment,order,now:await dbNow(db)};
}

type Fact = Awaited<ReturnType<typeof effective>>;
export function related(row:Fact,base:Fact,now:Date) {
  return !row.conflict && !base.conflict && row.accountId===base.accountId &&
    row.currency===base.currency && row.externalPaymentId===base.externalPaymentId &&
    !!row.paymentId && row.paymentId===base.paymentId && !!row.merchantReference &&
    row.merchantReference===base.merchantReference && !!row.providerTime && !!base.providerTime &&
    row.providerTime>=base.providerTime && row.providerTime<=now;
}

export async function reversals(db:Db,f:Fact) {
  return db.$queryRaw<Fact[]>`SELECT * FROM mzt_effective_movement WHERE "accountId"=${f.accountId}
    AND kind IN ('REFUND','CHARGEBACK_DEBIT','CHARGEBACK_REVERSAL','ADJUSTMENT')
    AND ("originalMovementKey"=${f.movementKey} OR "externalPaymentId"=${f.externalPaymentId}
      OR "paymentId"=${f.paymentId} OR "merchantReference"=${f.merchantReference})`;
}

export async function available(db:Db,{fact:f,payment:p,order,now}:Awaited<ReturnType<typeof lockSource>>,own?:string) {
  if (f.conflict || !f.providerTime || f.providerTime>now || !f.merchantReference ||
      f.accountId!==p.accountId || f.externalPaymentId!==p.externalId || f.merchantReference!==p.merchantReference ||
      p.status!=="SUCCEEDED" || f.amountMinor!==BigInt(p.amount) || p.amount!==order.amount ||
      f.currency!==p.currency || p.currency!==order.currency) throw denied();
  if (await hasPendingEvidence(db,f,order.id)) throw new AppError(409,"EVIDENCE_PENDING");
  const disputes=await db.disputeEvidence.findMany({where:{accountId:f.accountId,externalPaymentId:f.externalPaymentId},
    orderBy:{revision:"desc"},distinct:["disputeId","episode"]});
  if (disputes.some(d=>d.state!=="WON") || await db.paymentCase.findFirst({where:{
    accountId:f.accountId,status:{not:"RESOLVED"},kind:{in:["EVENT_CONFLICT","MOVEMENT_CONFLICT","DISPUTED_INVOICE",
      "DISPUTE_CONFLICT","UNRESOLVED_REVERSAL","REFUND_CONFLICT","LOOKUP_CONTRADICTION","UNKNOWN_PROVIDER_STATUS"]},
    OR:[{objectKey:{in:["order:"+order.id,"dispute:"+p.id,"invoice:"+f.externalPaymentId,"attempt:"+p.id,"movement:"+f.movementKey]}},
      {details:{path:["observation","externalPaymentId"],equals:f.externalPaymentId}},
      {details:{path:["originalMovementKey"],equals:f.movementKey}}],
  }})) throw denied();
  const rows=await reversals(db,f);
  const released=new Set<string>();
  let balance=f.amountMinor;
  for (const row of rows) {
    // Legacy unversioned fixtures may only reserve conservatively. Never dispatch them.
    const legacy=!p.configVersion && row.kind==="REFUND" && !row.conflict && row.currency===f.currency &&
      row.paymentId===p.id && !row.merchantReference;
    if (!legacy && !related(row,f,now)) throw denied();
    if (row.kind==="CHARGEBACK_REVERSAL") {
      const debit=rows.find(r=>r.movementKey===row.originalMovementKey);
      if (!debit || debit.kind!=="CHARGEBACK_DEBIT" || !related(row,debit,now) ||
          debit.amountMinor!==row.amountMinor || released.has(debit.id)) throw denied();
      released.add(debit.id);
      balance+=row.amountMinor;
    } else {
      if (row.kind==="ADJUSTMENT" || row.originalMovementKey!==f.movementKey) throw denied();
      balance-=row.amountMinor;
    }
  }
  const holds=await db.refundIntent.findMany({where:{captureId:f.id},include:{
    decisions:{orderBy:{version:"desc"},take:1},
  }});
  for (const hold of holds) {
    const state=hold.decisions[0]?.state;
    if (!state || state==="REVIEW") throw denied();
    if (hold.id!==own && !terminal.has(state)) balance-=hold.amountMinor;
  }
  return balance;
}

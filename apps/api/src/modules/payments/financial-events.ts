import type { MerchantAccount, PaymentEvidence } from "@prisma/client";
import { effective } from "./proof";
import type { Observation, PaymentMovement } from "./provider";
import { decide, lockedIntent, related, reversals, submitted } from "./reservations";
import { lockPaymentKey, noteCase, type Db } from "./store";

export async function observeDispute(db:Db,account:MerchantAccount,o:Observation,paymentId:string|undefined,
  source:PaymentEvidence,sourceKey:string,now:Date) {
  const {dispute:state,disputeId,disputeEpisode:episode,disputeRevision:revision,externalPaymentId,merchantReference}=o;
  if (!state) return;
  const review=()=>noteCase(db,account,"DISPUTE_CONFLICT","invoice:"+externalPaymentId,
    "DISPUTE_CONFLICT",{observation:o},now);
  if (!disputeId || !episode || !revision) {
    if (!paymentId) return review();
    return noteCase(db,account,"DISPUTED_INVOICE","dispute:"+paymentId,"VERIFY_BEFORE_CONTINUATION",{state},now);
  }
  const scope={accountId:account.id,disputeId,episode};
  const prior=await db.disputeEvidence.findFirst({where:scope,orderBy:{revision:"desc"}});
  const same=await db.disputeEvidence.findFirst({where:{...scope,revision}});
  if (same) {
    if (same.state!==state || same.externalPaymentId!==externalPaymentId || same.merchantReference!==merchantReference) {
      await review();
      // A conflicting replay must fence the previously accepted invoice too, even after WON.
      if (same.externalPaymentId!==externalPaymentId)
        await noteCase(db,account,"DISPUTE_CONFLICT","invoice:"+same.externalPaymentId,"DISPUTE_CONFLICT",{observation:o},now);
      // A mismatched reference may name another attempt despite an unchanged invoice ID.
      if (same.merchantReference!==merchantReference && merchantReference) {
        const other=await db.payment.findUnique({where:{accountId_merchantReference:{accountId:account.id,merchantReference}},
          select:{id:true,externalId:true}});
        if (other && other.externalId!==externalPaymentId && other.externalId!==same.externalPaymentId)
          await noteCase(db,account,"DISPUTE_CONFLICT","attempt:"+other.id,"DISPUTE_CONFLICT",{observation:o},now);
      }
    }
    return;
  }
  await db.disputeEvidence.create({data:{...scope,state,revision,externalPaymentId,merchantReference,source,sourceKey}});
  if (!paymentId || (prior && (prior.externalPaymentId!==externalPaymentId || prior.merchantReference!==merchantReference ||
      (revision>prior.revision && ["WON","LOST"].includes(prior.state) && prior.state!==state) ||
      (revision<prior.revision && ["WON","LOST"].includes(state) && prior.state!==state)))) {
    await review();
    if (prior && prior.externalPaymentId!==externalPaymentId)
      await noteCase(db,account,"DISPUTE_CONFLICT","invoice:"+prior.externalPaymentId,"DISPUTE_CONFLICT",{observation:o},now);
  }
}

type Fact=Awaited<ReturnType<typeof effective>>;

// Account and invoice locks held. A replay can supply missing correlation or time.
export async function financialMovement(db:Db,account:MerchantAccount,fact:Fact,input:PaymentMovement,now:Date) {
  if (!["REFUND","CHARGEBACK_DEBIT","CHARGEBACK_REVERSAL"].includes(fact.kind)) return;
  const movementId=fact.id;
  await db.reversalWork.createMany({data:[{movementId,version:fact.version}],skipDuplicates:true});
  await db.reversalWork.updateMany({where:{movementId,version:{lt:fact.version}},data:{version:fact.version,result:null}});
  const review=(reason:string)=>noteCase(db,account,"REFUND_CONFLICT","invoice:"+fact.externalPaymentId,
    reason,{movementId,originalMovementKey:fact.originalMovementKey},now);
  const find=async(key:string|null)=>{
    const row=key && await db.paymentTransaction.findFirst({where:{accountId:account.id,movementKey:key}});
    return row ? effective(db,row.id) : null;
  };
  const base=await find(fact.originalMovementKey);
  const capture=base?.kind==="CHARGEBACK_DEBIT"?await find(base.originalMovementKey):base;
  if (!capture || capture.kind!=="CAPTURE" || !base) return review("MISSING_CAPTURE");
  await lockPaymentKey(db,"refund",account.id,capture.id);
  if (fact.conflict || !related(fact,base,now) || !related(base,capture,now)) {
    if (fact.conflict || fact.currency!==capture.currency || fact.externalPaymentId!==capture.externalPaymentId)
      await review("CONFLICTING_REVERSAL");
    return;
  }
  const rows=await reversals(db,capture);
  const total=rows.filter(r=>r.originalMovementKey===capture.movementKey &&
    (r.kind==="REFUND" || r.kind==="CHARGEBACK_DEBIT" && !rows.some(x=>x.kind==="CHARGEBACK_REVERSAL" &&
      x.originalMovementKey===r.movementKey && x.amountMinor===r.amountMinor && related(x,r,now))))
    .reduce((sum,r)=>sum+r.amountMinor,0n);
  if (total>capture.amountMinor) await review("EXTERNAL_OVERSPEND");
  if (fact.kind!=="REFUND") return;
  // A later timestamp need not repeat the identifiers of the first proof.
  // Conflicting identifiers must not move a reservation between intents.
  const [ids]=await db.$queryRaw<{ref:string|null;providerId:string|null;ambiguous:boolean}[]>`
    SELECT min(assertion#>>'{movement,refundReference}') AS ref,
      min(assertion#>>'{movement,providerRefundId}') AS "providerId",
      count(DISTINCT assertion#>>'{movement,refundReference}')>1 OR
      count(DISTINCT assertion#>>'{movement,providerRefundId}')>1 AS ambiguous
    FROM "MovementProof" WHERE "movementId"=${movementId}`;
  if (ids?.ambiguous) return review("AMBIGUOUS_REFUND_PROOF");
  const refundReference=ids?.ref ?? input.refundReference;
  const providerRefundId=ids?.providerId ?? input.providerRefundId;
  const byId=providerRefundId && await db.refundDecision.findFirst({where:{accountId:account.id,providerRefundId}});
  const ref=refundReference ?? (byId ? byId.intentId : null);
  if (!ref) return; // An unsolicited refund is a fact, never guess a match by amount.
  const consumed=await db.refundDecision.findUnique({where:{movementId}});
  if (consumed && consumed.intentId!==ref) return review("AMBIGUOUS_REFUND_PROOF");
  const intent=await db.refundIntent.findFirst({where:{id:ref,captureId:capture.id,decisions:{some:{}}}});
  if (!intent || (byId && byId.intentId!==ref)) return review("UNKNOWN_REFUND_REFERENCE");
  const {row,prior}=await lockedIntent(db,ref);
  if (prior.providerRefundId && providerRefundId && prior.providerRefundId!==providerRefundId)
    return review("AMBIGUOUS_PROVIDER_ID");
  if (prior.state==="SUCCEEDED" && prior.movementId===movementId) return;
  if (!submitted.has(prior.state) || row.amountMinor!==fact.amountMinor || row.currency!==fact.currency)
    return review("UNEXPECTED_SETTLEMENT");
  await decide(db,prior,"SUCCEEDED","evidence",{movementId,...providerRefundId?{providerRefundId}:{}});
}

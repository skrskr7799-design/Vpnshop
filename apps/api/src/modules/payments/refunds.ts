import type { RefundDecision } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { invoke, money, type RefundResult } from "./contract";
import { recordLookup } from "./ledger";
import { observationSchema } from "./provider";
import { fence, type ProviderRegistry } from "./registry";
import { available, decide, denied, lockedIntent, lockPolicy, lockSource, submitted } from "./reservations";
import type { Db } from "./store";

async function sourceFor(db:Db,id:string) {
  const pointer=await db.refundIntent.findUnique({where:{id},select:{captureId:true}});
  if (!pointer) throw denied();
  const source=await lockSource(db,pointer.captureId);
  const {row,prior}=await lockedIntent(db,id);
  return {source,row,prior};
}

// Called by the future scheduler. Expiry is never a release signal after admission.
export function expireRefund(id:string) {
  return prisma.$transaction(async db=>{
    const {source,row,prior}=await sourceFor(db,id);
    if (row.expiresAt>source.now || !["REQUESTED","APPROVED","PAUSED"].includes(prior.state)) return prior;
    return decide(db,prior,"EXPIRED","clock");
  });
}

type Admission = (db:Db,accountId:string)=>Promise<boolean>;
async function prepare(registry:ProviderRegistry,id:string,lookup:boolean,guard?:Admission) {
  return prisma.$transaction(async db=>{
    const policy=await lockPolicy(db);
    await fence(db,false);
    const {source,row,prior}=await sourceFor(db,id);
    const {fact,payment,now}=source;
    if (!prior.configVersion || prior.configVersion!==payment.configVersion || prior.accountId!==fact.accountId) throw denied();
    if (guard && !await guard(db,prior.accountId)) return null;
    const full=row.amountMinor===fact.amountMinor;
    const op:"refundFull"|"refundPartial"=full?"refundFull":"refundPartial";
    if (lookup) {
      if (!submitted.has(prior.state)) return null;
    } else {
      if (prior.state!=="APPROVED") return null;
      if (row.expiresAt<=now) {
        await decide(db,prior,"EXPIRED","clock");
        return null;
      }
      if (!policy.enabled || policy.version!==prior.policyVersion || !(full?policy.full:policy.partial)) {
        await decide(db,prior,"PAUSED","policy",{policyVersion:policy.version});
        return null;
      }
      if (!row.approvedBy || row.approvedBy===row.initiatorId || row.currency!==fact.currency ||
          await available(db,source,id)<row.amountMinor) throw denied();
      const staff=await db.staffCredential.count({where:{userId:{in:[row.initiatorId,row.approvedBy]},
        archivedAt:null,deactivatedAt:null,temporaryUntil:null,user:{status:"ACTIVE",role:{in:["OWNER","ADMIN"]}}}});
      if (staff!==2) throw denied();
    }
    const binding=await registry.refundBinding(db,payment,lookup?"retrieveRefund":op);
    const input={externalId:fact.externalPaymentId,amount:money(payment.currency,row.amountMinor),
      refundReference:id,operationKey:"refund:"+id};
    const decision=lookup?prior:await decide(db,prior,"SUBMITTING","dispatch");
    return {...binding,op,input,decision};
  },{isolationLevel:"ReadCommitted"});
}

async function finish(decision:RefundDecision,result:RefundResult,source:"dispatch"|"lookup") {
  const id=decision.intentId;
  if (result?.status==="OBSERVED") {
    const parsed=observationSchema.safeParse(result.observation);
    if (parsed.success) {
      const account=await prisma.merchantAccount.findUniqueOrThrow({where:{id:decision.accountId}});
      // Same atomic settlement path as the verified Inbox. A provider status alone cannot settle.
      await recordLookup(account,parsed.data);
    }
  }
  return prisma.$transaction(async db=>{
    const {prior}=await sourceFor(db,id);
    if (!submitted.has(prior.state) || prior.version!==decision.version) return prior;
    if (result?.status==="NO_EFFECT") {
      // Only the original send can definitively reject its own operation.
      // A lookup can precede a delayed POST, even after a previous lookup timed out.
      if (source==="dispatch" && prior.state==="SUBMITTING" && !prior.providerRefundId)
        return decide(db,prior,"DECLINED","provider");
      if (prior.state==="SUBMITTING") return decide(db,prior,"UNKNOWN","lookup");
      if (prior.state==="UNKNOWN") return prior;
    }
    if (result?.status==="PROCESSING" && typeof result.providerRefundId==="string" && /^[A-Za-z0-9._:-]{1,128}$/.test(result.providerRefundId)) {
      const providerRefundId=result.providerRefundId;
      const collision=await db.refundDecision.findFirst({where:{accountId:prior.accountId,providerRefundId,intentId:{not:id}}});
      if (!collision && (!prior.providerRefundId || prior.providerRefundId===providerRefundId) && prior.state!=="REVIEW")
        return prior.state==="PROCESSING"?prior:decide(db,prior,"PROCESSING","provider",{providerRefundId});
    }
    const state=result || prior.state==="REVIEW"?"REVIEW":"UNKNOWN";
    return prior.state===state?prior:decide(db,prior,state,"provider");
  });
}

// The transaction has committed before the only possible send. Recovery never invokes POST.
async function run(registry:ProviderRegistry,id:string,lookup:boolean,guard?:Admission) {
  const admission=await prepare(registry,id,lookup,guard);
  if (!admission) return null;
  const {provider,context,op,input,decision}=admission;
  let result:RefundResult;
  try {
    result=lookup?await invoke(provider,context,"retrieveRefund",input.refundReference)
      :await invoke(provider,context,op,input);
  } catch {
    result=null;
  }
  return finish(decision,result,lookup?"lookup":"dispatch");
}
export const dispatchRefund=(registry:ProviderRegistry,id:string,guard?:Admission)=>run(registry,id,false,guard);
export const recoverRefund=(registry:ProviderRegistry,id:string,guard?:Admission)=>run(registry,id,true,guard);

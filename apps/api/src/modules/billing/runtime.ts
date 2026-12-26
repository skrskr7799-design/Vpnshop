import { BackgroundWake } from "../../lib/background";
import { prisma } from "../../lib/prisma";
import { dbNow } from "../commerce/offers";
import { processInbox } from "../payments/inbox";
import { recordObservation } from "../payments/ledger";
import { movementsOf } from "../payments/provider";
import { dispatchRefund, expireRefund, recoverRefund } from "../payments/refunds";
import { admittedFixture, type ProviderRegistry } from "../payments/registry";
import { lockEntitlementAccount, noteCase, type Db } from "../payments/store";
import { allocateObserved } from "../subscriptions/allocation";
import { processReversalWork } from "../subscriptions/reversals";
import { claim, complete, current, deadline, external, releaseTransport, type Claim } from "./queue";
import { importPage, coverGap } from "./statements";

async function handle(registry:ProviderRegistry,j:Claim,running:()=>boolean):Promise<number|null> {
  const a=await prisma.merchantAccount.findUniqueOrThrow({where:{id:j.account}});
  if (!admittedFixture(a)) throw new Error("Closed finance scope");
  if (!running() || !await current(prisma,j)) return 1000;
  const refundGuard=(db:Db,id:string)=>running() && id===j.account ? current(db,j) : Promise.resolve(false);
  switch (j.kind) {
    case "inbox": {
      if (!await processInbox(a,1,j.subject)) {
        const e=await prisma.webhookEvent.findUnique({where:{id:j.subject}});
        if (e && !e.processedAt) return 3600000;
      }
      return null;
    }
    case "refund":
      await dispatchRefund(registry,j.subject,refundGuard);
      return null;
    case "expire":
      await expireRefund(j.subject);
      return null;
    case "recover": {
      const decision=await recoverRefund(registry,j.subject,refundGuard);
      return decision ? 60000 : null;
    }
    case "reverse":
      await processReversalWork(j.subject);
      return (await prisma.reversalWork.findUnique({where:{movementId:j.subject}}))?.result ? null:60000;
    case "statement": return importPage(registry,j);
  }
  const p=await prisma.payment.findFirst({where:{accountId:a.id,...j.kind==="dispute"?{externalId:j.subject}:{id:j.subject}}});
  if (!p) return j.kind==="dispute"?3600000:null;
  if (j.kind==="allocate") {
    return prisma.$transaction(async db=>{
      await lockEntitlementAccount(db,a.id);
      if (!await current(db,j)) return null;
      if (!p.externalId || !p.merchantReference) return 60000;
      await allocateObserved(db,a,p.externalId,p.merchantReference);
      return null;
    });
  }
  if (j.kind==="dispute") {
    const active=await prisma.disputeEvidence.findMany({where:{accountId:a.id,externalPaymentId:j.subject},
      orderBy:{revision:"desc"},distinct:["disputeId","episode"]});
    if (!active.some(d=>!["LOST","WON"].includes(d.state))) return null;
  }
  if (j.kind==="lookup" && +await dbNow(prisma)- +p.createdAt>=j.horizon*1000) {
    await prisma.$transaction(async db=>{
      await lockEntitlementAccount(db,a.id);
      if (await current(db,j)) await noteCase(db,a,"LOOKUP_DEADLINE","attempt:"+p.id,"STATEMENT_REQUIRED",
        {owner:"finance",next:"statement",slaHours:24},await dbNow(db));
    });
    return coverGap(registry,j,p.createdAt,await dbNow(prisma));
  }
  const observation=await registry.lookup(p);
  if (!observation) return 60000;
  await prisma.$transaction(async db=>{
    await lockEntitlementAccount(db,a.id);
    const valid=await current(db,j);
    if (observation.merchantReference!==p.merchantReference || (p.externalId && observation.externalPaymentId!==p.externalId))
      await noteCase(db,a,"LOOKUP_IDENTITY_MISMATCH","attempt:"+p.id,"LOOKUP_IDENTITY_MISMATCH",{observation},await dbNow(db));
    // Late authoritative movements still enter the ledger. A stale poll cannot apply a transient status.
    if (!valid && !movementsOf(observation).length && !observation.dispute) return;
    await recordObservation(db,a,observation,"LOOKUP");
    await allocateObserved(db,a,observation.externalPaymentId,observation.merchantReference);
  });
  return 60000;
}

export class Billing {
  private stopped=false;
  private wake?:BackgroundWake;
  constructor(readonly registry:ProviderRegistry,readonly epoch:string,private readonly queue=prisma) {}
  async runOne() {
    if (this.stopped) return false;
    const j=await claim(this.epoch,true,this.queue);
    if (!j) return false;
    // This continuation belongs to the actual operation, never to the timer.
    // A crash or failed release leaves a quarantine, not permission to retry.
    const work=handle(this.registry,j,()=>!this.stopped).finally(async()=>{
      if (external(j)) await releaseTransport(j,this.queue);
    });
    let timer:NodeJS.Timeout|undefined;
    try {
      const delay=await Promise.race([work,
        new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error("Deadline")),5000);})]);
      await complete(j,delay,false,this.queue);
    } catch {
      await complete(j,Math.min(3600000,5000*2**Math.min(10,j.failures)),true,this.queue);
    } finally { clearTimeout(timer); }
    return true;
  }
  async drain(limit=20) {
    let count=0;
    while (count<Math.min(20,limit) && await this.runOne()) count++;
    return count;
  }
  async serve(onFallback:()=>void) {
    const wake=this.wake=new BackgroundWake("mzt_billing_wake",onFallback);
    await wake.connect();
    while (!this.stopped) {
      wake.beginScan();
      try {
        const due=await deadline(this.epoch,this.queue);
        if (due<=0) await this.drain();
        await wake.wait(due || 100,100);
      } catch {
        onFallback();
        await wake.wait(3000,250);
      }
    }
  }
  async stop() {
    this.stopped=true;
    await this.wake?.close();
  }
}

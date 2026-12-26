import { PrismaClient } from "@prisma/client";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import type {Pool} from "pg";
import Fastify from "fastify";
import rateLimit from "@fastify/rate-limit";
import {prisma} from "../lib/prisma";
import {checkout} from "../modules/commerce/orders";
import {dbNow,publishOffer} from "../modules/commerce/offers";
import {createAttempt} from "../modules/payments/attempts";
import {paymentWebhookRoutes} from "../modules/payments/payments.routes";
import {ProviderRegistry,type MerchantProfile} from "../modules/payments/registry";
import type {Observation} from "../modules/payments/provider";
import {Billing} from "../modules/billing/runtime";
import {claim,complete,deadline} from "../modules/billing/queue";
import {openWindow} from "../modules/billing/statements";
import {as,buildTestAdminApp,createEnrolledAdmin} from "../modules/admin/admin.test-helpers";
import {Laboratory} from "./provider";

const capabilities:MerchantProfile["verified"]=["createPayment","verifyIncoming","retrievePayment","findByReference",
  "refundFull","refundPartial","retrieveRefund","listStatement"];
const profile:MerchantProfile={adapterVersion:"1",schemaVersion:1,secretRef:"fixture:/lab",keyVersion:1,
  declared:capabilities,verified:capabilities,api:Object.fromEntries(capabilities.map(k=>[k,"1"])),
  methods:["CARD","SBP"],assets:["RUB"],sales:["WEB"],origins:[],minMinor:1,maxMinor:10000,priority:1,continueExisting:true};

async function purchase(registry:ProviderRegistry) {
  const user=await prisma.user.create({data:{}});
  const plan=await prisma.plan.create({data:{code:randomUUID(),name:"Lab",deviceLimit:2}});
  const price=await prisma.planPrice.create({data:{planId:plan.id,durationMonths:1,amount:10000,currency:"RUB"}});
  const offer=await publishOffer(prisma,plan,price,await dbNow(prisma));
  const order=await checkout(user.id,randomUUID(),offer.id);
  const key=randomUUID();
  const attempt=()=>createAttempt(registry,user.id,order.id,"CARD",key);
  return {order,p:await attempt(),attempt};
}

export async function laboratory(sql:Pool,run:string,key:string,phase:string|undefined) {
  const lab=new Laboratory(sql,run,key);
  const registry=new ProviderRegistry([lab.adapter()]);
  const api=Fastify({logger:false});
  await api.register(rateLimit,{global:true,max:120,timeWindow:"1 minute"});
  paymentWebhookRoutes(api,registry);
  const queue=new PrismaClient({datasourceUrl:process.env.LAB_QUEUE_DSN!});
  const billing=new Billing(registry,run,queue);
  async function setup(merchant:string,dispatch=true,config=profile) {
    const m=await registry.provision("MZT_LAB",merchant);
    await registry.configure(m.id,0,config);
    await registry.transition(m.id,"UNCONFIGURED","READY",1);
    const a=await registry.transition(m.id,"READY","ACTIVE",1);
    await prisma.$executeRaw`INSERT INTO mzt_finance.scope(account,epoch,revision,dispatch,horizon)
      VALUES(${a.id},${run}::uuid,1,${dispatch},interval '48 hours')`;
    return a;
  }
  async function select(id:string) {
    const policy=await prisma.routingPolicy.findFirst({orderBy:{version:"desc"}});
    await registry.policy(policy?.version??0,true,id);
  }
  async function due(account:string,kind:string) {
    await prisma.$executeRaw`UPDATE mzt_finance.task SET due=clock_timestamp() WHERE account=${account} AND kind=${kind}`;
  }
  async function report(label:string) {
    const counts=await sql.query("SELECT kind,count(*)::int AS n FROM journal WHERE run=$1 GROUP BY kind ORDER BY kind",[run]);
    const totals=await prisma.paymentTransaction.groupBy({by:["kind","currency"],_sum:{amountMinor:true}});
    const cases=await prisma.paymentCase.findMany({select:{kind:true,episode:true,status:true}});
    console.log(JSON.stringify({label,run,seed:17,version:1,counts:counts.rows,totals,cases,
      grants:await prisma.periodGrant.count(),holds:await prisma.serviceHold.count(),audit:await prisma.auditLog.count(),
      adjustments:await prisma.adjustment.count()},(_,v)=>typeof v==="bigint"?String(v):v));
  }
  const capture=(invoice:string,ref:string|null,time:Date):Observation=>({
    status:"CONFIRMED",externalPaymentId:invoice,merchantReference:ref,
    movement:{key:"cap-"+invoice,amountMinor:"10000",currency:"RUB",kind:"CAPTURE",originalMovementKey:null,providerTime:time.toISOString()},
  });
  try {
    if (phase==="setup") {
      await sql.query("INSERT INTO scenario(id,seed,stream,mode) VALUES($1,17,17,'strict')",[run]);
      const a=await setup("primary");
      await setup("secondary");
      await select(a.id);
      await prisma.adminOperationalSettings.create({data:{id:"default",commercialCreation:{
        instance:"disposable",origin:"https://sink.invalid",squad:randomUUID(),accepted:true,enabled:true,version:1,commandId:randomUUID()}}});
      const {p}=await purchase(registry);
      assert.equal(p.status,"AWAITING_CUSTOMER");
      await report("T0");
      return;
    }
    const scenario=(await sql.query("SELECT * FROM scenario WHERE id=$1 AND version=1",[run])).rows[0];
    assert(scenario,"Missing provider snapshot");
    const a=await prisma.merchantAccount.findFirstOrThrow({where:{merchant:"primary"}});
    const p=await prisma.payment.findFirstOrThrow({where:{accountId:a.id},orderBy:{createdAt:"asc"}});
    const paid=capture(p.externalId!,p.merchantReference,await dbNow(prisma));
    if (phase==="pay") {
      await lab.emit(a.merchant,paid);
      await lab.deliver(api,a); // initial pending
      await lab.deliver(api,a,"after"); // store committed, ACK lost
      assert.equal(await prisma.webhookEvent.count(),2);
      await report("before-restart");
      return;
    }
    if (phase==="refund") {
      assert(await lab.deliver(api,a));
      await billing.drain();
      assert.equal(await prisma.webhookEvent.count(),2);
      assert.equal(await prisma.periodGrant.count(),1);
      const fact=await prisma.paymentTransaction.findFirstOrThrow({where:{kind:"CAPTURE"}});
      const order=await prisma.order.findUniqueOrThrow({where:{id:p.orderId}});
      const admin=await buildTestAdminApp();
      try {
        const owner=as(admin,(await createEnrolledAdmin("owner@example.invalid","OWNER")).sessionToken);
        const staff=as(admin,(await createEnrolledAdmin("staff@example.invalid","ADMIN")).sessionToken);
        const policy=await owner.command("refund.policy","global",0,{enabled:true,requests:true,full:true,partial:true});
        assert.equal(policy.statusCode,200);
        const request=await owner.command("refund.request",order.id,order.updatedAt.toISOString(),
          {captureId:fact.id,amountMinor:"10000",currency:"RUB"});
        assert.equal(request.statusCode,200);
        const approval=await staff.command("refund.approve",order.id,order.updatedAt.toISOString(),{refundId:request.json().result.refundId});
        assert.equal(approval.statusCode,200);
      } finally {await admin.close();}
      await sql.query("UPDATE scenario SET virtual_now=clock_timestamp(),mode='chaos' WHERE id=$1",[run]);
      lab.fault="after";
      await billing.drain();
      assert.equal(await prisma.refundDecision.count({where:{state:"UNKNOWN"}}),1);
      lab.fault="none";
      await due(a.id,"recover");
      await billing.drain();
      assert.equal(await prisma.adjustment.count(),1);
      const other=await purchase(registry);
      await lab.emit(a.merchant,capture(other.p.externalId!,other.p.merchantReference,await dbNow(prisma)));
      assert.equal((await sql.query("SELECT * FROM operation WHERE run=$1",[run])).rowCount,3);
      await report("T1");
      return;
    }
    if (phase==="restore" || phase==="resume") {
      assert(scenario.closed);
      // Caller has fenced the old process. Never enable dispatch on the restored copy.
      const snapshot=await sql.query("SELECT count(*)::int n FROM operation WHERE run=$1",[run]);
      assert.equal(snapshot.rows[0].n,3);
      const recovery=(await prisma.$queryRaw<{epoch:string}[]>`SELECT epoch FROM mzt_finance.scope WHERE account=${a.id} AND NOT dispatch`)[0];
      assert(recovery && recovery.epoch!==run);
      const reader=new Billing(registry,recovery.epoch,queue);
      if (phase==="restore") {
        assert.equal(await prisma.paymentTransaction.count(),0);
        const to=await dbNow(prisma);
        await openWindow(registry,a.id,1,new Date(+to-3600000),to);
        await reader.runOne();
        assert.equal((await prisma.$queryRaw<{n:bigint}[]>`SELECT count(*) n FROM mzt_finance.page`)[0]?.n,1n);
      } else {
        await reader.drain();
        const [progress]=await prisma.$queryRaw<{rows_seen:bigint;complete_to:Date;final_to:Date}[]>`SELECT * FROM mzt_finance.progress`;
        assert(progress?.complete_to && progress.final_to && progress.rows_seen===5n);
        assert.equal(await prisma.paymentTransaction.count({where:{kind:"CAPTURE"}}),2);
        assert.equal(await prisma.paymentTransaction.count({where:{kind:"REFUND"}}),1);
        assert.equal(await prisma.order.count(),1);
        assert.equal(await prisma.periodGrant.count(),1);
        assert.equal(await prisma.adjustment.count(),1);
        const orphan=await prisma.paymentTransaction.findFirstOrThrow({where:{kind:"CAPTURE",paymentId:null}});
        const mismatch=await prisma.paymentCase.findMany({where:{kind:"PAYMENT_IDENTITY_MISMATCH"}});
        assert.deepEqual(mismatch.map(c=>c.objectKey).sort(),["invoice:"+orphan.externalPaymentId,"movement:"+orphan.movementKey]);
        assert.equal((await sql.query("SELECT * FROM journal WHERE kind='POST' AND run=$1",[run])).rowCount,3);
      }
      await report(phase);
      return;
    }
    if (phase!=="matrix") throw new Error("Invalid phase");
    const b=await prisma.merchantAccount.findFirstOrThrow({where:{merchant:"secondary"}});
    await sql.query("UPDATE scenario SET mode='chaos' WHERE id=$1",[run]);
    await select(b.id);
    for (const fault of ["before","after","lost","reject"] as const) {
      lab.fault=fault;
      const {p:unknown,attempt}=await purchase(registry);
      assert.equal(unknown.status,fault==="reject"?"FAILED":"UNKNOWN");
      assert.equal((await attempt()).id,unknown.id);
      const operations=await sql.query("SELECT * FROM operation WHERE run=$1 AND ref=$2",[run,"invoice:"+unknown.merchantReference]);
      assert.equal(operations.rowCount,fault==="lost" || fault==="after"?1:0);
      await report(fault);
    }
    lab.fault="none";
    const route="/webhooks/financial/"+b.id+"/1";
    const post=(body:Buffer)=>api.inject({method:"POST",url:route,headers:{"content-type":"application/json",
      "x-lab-auth":lab.sign(a.merchant,body)},payload:body});
    assert.equal((await post(Buffer.from("{}"))).statusCode,401);
    assert.equal((await post(Buffer.alloc(16385))).statusCode,413);
    assert.equal((await api.inject("/laboratory")).statusCode,404);
    await due(a.id,"lookup");
    await due(b.id,"lookup");
    assert.equal(await deadline(run,queue),0);
    const jobs=await Promise.all([claim(run,false,queue),claim(run,false,queue),claim(run,false,queue)]);
    const active=jobs.filter(j=>!!j);
    assert.equal(new Set(active.map(j=>j.account)).size,2);
    assert.equal(active.length,2);
    const old=active[0]!;
    await prisma.$executeRaw`UPDATE mzt_finance.task SET leased=clock_timestamp()-interval '1 second' WHERE token=${old.token}::uuid`;
    const fresh=await claim(run,false,queue);
    assert(fresh && fresh.account===old.account && fresh.generation>old.generation);
    assert.equal(await complete(old,null,false,queue),false);
    assert.equal(await complete(fresh,0,false,queue),true);
    assert.equal(await complete(active[1]!,0,false,queue),true);
    await billing.drain();
    // Use fresh accounts to keep individual observations independent of earlier faults.
    for (const label of ["early","duplicate","wrong-amount","wrong-currency","untimed","late","missing","conflict","debit","refund-first","lost-ack","second-capture","overspend","outage","lost-dispute"]) {
      const merchant=await setup(label);
      await select(merchant.id);
      const prior=await prisma.periodGrant.count();
      async function deliverAll() {
        for (let i=0;i<8 && await lab.deliver(api,merchant);i++) { /* bounded */ }
        await billing.drain();
      }
      if(label==="early") lab.beforeReply=async()=>{
        const invoice=(await sql.query("SELECT invoice,body FROM event WHERE run_d=$1 AND merchant=$2",[run,label])).rows[0];
        await lab.emit(label,capture(invoice.invoice,invoice.body.merchantReference,await dbNow(prisma)));
        await deliverAll();
      };
      const {p:attempt,order}=await purchase(registry);
      lab.beforeReply=undefined;
      const o=capture(attempt.externalId!,attempt.merchantReference,order.createdAt);
      const movement=o.movement!;
      if (label==="early") assert.equal(attempt.status,"SUCCEEDED");
      else {
        if(label==="wrong-amount") movement.amountMinor="9999";
        if(label==="wrong-currency") movement.currency="USD";
        if(label==="untimed") movement.providerTime=null;
        if(label==="late") movement.providerTime=order.expiresAt.toISOString();
        if(label==="refund-first") await lab.emit(label,{...o,movement:{...movement,kind:"REFUND",key:"first",originalMovementKey:movement.key}});
        await lab.emit(label,o);
        if(label==="missing" || label==="outage") {
          if(label==="outage") {
            lab.fault="offline";
            await due(merchant.id,"lookup");
            await billing.drain();
            lab.fault="none";
            assert.equal(await prisma.periodGrant.count(),prior);
            const failed=await prisma.$queryRaw`SELECT 1 AS ok FROM mzt_finance.task WHERE account=${merchant.id} AND kind='lookup' AND failures>0`;
            assert.deepEqual(failed,[{ok:1}]);
          }
          await due(merchant.id,"lookup");
          await billing.drain();
        } else {
          if(label==="duplicate") await lab.emit(label,o);
          if(label==="conflict") await lab.emit(label,{...o,movement:{...movement,amountMinor:"1"}});
          if(label==="lost-ack") {
            await lab.deliver(api,merchant);
            await lab.deliver(api,merchant,"after");
            await sql.query("UPDATE delivery SET leased=clock_timestamp() WHERE run_d=$1 AND NOT done AND leased IS NOT NULL",[run]);
          }
          await deliverAll();
        }
      }
      const denied=["wrong-amount","wrong-currency","untimed","late","refund-first","conflict"].includes(label);
      assert.equal(await prisma.periodGrant.count(),prior+(denied?0:1),label);
      assert.equal(await prisma.paymentTransaction.count({where:{accountId:merchant.id,kind:"CAPTURE"}}),1);
      if(label==="second-capture"){
        await lab.emit(label,{...o,movement:{...movement,key:"second"}});
        await deliverAll();
        assert.equal(await prisma.paymentTransaction.count({where:{accountId:merchant.id,kind:"CAPTURE"}}),2);
        assert.equal(await prisma.periodGrant.count(),prior+1);
        assert(await prisma.paymentCase.count({where:{accountId:merchant.id,kind:"MULTIPLE_CAPTURES"}}));
      }
      if(label==="overspend"){
        const count=await prisma.adjustment.count();
        for(const [kind,amountMinor] of [["REFUND","3000"],["CHARGEBACK_DEBIT","10000"]] as const) {
          await lab.emit(label,{...o,movement:{...movement,key:kind,kind,amountMinor,originalMovementKey:movement.key}});
          await deliverAll();
          if(kind==="REFUND") assert.equal(await prisma.adjustment.count(),count);
        }
        assert.equal(await prisma.paymentTransaction.count({where:{accountId:merchant.id}}),3);
        assert(await prisma.paymentCase.count({where:{accountId:merchant.id,kind:"REFUND_CONFLICT"}}));
      }
      if(label==="lost-dispute"){
        const dispute:Observation={...o,movement:null,disputeId:"lost",disputeEpisode:"1",disputeRevision:1,dispute:"OPEN"};
        await lab.emit(label,dispute);
        await lab.emit(label,{...dispute,disputeRevision:2,dispute:"LOST"});
        await deliverAll();
        assert.equal(await prisma.paymentTransaction.count({where:{accountId:merchant.id}}),1);
        assert.equal(await prisma.disputeEvidence.count({where:{accountId:merchant.id,state:"LOST"}}),1);
        assert.equal(await prisma.serviceHold.count(),0);
      }
      if(label==="debit"){
        const dispute:Observation={...o,movement:null,disputeId:"d",disputeEpisode:"1",disputeRevision:1,dispute:"OPEN"};
        await lab.emit(label,dispute);
        await deliverAll();
        assert.equal(await prisma.paymentTransaction.count({where:{accountId:merchant.id}}),1);
        await lab.emit(label,{...o,movement:{...movement,key:"debit",kind:"CHARGEBACK_DEBIT",originalMovementKey:movement.key}});
        await lab.emit(label,{...dispute,disputeRevision:2,dispute:"WON"});
        await lab.emit(label,{...o,movement:{...movement,key:"release",kind:"CHARGEBACK_REVERSAL",originalMovementKey:"debit"}});
        await lab.emit(label,{...o,movement:null});
        await deliverAll();
        assert.equal(await prisma.serviceHold.count(),0);
        assert.equal(await prisma.paymentTransaction.count({where:{accountId:merchant.id}}),3);
      }
      await report(label);
    }
    await sql.query("UPDATE scenario SET mode='compatibility' WHERE id=$1",[run]);
    const compat=await setup("compat",true,{...profile,api:{...profile.api,createPayment:"2"}});
    await select(compat.id);
    const {p:v2,order}=await purchase(registry);
    assert.deepEqual(v2.action,{type:"PAYMENT_INSTRUCTIONS",reference:v2.externalId});
    const previous=await prisma.periodGrant.count();
    assert(await lab.deliver(api,compat));
    await lab.emit("compat",capture(v2.externalId!,v2.merchantReference,order.createdAt),500);
    await lab.advance(499);
    assert.equal(await lab.deliver(api,compat),false);
    const serving=billing.serve(()=>{});
    try {
      await lab.advance(1);
      assert(await lab.deliver(api,compat));
      for(let i=0;i<50 && await prisma.periodGrant.count()===previous;i++)
        await new Promise(resolve=>setTimeout(resolve,100));
      assert.equal(await prisma.periodGrant.count(),previous+1);
    } finally {await billing.stop();await serving;}
    // A disconnected sink never consumes or acknowledges production fulfillment jobs.
    const sink=()=>prisma.$executeRaw`INSERT INTO lab_sink SELECT id,revision,enabled FROM "DesiredAssignment" ON CONFLICT DO NOTHING`;
    assert(await sink()>0);
    assert.equal(await sink(),0);
    await report("compatibility");
    assert.equal(await billing.runOne(),false);
    await report("fencing");
  } finally {await api.close();await billing.stop();await queue.$disconnect();await prisma.$disconnect();}
}

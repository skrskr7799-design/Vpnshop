// Only linked into the disposable driver. No production entrypoint imports this file.
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { existsSync } from "node:fs";
import { prisma } from "../lib/prisma";
import { createUser } from "./factories";
import { allocateCapture } from "../modules/subscriptions/allocation";
import { dbNow } from "../modules/commerce/offers";
import { RemnawaveError } from "../modules/remnawave/remnawave.errors";
import { mockProvider } from "../modules/payments/provider.mock";
import { acceptWebhook, processInbox } from "../modules/payments/inbox";
import { reconcileAttempts } from "../modules/payments/reconciliation";
import { claimRevision } from "../modules/fulfillment/revision.queue";
import { processRevision } from "../modules/fulfillment/revision.processor";

assert.equal(process.env.NODE_ENV, "test");
assert.equal(process.env.DATABASE_URL_FILE, "/run/secrets/migrator_url");
Object.assign(process.env,{ REMNAWAVE_REVISION_MODE:"staging", REMNAWAVE_STAGING_ORIGIN:"https://panel.example.invalid",
  REMNAWAVE_STAGING_LINK_ORIGIN:"https://links.example.invalid",REMNAWAVE_STAGING_TOKEN:crypto.randomUUID(),
  REMNAWAVE_STAGING_INSTANCE:"staging-rte08", REMNAWAVE_STAGING_SQUADS:"11111111-1111-4111-8111-111111111111" });
const payment = mockProvider();
const account = await prisma.merchantAccount.create({data: payment.adapter.account});
while (!existsSync("/tmp/go")) await wait(100);
const start = performance.now();
const count = Number(process.env.EVENTS);
for (let i = 0; i < count; i++) {
  await wait(Math.max(0, start + 4000*i - performance.now()));
  const t = performance.now();
  const ref = "rte08-" + i;
  const user = await createUser();
  const order = await prisma.order.create({data:{userId:user.id,planId:"df5-plan",offerVersionId:"df5-offer",
    checkoutKeyHash:ref,checkoutPolicyVersion:1,currency:"RUB",amount:15000,deviceLimit:5,durationMonths:1,
    createdAt:await dbNow(prisma),expiresAt:new Date(Date.now()+1800000)}});
  const item = await prisma.payment.create({data: {orderId:order.id, accountId:account.id, provider:account.provider,
    merchantReference:ref, requestKeyHash:ref, channel:"SBP", amount:order.amount, currency:order.currency,
    expiresAt:order.expiresAt, status:"UNKNOWN", externalId:ref}});
  const event = {externalPaymentId:ref, merchantReference:ref, status:"PROCESSING" as const, movement:null};
  await acceptWebhook(account, ref, event);
  await acceptWebhook(account, ref, event);
  assert.equal(await processInbox(account), 1);
  await prisma.payment.update({where:{id:item.id}, data:{nextCheckAt:new Date(0)}});
  if (i%5 === 0) assert.equal(await reconcileAttempts(account, {...payment.adapter, getPaymentStatus:async () => {throw Error("fixture");}}),1);
  const capture = {...event,status:"CONFIRMED",movement:{key:ref,kind:"CAPTURE",amountMinor:"15000",
    currency:"RUB",providerTime:(await dbNow(prisma)).toISOString(),originalMovementKey:null}};
  await prisma.payment.update({where:{id:item.id},data:{nextCheckAt:new Date(0)}});
  assert.equal(await reconcileAttempts(account,{...payment.adapter,getPaymentStatus:async()=>capture}),1);
  const fact = await prisma.paymentTransaction.findUniqueOrThrow({where:{accountId_movementKey:{accountId:account.id,movementKey:ref}}});
  const processed = performance.now();
  const result = await allocateCapture(fact.id);
  if (i%5 === 0) {
    assert.deepEqual(result,{status:"REVIEW",reason:"FINANCIAL_REVIEW"});
    console.log("RTE08 "+JSON.stringify([i,processed-t,performance.now()-processed,"review"]));
    continue;
  }
  assert.equal(result.status,"ALLOCATED");
  let remote = null;
  const panel = {
    instance:"staging-rte08", origin:"https://panel.example.invalid",timeoutMs:20,importExtensions:false,syncIntervalMs:3600000,
    findUser:async()=>remote,readBack:async()=>remote,
    createUser:async(username,marker,profile)=>{remote={id:1000+i,username,marker,status:"ACTIVE",...profile};},
  };
  const job = await claimRevision("fixture", 5000);
  assert.equal(job?.userId,user.id);
  if (i%10 === 1) {
    await processRevision(job,{...panel,findUser:async()=>{throw new RemnawaveError("unavailable",503,"fixture");}});
    const failed = await prisma.fulfillmentJob.findUniqueOrThrow({where:{id:job.id}});
    assert.equal(failed.status,"RETRY_WAIT",failed.lastError);
    await wait(Math.max(0,+failed.nextAttemptAt-Date.now()+5));
    const retry = await claimRevision("fixture",5000);
    assert.equal(retry?.id,job.id);
    await processRevision(retry,panel);
  } else await processRevision(job,panel);
  assert.equal((await prisma.fulfillmentJob.findUniqueOrThrow({where:{id:job.id}})).status,"CONFIRMED");
  console.log("RTE08 "+JSON.stringify([i,processed-t,performance.now()-processed,i%10===1?"retry":"done"]));
}
assert.equal(await prisma.paymentCase.count({where:{kind:"LOOKUP_UNAVAILABLE"}}),Math.ceil(count/5));
assert.equal(await prisma.panelBinding.count({where:{panelInstance:"staging-rte08"}}),count-Math.ceil(count/5));
await prisma.$disconnect();
console.log("RTE08_COMPLETE");
await wait(120000);

import { z } from "zod";
import type { MerchantAccount, MerchantLifecycle, Payment } from "@prisma/client";
import { paymentChannelSchema, type PaymentChannel } from "@vpn/shared/payment";
import { AppError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { invoke, orderMoney, providerId, type Asset, type Capability, type PinnedContext, type Provider, type SalesChannel } from "./contract";
import type { PaymentProviderAdapter } from "./provider";
import { lockEntitlementAccount, type Db } from "./store";

// Legacy COM fixture and compiled test adapters only. The database never selects executable code.
const fixtureIds = new Set(["PLATEGA"]);
export function admittedFixture(account: Pick<MerchantAccount,"provider"|"environment">) {
  return process.env.NODE_ENV === "test" && account.environment === "MOCK" && fixtureIds.has(account.provider);
}
const op = z.enum(["createPayment","verifyIncoming","retrievePayment","findByReference","cancelUnpaid",
  "refundFull","refundPartial","retrieveRefund","observeDispute","listStatement","probeHealth"]);
const version = z.string().regex(/^[A-Za-z0-9._-]{1,32}$/);
const profile = z.strictObject({
  adapterVersion: version, schemaVersion:z.int().positive(), keyVersion:z.int().positive(),
  secretRef:z.string().regex(/^fixture:\/[a-z0-9_-]{1,48}$/),
  declared:z.array(op), verified:z.array(op), api:z.partialRecord(op,version),
  methods:z.array(paymentChannelSchema).min(1), assets:z.array(z.enum(["RUB","USD","XTR"])).min(1),
  sales:z.array(z.enum(["WEB","BOT","MINI_APP"])).min(1), origins:z.array(z.url()).max(8),
  minMinor:z.int().positive().max(2147483647), maxMinor:z.int().positive().max(2147483647),
  priority:z.int().min(0).max(10000), continueExisting:z.boolean(),
});
export type MerchantProfile = z.infer<typeof profile>;
type Binding = { account:MerchantAccount; config:MerchantProfile; provider:Provider; context:PinnedContext };
export type CheckoutSource = PaymentProviderAdapter | ProviderRegistry;

const transitions: Record<MerchantLifecycle, MerchantLifecycle[]> = {
  UNCONFIGURED:["READY"], READY:["ACTIVE","SUSPENDED"], ACTIVE:["DRAINING","SUSPENDED"],
  DRAINING:["READY","RETIRED","SUSPENDED"], SUSPENDED:["READY"], RETIRED:[],
};
function checkFixture() {
  if (process.env.NODE_ENV !== "test") throw new AppError(503,"PAYMENTS_DISABLED");
}
// Config writers are rare. Checkout holds only a shared transaction lock through intent commit.
export async function fence(db:Db, exclusive:boolean) {
  checkFixture();
  if (exclusive) await db.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(394662, 71)`;
  else await db.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock_shared(394662, 71)`;
}
const latest = (db:Db) => db.routingPolicy.findFirst({orderBy:{version:"desc"}});
const unavailable = () => new AppError(409,"CHANNEL_UNAVAILABLE");

type RouteRejection = "CREATION_DISABLED" | "NO_ACTIVE_ACCOUNT" | "ADAPTER_UNAVAILABLE" |
  "SALES_CHANNEL" | "ASSET" | "CAPABILITY" | "LIMIT" | "METHOD";

// Diagnostics remain internal. Public checkout receives a single safe error code.
export class RouteError extends AppError {
  constructor(readonly reasons: readonly RouteRejection[]) { super(409, "CHANNEL_UNAVAILABLE"); }
}

export class ProviderRegistry {
  private readonly builds = new Map<string,Provider>();
  constructor(providers: readonly Provider[]) {
    checkFixture();
    for (const candidate of providers) {
      const d = candidate.descriptor;
      const key = providerId.parse(d.providerId) + "/" + version.parse(d.adapterVersion);
      if (this.builds.has(key) || !d.contracts.createPayment?.length) throw unavailable();
      this.builds.set(key,candidate);
      fixtureIds.add(d.providerId);
    }
  }

  private validate(id:string, input:unknown) {
    const c = profile.parse(input);
    const provider = this.builds.get(providerId.parse(id)+"/"+c.adapterVersion);
    if (!provider) throw unavailable();
    const d = provider.descriptor;
    const operations = Object.keys(c.api) as Capability[];
    if (c.schemaVersion !== d.schemaVersion || c.minMinor>c.maxMinor ||
        c.methods.some(m=>!d.methods.includes(m)) || c.assets.some(a=>!d.assets.includes(a)) ||
        c.origins.some(url=>!d.origins.includes(url) || new URL(url).protocol!=="https:" || new URL(url).origin!==url) ||
        c.declared.some(k=>!d.contracts[k]?.length || !provider.ports[k]) ||
        operations.some(k=>!c.declared.includes(k) || !d.contracts[k]?.includes(c.api[k]!)) ||
        c.verified.some(k=>!operations.includes(k))) throw unavailable();
    return {config:c,provider};
  }

  // Internal test management. There is no production activation endpoint.
  async provision(id:string, merchant:string) {
    checkFixture();
    if (![...this.builds.values()].some(p=>p.descriptor.providerId===id) ||
        !/^[A-Za-z0-9_-]{1,64}$/.test(merchant)) throw unavailable();
    return prisma.$transaction(async db=>{
      await fence(db,true);
      await db.providerKey.createMany({data:[{id}],skipDuplicates:true});
      return db.merchantAccount.create({data:{provider:id,environment:"MOCK",merchant}});
    });
  }

  async configure(id:string, expected:number, input:MerchantProfile) {
    return prisma.$transaction(async db=>{
      await fence(db,true);
      const account=await db.merchantAccount.findUniqueOrThrow({where:{id}});
      if (!admittedFixture(account) || account.configVersion!==expected || account.lifecycle==="RETIRED") throw unavailable();
      const {config}=this.validate(account.provider,input);
      const next=expected+1;
      await db.merchantRevision.create({data:{accountId:id,version:next,config}});
      return db.merchantAccount.update({where:{id,configVersion:expected},data:{configVersion:next}});
    });
  }

  async transition(id:string, expected:MerchantLifecycle, state:MerchantLifecycle, revision:number) {
    return prisma.$transaction(async db=>{
      await fence(db,true);
      const account=await db.merchantAccount.findUniqueOrThrow({where:{id}});
      if (!transitions[expected].includes(state) || !admittedFixture(account) || !revision ||
          account.configVersion!==revision || account.lifecycle!==expected) throw unavailable();
      if (state==="RETIRED") {
        // The exclusive config fence already excludes checkout and versioned ingress.
        // Serialize with Inbox/lookup writers, then read their committed evidence.
        await lockEntitlementAccount(db,id);
        const binding=await this.binding(db,id,revision,0,"WEB");
        if (!binding?.config.verified.includes("verifyIncoming")) throw unavailable();

        // PAY-A has no authoritative refund/dispute horizon or statement watermark.
        // Only an unused isolated account has no window to cover. Even terminal
        // attempts and processed events count. RefundIntent is rooted in Ledger.
        const unused=await db.merchantAccount.findFirst({
          where:{
            id, environment:"MOCK", lifecycle:"DRAINING", configVersion:revision,
            payments:{none:{}}, events:{none:{}}, ledger:{none:{}}, cases:{none:{}},
          },
          select:{id:true},
        });
        if (!unused) throw unavailable();
      }
      if (state==="READY" || state==="ACTIVE") {
        const binding=await this.binding(db,id,revision,0,"WEB");
        if (!binding || !binding.config.verified.includes("createPayment")) throw unavailable();
      }
      return db.merchantAccount.update({where:{id,configVersion:revision,lifecycle:expected},data:{lifecycle:state}});
    });
  }

  async policy(expected:number, enabled:boolean, manualAccountId:string|null=null) {
    return prisma.$transaction(async db=>{
      await fence(db,true);
      if (((await latest(db))?.version??0)!==expected) throw new AppError(409,"IDEMPOTENCY_CONFLICT");
      if (manualAccountId !== null) {
        const account=await db.merchantAccount.findUnique({where:{id:manualAccountId}});
        if (!account || !admittedFixture(account)) throw unavailable();
      }
      return db.routingPolicy.create({data:{version:expected+1,enabled,manualAccountId}});
    });
  }

  private pin(account:MerchantAccount, revision:number, data:unknown, policyRevision:number, salesChannel:SalesChannel):Binding {
    if (!admittedFixture(account)) throw unavailable();
    const {provider,config}=this.validate(account.provider,data);
    const {adapterVersion,schemaVersion,api,keyVersion,secretRef,verified}=config;
    return {account,provider,config,context:Object.freeze({accountId:account.id,merchant:account.merchant,
      environment:account.environment,providerId:account.provider,revision,adapterVersion,schemaVersion,
      api:Object.freeze(api),keyVersion,secretRef,verified:Object.freeze(verified),policyRevision,salesChannel})};
  }

  async binding(db:Db,id:string,revision:number,policyRevision:number,sales:SalesChannel) {
    const row=await db.merchantRevision.findUnique({where:{accountId_version:{accountId:id,version:revision}},include:{account:true}});
    if (!row) return null;
    return this.pin(row.account,revision,row.config,policyRevision,sales);
  }

  async candidates(db:Db, asset:Asset, amount:number, sales:SalesChannel, rejected = new Set<RouteRejection>()) {
    await fence(db,false);
    const policy=await latest(db);
    if (!policy?.enabled) { rejected.add("CREATION_DISABLED"); return []; }
    const rows=await db.$queryRaw<(MerchantAccount & {config:unknown})[]>`
      SELECT m.id,m."providerKey" AS provider,m.provider AS "legacyProvider",m.environment,m.merchant,
        m.lifecycle,m."configVersion",r.config FROM "MerchantAccount" m JOIN "MerchantRevision" r
        ON r."accountId"=m.id AND r.version=m."configVersion"
        WHERE m.lifecycle='ACTIVE' AND m.environment='MOCK'
          AND (${policy.manualAccountId}::text IS NULL OR m.id=${policy.manualAccountId})`;
    const matches:Binding[]=[];
    if (!rows.length) rejected.add("NO_ACTIVE_ACCOUNT");
    for (const {config,...account} of rows) {
      if (!this.builds.has(account.provider+"/"+(config as MerchantProfile)?.adapterVersion)) {
        rejected.add("ADAPTER_UNAVAILABLE");
        continue;
      }
      const route=this.pin(account,account.configVersion,config,policy.version,sales);
      const c=route.config;
      if (!c.sales.includes(sales)) rejected.add("SALES_CHANNEL");
      else if (!c.assets.includes(asset)) rejected.add("ASSET");
      else if (!c.verified.includes("createPayment")) rejected.add("CAPABILITY");
      else if (amount<c.minMinor || amount>c.maxMinor) rejected.add("LIMIT");
      else matches.push(route);
    }
    return matches.sort((a,b)=>a.config.priority-b.config.priority || (a.account.id<b.account.id?-1:1));
  }

  async select(db:Db,asset:Asset,amount:number,method:PaymentChannel,sales:SalesChannel) {
    const money=orderMoney(asset,amount);
    const rejected=new Set<RouteRejection>();
    const routes=await this.candidates(db,money.asset,amount,sales,rejected);
    const route=routes.find(r=>r.config.methods.includes(method));
    if (!route) {
      if (routes.length) rejected.add("METHOD");
      throw new RouteError([...rejected].sort());
    }
    return route;
  }

  async authenticateRevision(db:Db, id:string, revision:number) {
    await fence(db,false);
    const binding=await this.binding(db,id,revision,0,"WEB");
    if (!binding) throw new AppError(404,"NOT_FOUND");
    const {context,account}=binding;
    const current=account.configVersion===revision ? binding : await this.binding(db,id,account.configVersion,0,"WEB");
    if (!current || current.context.keyVersion!==context.keyVersion || current.context.secretRef!==context.secretRef ||
        !current.context.verified.includes("verifyIncoming") || !context.verified.includes("verifyIncoming"))
      throw new AppError(401,"UNAUTHENTICATED");
    return binding;
  }

  // Pin the historical contract. A key rotation may supply a new credential for
  // the same merchant, but must never redirect a lookup to another account.
  async refundBinding(db:Db,payment:Payment,op:"refundFull"|"refundPartial"|"retrieveRefund") {
    const {accountId,configVersion,policyVersion,salesChannel}=payment;
    if (!accountId || !configVersion || !policyVersion ||
      (salesChannel!=="WEB" && salesChannel!=="BOT" && salesChannel!=="MINI_APP")) throw unavailable();
    const pin=await this.binding(db,accountId,configVersion,policyVersion,salesChannel);
    if (!pin || pin.account.provider!==payment.provider || !["ACTIVE","DRAINING"].includes(pin.account.lifecycle)) throw unavailable();
    const current=await this.binding(db,accountId,pin.account.configVersion,policyVersion,salesChannel);
    if (!current || ![op,"retrieveRefund" as const].every(k=>pin.config.verified.includes(k) && current.config.verified.includes(k))) throw unavailable();
    const {keyVersion,secretRef}=current.context;
    return {provider:pin.provider,context:Object.freeze({...pin.context,keyVersion,secretRef})};
  }

  async lookup(payment: Payment) {
    const {accountId,configVersion,policyVersion,salesChannel,externalId,merchantReference}=payment;
    if (!accountId || !configVersion || !policyVersion || !merchantReference ||
        (salesChannel!=="WEB" && salesChannel!=="BOT" && salesChannel!=="MINI_APP")) throw unavailable();
    const op=externalId ? "retrievePayment" : "findByReference";
    const {provider,context}=await prisma.$transaction(async db=>{
      await fence(db,false);
      const pin=await this.binding(db,accountId,configVersion,policyVersion,salesChannel);
      if (!pin || pin.account.provider!==payment.provider || pin.account.lifecycle==="SUSPENDED" ||
          pin.account.lifecycle==="UNCONFIGURED") throw unavailable();
      const current=await this.binding(db,accountId,pin.account.configVersion,policyVersion,salesChannel);
      if (!current?.config.verified.includes(op)) throw unavailable();
      const {keyVersion,secretRef}=current.context;
      return {provider:pin.provider,context:Object.freeze({...pin.context,keyVersion,secretRef})};
    });
    return invoke(provider,context,op,externalId ?? merchantReference);
  }

  async continuation(payment:Payment) {
    if (!payment.accountId || !payment.configVersion || payment.salesChannel!=="WEB") return null;
    const pinned=await this.binding(prisma,payment.accountId,payment.configVersion,payment.policyVersion??0,"WEB");
    if (!pinned || !["ACTIVE","DRAINING"].includes(pinned.account.lifecycle)) return null;
    const current=pinned.account.configVersion===payment.configVersion ? pinned :
      await this.binding(prisma,payment.accountId,pinned.account.configVersion,0,"WEB");
    if (!current?.config.continueExisting || !current.config.sales.includes("WEB") ||
        !current.config.verified.includes("createPayment")) return null;
    return pinned.config.origins.filter(origin=>current.config.origins.includes(origin));
  }
}

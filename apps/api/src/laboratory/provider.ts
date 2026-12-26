import {createHmac,timingSafeEqual} from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Pool,PoolClient } from "pg";
import {sha256} from "../lib/crypto";
import {AppError} from "../lib/errors";
import {ProviderError,type PinnedContext,type Provider,type RefundResult} from "../modules/payments/contract";
import {observationSchema,type Observation} from "../modules/payments/provider";

export type Fault="none"|"reject"|"before"|"after"|"lost"|"offline";
type Reply={externalPaymentId:string;action:{type:"WAIT"}|{type:"PAYMENT_INSTRUCTIONS";reference:string}};
export class Laboratory {
  fault:Fault="none";
  beforeReply?:()=>Promise<void>;
  constructor(readonly sql:Pool,readonly run:string,private readonly key:string) {}
  async transaction<T>(work:(c:PoolClient)=>Promise<T>) {
    const c=await this.sql.connect();
    try {
      await c.query("BEGIN");
      const value=await work(c);
      await c.query("COMMIT");
      return value;
    } catch (err) {await c.query("ROLLBACK");throw err;}
    finally {c.release();}
  }
  async log(kind:string,merchant:string,detail:string,c:PoolClient|Pool=this.sql) {
    await c.query("INSERT INTO journal(run,kind,merchant,detail) VALUES($1,$2,$3,$4)",[this.run,kind,merchant,detail]);
  }
  async advance(ms:number) {
    if (!Number.isSafeInteger(ms)||ms<0) throw new Error("Invalid virtual interval");
    await this.sql.query("UPDATE scenario SET virtual_now=virtual_now+$2*interval '1 ms' WHERE id=$1",[this.run,ms]);
  }
  private async next(c:PoolClient) {
    const {rows:[step]}=await c.query(`UPDATE scenario SET seq=seq+1,
      stream=(stream*1664525+1013904223)%4294967296 WHERE id=$1 RETURNING seq,stream,virtual_now,mode,closed`,[this.run]);
    if (!step) throw new Error("Missing provider snapshot");
    return step;
  }
  async emit(merchant:string,o:Observation,delay=0) {
    return this.transaction(async c=>{
      const step=await this.next(c);
      return this.persist(c,merchant,o,step.seq,delay);
    });
  }
  private async persist(c:PoolClient,merchant:string,o:Observation,n:number,delay:number) {
    const body=observationSchema.parse(o);
    await c.query("INSERT INTO event(run_d,seq,merchant,invoice,body) VALUES($1,$2,$3,$4,$5)",
      [this.run,n,merchant,o.externalPaymentId,body]);
    await c.query("INSERT INTO delivery(run_d,seq,due) SELECT id,$2,virtual_now+$3*interval '1 ms' FROM scenario WHERE id=$1",
      [this.run,n,delay]);
    return n;
  }
  private async post<T>(ctx:PinnedContext,ref:string,input:unknown,apply:(c:PoolClient,seq:number,stream:string,now:Date)=>Promise<{invoice:string;reply:T}>) {
    const {merchant}=ctx;
    const fault=this.fault;
    const {rows:[scenario]}=await this.sql.query("SELECT mode,closed FROM scenario WHERE id=$1",[this.run]);
    if (!scenario || scenario.closed || (fault!=="none" && scenario.mode!=="chaos") ||
      (ctx.api.createPayment==="2" && scenario.mode!=="compatibility")) throw new ProviderError("REJECTED","NONE");
    await this.log("POST",merchant,fault);
    if (fault==="before"||fault==="offline") throw new ProviderError("TRANSIENT");
    if (fault==="reject") throw new ProviderError("REJECTED","NONE");
    const digest=sha256(JSON.stringify(input));
    const reply=await this.transaction(async c=>{
      const step=await this.next(c);
      if(step.closed) throw new Error("Provider dispatch fence");
      const old=(await c.query("SELECT * FROM operation WHERE run=$1 AND merchant=$2 AND ref=$3",[this.run,merchant,ref])).rows[0];
      if (old) {
        if (old.digest!==digest) throw new ProviderError("CONFLICT");
        return old.reply as T;
      }
      const r=await apply(c,step.seq,step.stream,step.virtual_now);
      await c.query("INSERT INTO operation VALUES($1,$2,$3,$4,$5,$6)",[this.run,merchant,ref,digest,r.reply,r.invoice]);
      await this.log("ACCEPTED",merchant,String(step.seq),c);
      return r.reply;
    });
    await this.beforeReply?.();
    if (fault==="after"||fault==="lost") throw new ProviderError(fault==="lost"?"MALFORMED":"TRANSIENT");
    return reply;
  }
  private async read(ctx:PinnedContext,externalId:string) {
    if (this.fault==="offline") throw new ProviderError("TRANSIENT");
    const {rows}=await this.sql.query("SELECT body FROM event WHERE run_d=$1 AND merchant=$2 AND invoice=$3 ORDER BY seq DESC LIMIT 1",
      [this.run,ctx.merchant,externalId]);
    return rows[0]?observationSchema.parse(rows[0].body):null;
  }
  private async response(ctx:PinnedContext,ref:string) {
    const {rows}=await this.sql.query("SELECT * FROM operation WHERE run=$1 AND merchant=$2 AND ref=$3",[this.run,ctx.merchant,ref]);
    return rows[0];
  }
  sign(merchant:string,bytes:Buffer) {
    return createHmac("sha256",this.key).update(this.run+"|"+merchant+"|").update(bytes).digest("hex");
  }
  adapter():Provider {
    const refund:NonNullable<Provider["ports"]["refundFull"]>=(ctx,input)=>
      this.post<RefundResult>(ctx,input.operationKey,input,async(c,n,stream,now)=>{
        const invoice=input.externalId;
        const original=(await c.query(`SELECT body FROM event WHERE run_d=$1 AND merchant=$2 AND invoice=$3
          AND body#>>'{movement,kind}'='CAPTURE' ORDER BY seq LIMIT 1`,[this.run,ctx.merchant,invoice])).rows[0]?.body;
        if (!original) throw new ProviderError("CONFLICT");
        const observation:Observation={...original,movement:{...original.movement,key:"refund-"+stream,kind:"REFUND",
          originalMovementKey:original.movement.key,refundReference:input.refundReference,providerRefundId:"r-"+n,
          providerTime:now.toISOString(),amountMinor:input.amount.minor}};
        await this.persist(c,ctx.merchant,observation,n,0);
        return {invoice,reply:{status:"OBSERVED",observation}};
      });
    return {
      descriptor:{providerId:"MZT_LAB",adapterVersion:"1",schemaVersion:1,methods:["CARD","SBP"],assets:["RUB"],
        actions:["WAIT","PAYMENT_INSTRUCTIONS"],origins:[],contracts:{createPayment:["1","2"],verifyIncoming:["1"],retrievePayment:["1"],
          findByReference:["1"],refundFull:["1"],refundPartial:["1"],retrieveRefund:["1"],listStatement:["1"]}},
      ports:{
        createPayment:(ctx,input)=>this.post<Reply>(ctx,"invoice:"+input.reference,input,async(c,n,stream)=>{
          const invoice="inv-"+stream;
          await this.persist(c,ctx.merchant,{externalPaymentId:invoice,merchantReference:input.reference,
            status:"AWAITING_CUSTOMER",movement:null},n,0);
          return {invoice,reply:{externalPaymentId:invoice,action:ctx.api.createPayment==="2"?{type:"PAYMENT_INSTRUCTIONS",reference:invoice}:{type:"WAIT"}}};
        }),
        retrievePayment:(ctx,id)=>this.read(ctx,id),
        findByReference:async(ctx,ref)=>{
          const old=await this.response(ctx,"invoice:"+ref);
          return old?this.read(ctx,old.invoice):null;
        },
        refundFull:refund,refundPartial:refund,
        retrieveRefund:async(ctx,ref)=>(await this.response(ctx,"refund:"+ref))?.reply??null,
        verifyIncoming:async(ctx,{headers,bytes})=>{
          const sig=headers["x-lab-auth"];
          if (typeof sig!=="string" || !/^[a-f0-9]{64}$/.test(sig) ||
            !timingSafeEqual(Buffer.from(this.sign(ctx.merchant,bytes)),Buffer.from(sig))) throw new AppError(401,"UNAUTHENTICATED");
          const value=JSON.parse(bytes.toString());
          return {eventKey:value.key,observation:observationSchema.parse(value.observation)};
        },
        listStatement:async(ctx,{from,to,cursor})=>{
          const {rows}=await this.sql.query(`SELECT seq,body FROM event WHERE run_d=$1 AND merchant=$2 AND created>=$3
            AND created<$4 AND seq>$5 ORDER BY seq LIMIT 4`,[this.run,ctx.merchant,from,to,cursor??"0"]);
          const entries=rows.slice(0,3);
          return {rows:entries.map(r=>observationSchema.parse(r.body)),...rows.length>3?
            {cursor:String(entries.at(-1).seq)}:{completeTo:to,finalTo:to}};
        },
      },
    };
  }

  async deliver(app:FastifyInstance,account:{id:string;merchant:string;configVersion:number},barrier:"normal"|"before"|"after"="normal") {
    const {rows:[d]}=await this.sql.query(`WITH next AS (
      SELECT x.seq,e.body FROM delivery x JOIN event e USING(run_d,seq) JOIN scenario s ON s.id=x.run_d
      WHERE x.run_d=$1 AND e.merchant=$2 AND NOT done AND due<=virtual_now AND coalesce(leased,'-infinity')<=clock_timestamp()
      ORDER BY due,x.seq LIMIT 1 FOR UPDATE OF x SKIP LOCKED)
      UPDATE delivery x SET generation=generation+1,leased=clock_timestamp()+interval '2 seconds'
      FROM next WHERE x.run_d=$1 AND x.seq=next.seq RETURNING x.seq,x.generation,next.body`,[this.run,account.merchant]);
    if (!d) return false;
    await this.log("DELIVER",account.merchant,d.seq+":"+barrier);
    if (barrier==="before") return true;
    const payload=Buffer.from(JSON.stringify({key:"lab:"+d.seq,observation:d.body}));
    const response=await app.inject({method:"POST",url:"/webhooks/financial/"+account.id+"/"+account.configVersion,
      headers:{"content-type":"application/json","x-lab-auth":this.sign(account.merchant,payload)},payload});
    if (response.statusCode!==200) throw new Error("Delivery HTTP "+response.statusCode);
    if (barrier==="after") return true;
    await this.sql.query("UPDATE delivery SET done=true WHERE run_d=$1 AND seq=$2 AND generation=$3 AND leased>clock_timestamp()",
      [this.run,d.seq,d.generation]);
    return true;
  }
}

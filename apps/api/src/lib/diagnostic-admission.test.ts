import Fastify from "fastify";
import rateLimit from "@fastify/rate-limit";
import { expect, it } from "vitest";
import { createDiagnosticAdmission, diagnosticProfile } from "./diagnostic-admission";
import { registerErrorHandler } from "./error-handler";

async function fixture(work: () => Promise<boolean> = async () => true) {
  let time = 0;
  const admission = createDiagnosticAdmission(() => time);
  const app = Fastify({logger:false,trustProxy:["192.0.2.250"]});
  registerErrorHandler(app);
  await app.register(rateLimit,{global:true,max:2,timeWindow:"1 minute"});
  app.get("/ordinary",async()=>({ok:true}));
  for (const prefix of ["","/api"]) {
    const config=()=>({config:{rateLimit:false as const,diagnosticAdmission:diagnosticProfile}});
    app.get(prefix+"/health",config(),async(req,reply)=>{
      admission.admit("health",req,reply);return {status:"ok"};
    });
    app.get(prefix+"/ready",config(),async(req,reply)=>{
      const ready=await admission.ready(req,reply,work);
      return reply.code(ready?200:503).send({status:ready?"ready":"unavailable"});
    });
  }
  const get=(url:string,remoteAddress="192.0.2.1",method:"GET"|"HEAD"="GET",forwarded?:string)=>
    app.inject({url,method,remoteAddress,headers:forwarded?{"x-forwarded-for":forwarded}:{}});
  return {app,get,advance:(ms:number)=>{time+=ms;}};
}

it("isolates probes from ordinary quota, shares GET/HEAD and aliases, and refills", async()=>{
  const {app,get,advance}=await fixture();
  try {
    expect((await get("/ordinary")).statusCode).toBe(200);
    expect((await get("/ordinary")).statusCode).toBe(200);
    expect((await get("/ordinary")).statusCode).toBe(429);
    for(let i=0;i<12;i++)expect((await get(i%2?"/health":"/api/health","192.0.2.1",i%2?"HEAD":"GET")).statusCode).toBe(200);
    const denied=await get("/api/health");
    expect(denied.statusCode).toBe(429);
    expect(denied.json()).toEqual({error:{code:"RATE_LIMIT_EXCEEDED"}});
    expect(denied.headers["retry-after"]).toBe("1");
    expect((await get("/health","192.0.2.2")).statusCode).toBe(200);
    expect((await get("/api/ready")).statusCode).toBe(200);
    advance(1000);
    expect((await get("/health")).statusCode).toBe(200);
    expect((await get("/ordinary")).statusCode).toBe(429);
  } finally {await app.close();}
});

it("bounds external aggregate while direct local probe allowance cannot be spent by forwarding",async()=>{
  const {app,get}=await fixture();
  try {
    for(let i=1;i<=24;i++)expect((await get("/api/health","198.51.100."+i)).statusCode).toBe(200);
    expect((await get("/api/health","198.51.100.25")).statusCode).toBe(429);
    // The trusted remote proxy must NOT gain the local reservation even if it
    // forwards loopback; untrusted headers are not used as identities either.
    expect((await get("/health","192.0.2.250","GET","127.0.0.1")).statusCode).toBe(429);
    expect((await get("/health","192.0.2.2","GET","127.0.0.1")).statusCode).toBe(429);
    for(let i=0;i<20;i++)expect((await get("/health","127.0.0.1")).statusCode).toBe(200);
    expect((await get("/health","127.0.0.1")).statusCode).toBe(429);
    expect((await get("/ready","127.0.0.1")).statusCode).toBe(200);
  }finally{await app.close();}
});

it("refuses queued readiness work, reserves local lane and releases on actual settlement",async()=>{
  let entered!:()=>void, release!:()=>void, starts=0;
  const firstEntered=new Promise<void>(resolve=>{entered=resolve;});
  const held=new Promise<void>(resolve=>{release=resolve;});
  const {app,get}=await fixture(async()=>{
    starts++;
    if(starts===1){entered();await held;return true;}
    return starts!==3; // third actual call is a truthful not-ready response
  });
  const first=get("/ready");
  try{
    await firstEntered;
    const refused=await get("/api/ready","192.0.2.2");
    expect(refused.statusCode).toBe(503);
    expect(refused.json()).toEqual({error:{code:"ADMISSION_CAPACITY"}});
    expect(refused.headers["retry-after"]).toBe("1");
    expect(starts).toBe(1);
    expect((await get("/ready","127.0.0.1")).statusCode).toBe(200);
    expect(starts).toBe(2);
    release();
    expect((await first).statusCode).toBe(200);
    const unhealthy=await get("/ready","192.0.2.2");
    expect(unhealthy.statusCode).toBe(503);
    expect(unhealthy.json()).toEqual({status:"unavailable"});
    expect((await get("/ready","192.0.2.2")).statusCode).toBe(200);
  }finally{release();await first.catch(()=>undefined);await app.close();}
});

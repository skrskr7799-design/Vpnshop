import Fastify from "fastify";
import rateLimit from "@fastify/rate-limit";
import { expect, it } from "vitest";
import { buildApp } from "../app";
import { buildAdminApp } from "../modules/admin/admin-app";
import { createEnrolledAdmin } from "../modules/admin/admin.test-helpers";
import { createSession, revokeAllUserSessions } from "../modules/auth/session.service";
import { routeInventory } from "../research/route-inventory";
import { frozenPolicies, registeredPolicy } from "../research/policy-registry";
import { identityReadPilot } from "../research/identity-read-pilot";
import { checkTestDatabase, resetDatabase } from "./db";
import { createUser } from "./factories";

it("RLP-01B exact declaration registry detects route and policy drift", async () => {
  await checkTestDatabase();
  const publicInventory=routeInventory("public"),adminInventory=routeInventory("admin");
  const web=await buildApp({researchRouteObserver:publicInventory.observe});
  const admin=await buildAdminApp({panel:{getMetadata:async()=>({version:"3.4.9"})},logger:false,
    allowedCidrs:["192.0.2.0/24"],researchRouteObserver:adminInventory.observe});
  try {
    await web.ready();await admin.ready();
    expect(publicInventory.list()).toEqual(frozenPolicies("public"));
    expect(adminInventory.list()).toEqual(frozenPolicies("admin"));
    expect(registeredPolicy("public","GET","/api/orders/untrusted-id")).toBeUndefined();
    expect(registeredPolicy("public","POST","/webhooks/platega/:account")?.operation).toBe("provider-ingress");
  } finally {await web.close();await admin.close();}
});

it("RLP-01B characterizes legacy generated HEAD and aliases without invoking external services", async () => {
  const app=Fastify({logger:false});
  await app.register(rateLimit,{global:true,max:20,timeWindow:"1 minute"});
  const config=()=>({config:{rateLimit:{max:2,timeWindow:"1 minute"}}});
  let handled=0;
  const handler=()=>{handled++;return {ok:true};};
  app.get("/limited",config(),handler);
  app.get("/alias",config(),handler);
  try {
    const req=(url:string,method:"GET"|"HEAD"="GET")=>app.inject({url,method,remoteAddress:"192.0.2.1"});
    const first=await req("/limited"),second=await req("/limited"),denied=await req("/limited");
    expect([first.statusCode,second.statusCode,denied.statusCode]).toEqual([200,200,429]);
    const head=await req("/limited","HEAD"),alias=await req("/alias");
    expect([200,429]).toContain(head.statusCode);
    expect(alias.statusCode).toBe(200);
    const n=head.statusCode===200?4:3;
    expect(handled).toBe(n);
    console.log("RLP01B "+JSON.stringify({kind:"legacy-alias",head:head.statusCode,alias:alias.statusCode,handled}));
  } finally {await app.close();}
});

it("RLP-01B matched real public identity route preserves other actors during asymmetric offered bursts", async () => {
  await resetDatabase();
  const users=await Promise.all(Array.from({length:20},()=>createUser()));
  const tokens:string[]=[];
  for(const user of users)tokens.push((await createSession(user,{})).accessToken);
  const second=(await createSession(users[0]!,{})).accessToken;
  const shared="192.0.2.1";
  const baseline=await buildApp();
  const pilot=identityReadPilot("public",()=>0);
  const candidate=await buildApp({researchRouteObserver:pilot.observe,researchAdmissionClock:()=>0});
  const read=(app:typeof baseline,token:string,method:"GET"|"HEAD"="GET",remoteAddress=shared)=>
    app.inject({url:"/api/auth/me",method,remoteAddress,cookies:{vpn_at:token},
      headers:{"x-user-id":users[19]!.id,"x-forwarded-for":"198.51.100.1"}});
  async function workload(app:typeof baseline) {
    let noisy=0,others=0,zero=0;
    for(let i=0;i<60;i++){
      const res=await read(app,i%2?second:tokens[0]!);
      expect([200,429]).toContain(res.statusCode);
      if(res.statusCode===200)noisy++;
    }
    for(const token of tokens.slice(1)){
      let admitted=0;
      for(let i=0;i<14;i++){
        const res=await read(app,token);
        expect([200,429]).toContain(res.statusCode);
        if(res.statusCode===200)admitted++;
      }
      others+=admitted;if(!admitted)zero++;
    }
    return {noisy,others,zero};
  }
  try {
    const old=await workload(baseline),next=await workload(candidate);
    expect(old).toEqual({noisy:60,others:60,zero:14});
    expect(next).toEqual({noisy:14,others:266,zero:0});
    expect(pilot.stats).toEqual({sourceDenied:0,actorDenied:46,actorAdmitted:280});
    const moved=await read(candidate,second,"HEAD","192.0.2.2");
    expect(moved.statusCode).toBe(429);
    expect(Number(moved.headers["retry-after"])).toBeGreaterThan(0);
    const invalid=await read(candidate,"invalid");
    expect(invalid.statusCode).toBe(401);
    expect(pilot.actors.size).toBe(20);
    await revokeAllUserSessions(users[0]!.id);
    expect((await read(candidate,tokens[0]!)).statusCode).toBe(401);
    expect(pilot.stats.actorDenied).toBe(47);
    // RLP-05C: diagnostics have a separate bounded policy, not an exemption.
    for(let n=0;n<12;n++)expect((await candidate.inject({url:"/api/health",remoteAddress:shared})).statusCode).toBe(200);
    const denied=await candidate.inject({url:"/api/health",remoteAddress:shared});
    expect(denied.statusCode).toBe(429);
    expect(denied.json()).toEqual({error:{code:"RATE_LIMIT_EXCEEDED"}});
    console.log("RLP01B "+JSON.stringify({kind:"asymmetric",offered:326,baseline:old,candidate:next}));
  } finally {await baseline.close();await candidate.close();}
},120_000);

it("RLP-01B real admin pilot retains IP/session guard and shares HEAD/GET source and actor budgets",async()=>{
  await resetDatabase();
  const owner=await createEnrolledAdmin("rlp01b-owner@example.invalid","OWNER");
  const pilot=identityReadPilot("admin",()=>0,2,4);
  const app=await buildAdminApp({panel:{getMetadata:async()=>({version:"3.4.9"})},logger:false,
    allowedCidrs:["192.0.2.0/24"],researchRouteObserver:pilot.observe});
  const req=(method:"GET"|"HEAD"="GET",remoteAddress="192.0.2.1",token=owner.sessionToken)=>
    app.inject({url:"/api/me",method,remoteAddress,cookies:{vpn_admin:token},headers:{"x-forwarded-for":"192.0.2.1"}});
  try{
    expect((await req("GET","198.51.100.1")).statusCode).toBe(404);
    expect((await req("GET","192.0.2.1","invalid")).statusCode).toBe(401);
    expect(pilot.actors.size).toBe(0);
    expect((await req()).statusCode).toBe(200);
    expect((await req("HEAD")).statusCode).toBe(200);
    expect((await req()).statusCode).toBe(429);
    expect(pilot.stats.actorDenied).toBe(1);
    expect((await req()).statusCode).toBe(429);
    expect(pilot.stats.sourceDenied).toBe(1);
    expect((await req("GET","192.0.2.2")).statusCode).toBe(429);
    expect(pilot.stats.actorDenied).toBe(2);
  }finally{await app.close();}
});

it("RLP-01B pilot exposes capacity exhaustion distinctly from quota and recovers after refill", async () => {
  await resetDatabase();
  const token=(await createSession(await createUser(),{})).accessToken;
  let now=0;
  const pilot=identityReadPilot("public",()=>now,2,1);
  const app=await buildApp({researchRouteObserver:pilot.observe});
  const read=(i:number)=>app.inject({url:"/api/auth/me",remoteAddress:"198.51.100."+i,cookies:{vpn_at:token}});
  try {
    // Fill only the isolated source-key store, without production traffic.
    for(let i=1;i<=64;i++)expect((await read(i)).statusCode).toBe(i<=2?200:429);
    expect(pilot.source.size).toBe(64);
    const blocked=await read(65);
    expect(blocked.statusCode).toBe(503);
    expect(blocked.json()).toEqual({error:{code:"ADMISSION_CAPACITY"}});
    expect(blocked.headers["retry-after"]).toBe("1");
    expect(pilot.source.size).toBe(64);
    const quota=await read(1);
    expect(quota.statusCode).toBe(429);
    expect(quota.json()).toEqual({error:{code:"RATE_LIMIT_EXCEEDED"}});
    expect(quota.headers["retry-after"]).toBe("1");
    now=60_000;
    expect((await read(65)).statusCode).toBe(200);
    expect(pilot.source.size).toBe(64);
  } finally {await app.close();}
});

it("RLP-05C actual admin root/API aliases share bounded diagnostics and keep the CIDR guard", async()=>{
  await checkTestDatabase();
  const app=await buildAdminApp({panel:{getMetadata:async()=>({version:"3.4.9"})},logger:false,allowedCidrs:["192.0.2.0/24"],researchAdmissionClock:()=>0});
  const get=(url:string,remoteAddress="192.0.2.1",method:"GET"|"HEAD"="GET")=>app.inject({url,remoteAddress,method});
  try{
    for(let i=0;i<12;i++)expect((await get(i%2?"/api/health":"/health","192.0.2.1",i%2?"HEAD":"GET")).statusCode).toBe(200);
    expect((await get("/health")).statusCode).toBe(429);
    expect((await get("/api/health")).statusCode).toBe(429);
    expect((await get("/api/health","198.51.100.1")).statusCode).toBe(404);
    expect((await get("/health","127.0.0.1")).statusCode).toBe(200);
    expect((await get("/api/config")).statusCode).toBe(200);
  }finally{await app.close();}
});

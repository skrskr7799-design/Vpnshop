import { expect, it } from "vitest";
import type { FastifyInstance, RouteOptions } from "fastify";
import { buildApp } from "../app";
import { env } from "../config/env";
import { buildAdminApp } from "../modules/admin/admin-app";
import { createEnrolledAdmin } from "../modules/admin/admin.test-helpers";
import { createSession, revokeAllUserSessions } from "../modules/auth/session.service";
import { resetDatabase } from "./db";
import { createUser } from "./factories";

async function enabled<T>(build:()=>Promise<T>):Promise<T>{
  const previous=env.READ_ADMISSION_MODE;
  env.READ_ADMISSION_MODE="verified-read-v1";
  try{return await build();}
  finally{env.READ_ADMISSION_MODE=previous;}
}
const read=(app:FastifyInstance,token:string,url="/api/auth/me",method:"GET"|"HEAD"="GET",remoteAddress="192.0.2.1")=>
  app.inject({url,method,remoteAddress,cookies:{vpn_at:token}});

it("RLP-03B real configured read scope gives independent accounts shared per-actor budgets across routes and sessions",async()=>{
  await resetDatabase();
  const users: Awaited<ReturnType<typeof createUser>>[]=[];
  for(let i=0;i<20;i++)users.push(await createUser());
  const tokens:string[]=[];
  for(const user of users)tokens.push((await createSession(user,{})).accessToken);
  const extra=(await createSession(users[0]!,{})).accessToken;
  let now=0;
  const app=await enabled(()=>buildApp({researchAdmissionClock:()=>now}));
  try{
    let noisy=0,others=0;
    for(let i=0;i<60;i++){
      const response=await read(app,i%2?extra:tokens[0]!,i%2?"/api/me/notices/unread":"/api/auth/me");
      expect(response.statusCode).toBe(i<30?200:429);
      if(response.statusCode===200)noisy++;
      else expect(response.json()).toEqual({error:{code:"RATE_LIMIT_EXCEEDED"}});
    }
    for(const token of tokens.slice(1))for(let i=0;i<14;i++){
      expect((await read(app,token,i%2?"/api/me/notices/unread":"/api/auth/me")).statusCode).toBe(200);others++;
    }
    const moved=await read(app,extra,"/api/auth/me","HEAD","192.0.2.2");
    expect(moved.statusCode).toBe(429);
    expect(moved.headers["retry-after"]).toBe("1");
    expect((await read(app,"invalid")).statusCode).toBe(401);
    // Legacy routes still have their own existing limiter, not an exemption.
    for(let i=0;i<120;i++)expect((await app.inject({url:"/api/health",remoteAddress:"192.0.2.1"})).statusCode).toBe(200);
    expect((await app.inject({url:"/api/health",remoteAddress:"192.0.2.1"})).statusCode).toBe(429);
    now=1000;
    expect((await read(app,extra)).statusCode).toBe(200);
    await revokeAllUserSessions(users[0]!.id);
    expect((await read(app,extra)).statusCode).toBe(401);
    console.log("RLP03B "+JSON.stringify({kind:"verified-reads",noisy,others,zeroOtherActors:0}));
  }finally{await app.close();}
},120000);

it("RLP-03B configured handler capacity rejects before underlying work and preserves health and recovery",async()=>{
  await resetDatabase();
  const token=(await createSession(await createUser(),{})).accessToken;
  let release!:()=>void;
  const barrier=new Promise<void>(resolve=>{release=resolve;});
  let entered=0;
  function hold(route:RouteOptions){
    if(route.url!=="/api/auth/me"||route.method!=="GET")return;
    const original=route.handler;
    route.handler=async function(req,reply){
      entered++;
      await barrier;
      return original.call(this,req,reply);
    };
  }
  const app=await enabled(()=>buildApp({researchRouteObserver:hold,researchAdmissionClock:()=>0}));
  const jobs:Promise<number>[]=[];
  try{
    for(let i=0;i<8;i++)jobs.push(read(app,token).then(res=>res.statusCode));
    for(let i=0;i<500&&entered<8;i++)await new Promise(resolve=>setTimeout(resolve,20));
    expect(entered).toBe(8);
    const refused=await read(app,token);
    expect(refused.statusCode).toBe(503);
    expect(refused.json()).toEqual({error:{code:"ADMISSION_CAPACITY"}});
    expect(refused.headers["retry-after"]).toBe("1");
    expect(entered).toBe(8);
    expect((await app.inject({url:"/api/health",remoteAddress:"192.0.2.1"})).statusCode).toBe(200);
    release();
    expect(await Promise.all(jobs)).toEqual(Array(8).fill(200));
    expect((await read(app,token)).statusCode).toBe(200);
  }finally{release();await Promise.allSettled(jobs);await app.close();}
},120000);

it("RLP-03B configured admin keeps the network guard and live staff authorization",async()=>{
  await resetDatabase();
  const owner=await createEnrolledAdmin("rlp03b-owner@example.invalid","OWNER");
  const app=await enabled(()=>buildAdminApp({panel:{getMetadata:async()=>({version:"3.4.9"})},logger:false,
    allowedCidrs:["192.0.2.0/24"],researchAdmissionClock:()=>0}));
  const get=(url:string,remoteAddress="192.0.2.1",token=owner.sessionToken,method:"GET"|"HEAD"="GET")=>
    app.inject({url,method,remoteAddress,cookies:{vpn_admin:token}});
  try{
    expect((await get("/api/me","198.51.100.1")).statusCode).toBe(404);
    expect((await get("/api/me","192.0.2.1","invalid")).statusCode).toBe(401);
    for(let i=0;i<60;i++)expect((await get(i%2?"/api/users":"/api/me")).statusCode).toBe(200);
    expect((await get("/api/me","192.0.2.2",owner.sessionToken,"HEAD")).statusCode).toBe(429);
    expect((await get("/health")).statusCode).toBe(200);
  }finally{await app.close();}
},120000);

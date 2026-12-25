import { performance } from "node:perf_hooks";
import { expect, it } from "vitest";
import { buildApp } from "../app";
import { createSession } from "../modules/auth/session.service";
import { hashPassword, verifyPassword, verifyAgainstDummy } from "../modules/auth/password";
import { ResourceLane } from "../research/resource-lane";
import { resetDatabase } from "./db";
import { createUser } from "./factories";

const round=(n:number)=>Math.round(n*1000)/1000;
const p99=(values:number[])=>round([...values].sort((a,b)=>a-b)[Math.ceil(values.length*.99)-1]!);

it("RLP-02 real native work has finite admission while authenticated reads and health remain available",async()=>{
  await resetDatabase();
  const token=(await createSession(await createUser(),{})).accessToken;
  const app=await buildApp();
  const gate=new ResourceLane({active:2,waiting:2,waitMs:10000});
  const plain="isolated-rlp02-password";
  let release!:()=>void;
  const barrier=new Promise<void>(resolve=>{release=resolve;});
  const jobs: ReturnType<typeof gate.run<boolean>>[]=[];
  let nativeStarts=0;
  try{
    const hash=await hashPassword(plain);
    await verifyAgainstDummy(plain);
    for(let i=0;i<8;i++)jobs.push(gate.run(async()=>{
      await barrier;
      nativeStarts++;
      if(i%2){await verifyAgainstDummy(plain);return true;}
      return verifyPassword(hash,plain);
    }));
    expect(gate.snapshot()).toMatchObject({active:2,waiting:2,refusals:{full:4}});
    expect(nativeStarts).toBe(0);
    const read=await app.inject({url:"/api/auth/me",remoteAddress:"192.0.2.1",cookies:{vpn_at:token}});
    const probe=await app.inject({url:"/api/health",remoteAddress:"192.0.2.1"});
    expect([read.statusCode,probe.statusCode]).toEqual([200,200]);
    release();
    const results=await Promise.all(jobs);
    expect(results.filter(r=>r.admitted)).toEqual(Array.from({length:4},()=>({admitted:true,value:true})));
    expect(results.filter(r=>!r.admitted)).toEqual(Array.from({length:4},()=>({admitted:false,reason:"full"})));
    expect(nativeStarts).toBe(4);
    expect(gate.snapshot()).toMatchObject({active:0,waiting:0,started:4,completed:4,peakActive:2,peakWaiting:2});
    expect(await gate.run(()=>verifyPassword(hash,plain))).toEqual({admitted:true,value:true});
    console.log("RLP02 "+JSON.stringify({kind:"saturation",offered:8,admitted:4,refused:4,nativeStarts:4,read:200,probe:200}));
  }finally{release();gate.close();await Promise.allSettled(jobs);await app.close();}
},120000);

it("RLP-02 measures matched read/native overlap for experimental one and two slot lanes",async()=>{
  await resetDatabase();
  const tokens:string[]=[];
  for(let i=0;i<8;i++)tokens.push((await createSession(await createUser(),{})).accessToken);
  const plain="isolated-rlp02-overlap",hash=await hashPassword(plain);
  expect(await verifyPassword(hash,plain)).toBe(true);
  await verifyAgainstDummy(plain);
  // Width zero is the direct native baseline with eight submitted workers,
  // not a zero-work case. Each trial completes the same 64 native operations.
  for(const [repeat,widths] of [[1,[0,1,2]],[2,[2,1,0]]] as const){
    for(const width of widths){
      const app=await buildApp();
      const gate=width?new ResourceLane({active:width,waiting:8,waitMs:10000}):null;
      const samples:number[]=[], nativeSamples:number[]=[];
      const native=async(i:number)=>{
        if(i%2)await verifyAgainstDummy(plain);
        else expect(await verifyPassword(hash,plain)).toBe(true);
      };
      const read=(i:number)=>app.inject({url:"/api/auth/me",remoteAddress:"198.51.100."+(i%8+1),
        cookies:{vpn_at:tokens[i%8]!}});
      try{
        for(let i=0;i<8;i++)expect((await read(i)).statusCode).toBe(200);
        let readNext=0,nativeNext=0;
        const cpu=process.cpuUsage(),initialRss=process.memoryUsage().rss;
        const start=performance.now();
        const reads=Promise.all(Array.from({length:8},async()=>{
          for(;;){
            const i=readNext++;if(i>=240)return;
            const at=performance.now();
            expect((await read(i)).statusCode).toBe(200);
            samples.push(performance.now()-at);
          }
        }));
        const hashes=Promise.all(Array.from({length:8},async()=>{
          for(;;){
            const i=nativeNext++;if(i>=64)return;
            const at=performance.now();
            if(gate)expect(await gate.run(()=>native(i))).toEqual({admitted:true,value:undefined});
            else await native(i);
            nativeSamples.push(performance.now()-at);
          }
        }));
        // Observe both groups to completion even when one fails.
        const outcomes=await Promise.allSettled([reads,hashes]);
        for(const outcome of outcomes)if(outcome.status==="rejected")throw outcome.reason;
        expect(samples).toHaveLength(240);expect(nativeSamples).toHaveLength(64);
        if(gate)expect(gate.snapshot()).toMatchObject({active:0,waiting:0,started:64,completed:64,peakActive:width,
          refusals:{full:0,expired:0,cancelled:0,closed:0}});
        const used=process.cpuUsage(cpu);
        console.log("RLP02 "+JSON.stringify({kind:"matched-overlap",repeat,width,readCount:240,nativeCount:64,
          readP99Ms:p99(samples),nativeP99Ms:p99(nativeSamples),elapsedMs:round(performance.now()-start),
          cpuMs:round((used.user+used.system)/1000),initialRss,finalRss:process.memoryUsage().rss,
          lane:gate?.snapshot()??null}));
      }finally{gate?.close();await app.close();}
    }
  }
},120000);

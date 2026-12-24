// Real start/wait loop. Synthetic inactive targets and in-process Fastify readiness probes.
const assert = require("node:assert/strict");
assert.match(process.env.DATABASE_URL, /^postgresql:\/\/postgres:[a-f0-9]{48}@127\.0\.0\.1:\d+\/postgres$/);
const { readFileSync } = require("node:fs");
const { setTimeout: sleep } = require("node:timers/promises");
const { PrismaClient } = require("@prisma/client");
const db = new PrismaClient({ log: [{ emit:"event",level:"query" }] });
require.cache[require.resolve("./src/lib/prisma.ts")] = {loaded:true,exports:{prisma:db}};
const { createFulfillmentWorker } = require("./src/modules/fulfillment/fulfillment.worker.ts");
const { RemnawaveClient } = require("./src/modules/remnawave/remnawave.client.ts");
const { wakeWorker,wakePublication } = require("./src/lib/wake.ts");
const app = require("fastify")();
// Preserve the historical RM-01 synthetic 100 ms SQL sampling fixture, not
// production HTTP admission. Deployed probes use createHealthRoutes and are
// tested separately by RLP-05 under bounded request rates.
const { databaseReady }=require("./src/modules/health/health.routes.ts");
app.get("/api/ready",async (_req,reply)=>{
  const ready=await databaseReady();
  return reply.code(ready?200:503).send({status:ready?"ready":"unavailable"});
});
const full=process.env.PROFILE==="full", total=full?110:12;
const cuts = a=>[.5,.95,.99,1].map(q=>Math.round(a.slice().sort((x,y)=>x-y)[Math.ceil(q*a.length)-1]));
const startCpu=()=>process.cpuUsage();
const sec=u=>(u.user+u.system)/1e6;
const throttle=()=>Number(readFileSync("/sys/fs/cgroup/cpu.stat","utf8").match(/throttled_usec (\d+)/)?.[1]??0);
const claims=[], api=[], peaks=[];
let start,sql=0,wakes=0,scans=0,waiting=0;
const service=require("node:http").createServer(async(req,res)=>{
  assert.equal(req.method,"GET");
  claims.push(Date.now()-start);
  await sleep(claims.length===1?500:100);
  res.writeHead(404,{"Content-Type":"application/json"}).end('{"errorCode":"A063"}');
});
async function run(){
  await db.$queryRaw`SELECT 1 FROM rm01_disposable`;
  await app.ready();
  await new Promise(r=>service.listen(0,"127.0.0.1",r));
  const baseUrl="http://127.0.0.1:"+service.address().port;
  // This CJS probe instruments its own Prisma client. Use the same durable SQL
  // as the integrated ESM fixture and include every gate read in the SQL count.
  const cooldown=process.env.TAG==="candidate" ? require("./src/modules/remnawave/panel-cooldown.ts").panelCooldown(async ms=>{
    const [row]=await db.$queryRaw`SELECT public.mzt_panel_cooldown('lab',${BigInt(ms)}) AS remaining`;
    return Number(row.remaining);
  }) : undefined;
  const client=new RemnawaveClient({cooldown,baseUrl,token:"synthetic",strictErrors:true,timeoutMs:1500,readRetries:0});
  const worker=createFulfillmentWorker({scheduled:true,log:console,panel:{
    instance:"lab",origin:"https://lab.invalid",timeoutMs:1500,syncIntervalMs:3600000,
    findUser:name=>client.getUserByUsername(name),
  }});
  const owner=await db.user.create({data:{role:"OWNER"}});
  await db.staffCredential.create({data:{userId:owner.id,username:owner.id,passwordHash:"fixture"}});
  db.$on("query",e=>{
    sql++;
    if(e.query.includes("pg_notify")) wakes++;
    if(e.query.includes("AS boundary")) scans++;
  });
  let timer;
  try{
    worker.start();
    for(let i=0;!worker.status().ready&&i<150;i++)await sleep(20);
    assert.equal(worker.status().listener,"listening");
    let last=startCpu();
    const cpu=startCpu(),th=throttle();
    timer=setInterval(()=>{peaks.push(sec(process.cpuUsage(last)));last=startCpu()},1000);
    await db.$transaction(async tx=>{
      await tx.$executeRaw`UPDATE "FulfillmentJob" SET "nextAttemptAt"=now() WHERE id IN (SELECT id FROM "FulfillmentJob" ORDER BY id LIMIT ${total})`;
      await wakeWorker(tx);
      start=Date.now();
    });
    let created=false;
    for(;;){
      assert(Date.now()-start<60000);
      if(claims.length && !created){
        created=true;
        for(let i=0;i<12;i++)await db.$transaction(async tx=>{
          const plan=await tx.plan.create({data:{code:require("node:crypto").randomUUID(),name:"Synthetic",deviceLimit:3}});
          await tx.offerPublication.create({data:{planId:plan.id,planRevision:plan.revision,actorId:owner.id,name:plan.name,
            deviceLimit:3,durationMonths:1,currency:"RUB",amountMinor:15000,dueAt:new Date()}});
          await wakePublication(tx);
        });
      }
      const t=performance.now();
      assert.equal((await app.inject("/api/ready")).statusCode,200);
      api.push(performance.now()-t);
      const [row]=await db.$queryRaw`SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type='Lock'`;
      waiting+=row.n;
      if(claims.length===total && await db.fulfillmentJob.count({where:{completedAt:{gte:new Date(start-5)},status:"CONFIRMED"}})===total &&
         await db.offerPublication.count({where:{actorId:owner.id,status:"PUBLISHED"}})===12)break;
      await sleep(100);
    }
    const ms=Date.now()-start;
    const rows=await db.offerPublication.findMany({where:{actorId:owner.id}});
    assert.equal(claims.length,total);
    console.log(JSON.stringify({tag:process.env.TAG,round:process.env.ROUND,total,ms,sql,scans,wakes,waiting,
      first:claims[0],dispatch:cuts(claims),publication:cuts(rows.map(r=>r.finishedAt-r.dueAt)),api:cuts(api),
      cpu:sec(process.cpuUsage(cpu)),peak:Math.max(...peaks),throttledUs:throttle()-th,rss:process.memoryUsage().rss,
      pssKiB:+readFileSync("/proc/self/smaps_rollup","utf8").match(/^Pss:\s+(\d+)/m)[1]}));
  }finally{clearInterval(timer);await worker.stop()}
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{service.close();return Promise.all([app.close(),db.$disconnect()])});

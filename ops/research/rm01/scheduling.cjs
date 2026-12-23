const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { PrismaClient } = require("@prisma/client");
assert.match(process.env.DATABASE_URL, /^postgresql:\/\/postgres:[a-f0-9]{48}@127\.0\.0\.1:\d+\/postgres$/);
const db = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
require.cache[require.resolve("./src/lib/prisma.ts")] = { loaded: true, exports: { prisma: db } };
const now = () => performance.now();
const log = data => console.log(JSON.stringify(data));
const stats = values => {
  const sorted = values.map(Math.round).sort((a,b)=>a-b);
  return [values.length,...[.5,.95,.99,1].map(p=>sorted[Math.ceil(p*values.length)-1])];
};
let sql=0, wake=0, sqlMs=0, hits=0, delay=10, code=404, start;
db.$on("query", e => { sql++; sqlMs+=e.duration; if(e.query.includes("pg_notify")) wake++; });
const service = require("node:http").createServer((req,res)=>{
  assert.equal(req.method,"GET");
  hits++;
  setTimeout(()=>res.writeHead(code,{"Content-Type":"application/json","Retry-After":"1"}).end('{"errorCode":"A063"}'), delay);
});
async function main(){
  await db.$queryRaw`SELECT 1 FROM rm01_disposable`;
  await new Promise(r=>service.listen(0,"127.0.0.1",r));
  const baseUrl = "http://127.0.0.1:"+service.address().port;
  const { RemnawaveClient } = require("./src/modules/remnawave/remnawave.client.ts");
  const client = new RemnawaveClient({baseUrl,token:"synthetic",strictErrors:true,timeoutMs:750,readRetries:0});
  const panel = {instance:"lab",origin:baseUrl,timeoutMs:750,syncIntervalMs:3600000,
    findUser:name=>client.getUserByUsername(name),readUsersPage:async()=>({users:[],total:0}),searchVisibleContacts:async()=>[]};
  let timings={}, lag={}, api=[];
  for(const [file,name] of Object.entries({"worker-schedule":"workerMaintenance","revision.processor":"processRevision","panel-access-actions":"processPanelAccess","panel-discovery":"scheduleIdentityDiscovery","panel-inventory":"advancePanelInventory","panel-adoption":"advancePanelAdoption"})){
    const path = require.resolve("./src/modules/fulfillment/"+file+".ts");
    const mod = require(path);
    require.cache[path].exports={...mod,[name]:async(...args)=>{
      const t=now();
      (lag[name]??=[]).push(t-start);
      try{return await mod[name](...args)}finally{(timings[name]??=[]).push(now()-t)}
    }};
  }
  const {createFulfillmentWorker} = require("./src/modules/fulfillment/fulfillment.worker.ts");
  const worker = p=>createFulfillmentWorker({scheduled:true,log:console,panel:p});
  for(const p of [undefined,panel]){
    const w=worker(p);start=now();sql=0;
    for(let i=0;i<10;i++) await w.tick();
    log({idle:!!p,sql,ms:now()-start});
  }
  const full=process.env.PROFILE==="full";
  for(const latency of full?[10,50,100,250,500,900]:[10,50]){
    delay=latency;
    const t=now();
    try{assert.equal(await client.getUserByUsername("test"),null)}catch(e){if(delay<750)throw e;}
    log({delay,ms:now()-t});
  }
  delay=10;
  for(code of [401,403,429,500,503]){
    await assert.rejects(client.getUserByUsername("test"),e=>{log({code,kind:e.kind});return true});
  }
  code=404;
  for(let round=0;round<(full?3:1);round++)for(delay of full?[10,100]:[10]){
    const w=worker(panel);
    await db.$executeRaw`UPDATE "FulfillmentJob" SET status='CONFIRMED'::"JobStatus","nextAttemptAt"=now()-interval '1 second'`;
    for(let j=0;j<22;j++) assert(await require('./src/modules/fulfillment/revision.queue.ts').claimRevision('expired',1000));
    await new Promise(r=>setTimeout(r,1050));
    const cpu=process.cpuUsage();
    api=[];timings={};lag={};sql=wake=sqlMs=hits=0;start=now();
    const probe=setInterval(async()=>{const t=now();await db.$queryRaw`SELECT 1`;api.push(now()-t)},50);
    let count=0;
    try{
      for(let i=0;count<110 && i<120;i++) count+=await w.tick();
    }finally{clearInterval(probe)}
    const ms=now()-start;
    const summarize=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,stats(v)]));
    log({round,delay,count,hits,sql,wake,sqlMs,ms,cpu:process.cpuUsage(cpu),rss:process.memoryUsage().rss,
      pssKiB:+readFileSync("/proc/self/smaps_rollup","utf8").match(/^Pss:\s+(\d+)/m)[1],probe:stats(api),lag:summarize(lag),duration:summarize(timings)});
    assert.equal(hits,110);
    assert.equal(await db.fulfillmentJob.count({where:{status:"CONFIRMED"}}),110);
  }
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{service.close();return db.$disconnect()});

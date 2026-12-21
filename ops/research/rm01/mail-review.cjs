const assert = require("node:assert/strict");
assert.match(process.env.DATABASE_URL, /^postgresql:\/\/postgres:[a-f0-9]{48}@127\.0\.0\.1:\d+\/postgres$/);
const { prisma: db } = require("./src/lib/prisma.ts");
const { enqueueMail, deliverNext } = require("./src/modules/mail/outbox.ts");
const relay = require("node:net").createServer(socket=>{
  socket.setNoDelay(true);
  socket.write("220 localhost\r\n");
  let data=false;
  const lines = require("node:readline").createInterface({input:socket});
  lines.on("line",line=>{
    if(data && line!==".") return;
    data=line==="DATA";
    socket.write(data?"354 send\r\n":"250 OK\r\n");
  });
});
async function run(){
  await db.$queryRaw`SELECT 1 FROM rm01_disposable`;
  await new Promise(r=>relay.listen(0,"127.0.0.1",r));
  const transport=require("nodemailer").createTransport({host:"127.0.0.1",port:relay.address().port,secure:false});
  const sizes=process.env.PROFILE==="full"?[20,100,500,1000]:[20];
  if(process.env.LARGE_ONLY) sizes.splice(0,sizes.length-1);
  for(const n of sizes){
    for(let i=0;i<n;i++) await enqueueMail(db,{to:"user@example.invalid",subject:"fixture",text:"x".repeat(256)},new Date(Date.now()+3600000));
    const t=performance.now(),ms=[];
    if(process.env.PACED){
      const { mailTurn }=require("./src/lib/periodic.ts");
      const { mailSchedule }=require("./src/modules/mail/outbox.ts");
      while(ms.length<n){
        const start=performance.now();
        assert(await mailSchedule()<=0);
        await mailTurn(canClaim=>deliverNext(async mail=>{
          await transport.sendMail({from:"test@example.invalid",...mail});
          ms.push(performance.now()-t);
        },canClaim),()=>false,4,start);
        if(ms.length<n)await new Promise(r=>setTimeout(r,Math.max(10,Math.ceil(3000-performance.now()+start))));
      }
      console.log(JSON.stringify({n,scheduledMs:[ms[0],ms[Math.ceil(n*.95)-1],ms.at(-1)]}));
      assert(ms.at(-1)<900000);
      continue;
    }
    for(let i=0;i<n;i++){
      assert(await deliverNext(mail=>transport.sendMail({from:"test@example.invalid",...mail})));
      ms.push(performance.now()-t);
    }
    console.log(JSON.stringify({n,unpacedMs:[ms[0],ms[Math.ceil(n*.95)-1],ms.at(-1)],scheduledFloorMs:(n-1)*3000}));
  }
  await db.$executeRaw`INSERT INTO "User"(id,"updatedAt") SELECT 'lab'||i,now() FROM generate_series(1,1000)i`;
  await db.$executeRaw`INSERT INTO "Subscription"(id,"userId") SELECT id,id FROM "User" WHERE id LIKE 'lab%'`;
  await db.$executeRaw`INSERT INTO "PanelBinding"("subscriptionId","panelInstance",origin,username,marker,"contactTransition")
    SELECT id,'lab','https://example.invalid',id,id,jsonb_build_object('status','REVIEW','id',id,'review',null)
    FROM "Subscription" WHERE id LIKE 'lab%'`;
  for(const n of [1,10,100,1000])for(const skip of [false,true]){
    const [row]=await db.$queryRaw`EXPLAIN(ANALYZE, WAL, BUFFERS, FORMAT JSON)
      UPDATE "PanelBinding" SET "contactTransition"="contactTransition"
      WHERE "subscriptionId" IN (SELECT id FROM "Subscription" WHERE id LIKE 'lab%' LIMIT ${n})
        AND (NOT ${skip} OR "contactTransition" IS DISTINCT FROM jsonb_build_object('status','REVIEW','id',"subscriptionId",'review',null))`;
    const p=row["QUERY PLAN"][0];
    console.log(JSON.stringify({n,skip,ms:p["Execution Time"],wal:p.Plan["WAL Bytes"],rows:p.Plan.Plans[0]["Actual Rows"]}));
  }
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{relay.close();return db.$disconnect()});

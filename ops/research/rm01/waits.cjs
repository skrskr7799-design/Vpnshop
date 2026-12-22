const assert=require("node:assert/strict");
const {PrismaClient}=require("@prisma/client");
const url=process.env.DATABASE_URL;
assert.match(url,/^postgresql:\/\/mzt_monitor:[a-f0-9]{48}@127\.0\.0\.1:\d+\/postgres\?connection_limit=3$/);
assert.equal(process.env.FIXTURE_OWNER,url.replace("mzt_monitor","postgres").split("?")[0]);
const owner=new PrismaClient({datasourceUrl:process.env.FIXTURE_OWNER+"?connection_limit=5"});
const {prisma}=require("./src/lib/prisma.ts");
const {regular,slow,growth,snapshot}=require("./src/lib/operational-metrics.ts");
const {lockStaffWrites}=require("./src/modules/admin/auth/write-lock.ts");
const {lockEntitlementAccount}=require("./src/modules/payments/store.ts");
const {lockTerm}=require("./src/modules/subscriptions/term.ts");
const {setTimeout:sleep}=require("node:timers/promises");
const cuts=a=>[.5,.95,.99,1].map(q=>+a.slice().sort((a,b)=>a-b)[Math.ceil(q*a.length)-1].toFixed(3));
const now=()=>performance.now();
async function trial(shared,lock,key){
  const samples=[], begin=[],holding=[],acquire=[],rtt=[];
  let done=false;
  const sample=(async()=>{
    while(!done){
      const [r]=await prisma.$queryRaw`SELECT count(*)::int AS waiting FROM pg_locks
        WHERE NOT granted AND locktype='advisory'`;
      samples.push(r.waiting);
      await sleep(10);
    }
  })();
  try{
    await Promise.all(Array.from({length:50},async(_,i)=>{
      const at=now();
      let opened;
      await owner.$transaction(async tx=>{
        opened=now();begin.push(opened-at);
        const start=now();
        await lock(tx,shared?"one":"id"+i);
        acquire.push(now()-start);
        const read=now();
        await tx.$queryRaw`SELECT 1`;
        rtt.push(now()-read);
        await tx.$queryRaw`SELECT 1 FROM pg_sleep(0.004)`;
      });
      holding.push(now()-opened);
    }));
  }finally{done=true;await sample}
  console.log(JSON.stringify({key,shared,waiting:Math.max(...samples),begin:cuts(begin),holding:cuts(holding),
    acquire:cuts(acquire),rtt:cuts(rtt)}));
}
async function main(){
  await owner.$queryRaw`SELECT 1 FROM rm01_disposable`;
  for(let round=0;round<(process.env.PROFILE==="full"?3:1);round++){
    for(const [key,lock] of [["merchant",lockEntitlementAccount],["term",lockTerm],["staff",lockStaffWrites]]){
      await trial(true,lock,key);
      if(key!=="staff")await trial(false,lock,key);
    }
    // Block only the campaign relation and verify the other groups under the real monitor ACL.
    const slowRead=snapshot("slow",300000,slow);
    await owner.$transaction(async tx=>{
      await tx.$executeRaw`LOCK TABLE "AudienceCampaign" IN ACCESS EXCLUSIVE MODE`;
      const start=now();
      const [fast,late,sizes]=await Promise.all([snapshot("regular",5000,regular)(),slowRead(),snapshot("growth",900000,growth)()]);
      console.log(JSON.stringify({elapsed:now()-start,up:[fast[0],late[0],sizes[0]]}));
      assert.match(fast[0],/ 1$/); assert.match(late[0],/ 0$/);
      const [r]=await owner.$queryRaw`SELECT count(*)::int AS blocked FROM pg_stat_activity
        WHERE usename='mzt_monitor' AND wait_event_type='Lock'`;
      assert(r.blocked>=1&&r.blocked<=2);
    });
    await sleep(200);
    assert.match((await slowRead())[0],/ 0$/);
    assert.match((await snapshot("slow",300000,slow)())[0],/ 1$/);
  }
}
main().finally(()=>Promise.all([owner.$disconnect(),prisma.$disconnect()]));

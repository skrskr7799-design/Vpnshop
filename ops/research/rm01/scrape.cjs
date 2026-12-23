const assert=require("node:assert/strict");
const fs=require("node:fs");
const sleep=require("node:timers/promises").setTimeout;
assert.match(process.env.DATABASE_URL,/^postgresql:\/\/mzt_monitor:[a-f0-9]{48}@127\.0\.0\.1:\d+\/lab_(?:candidate|reviewed)_/);
const {prisma}=require("./src/lib/prisma.ts");
const {regular,slow,growth,snapshot}=require("./src/lib/operational-metrics.ts");
const {PREFIX,VARIANT}=process.env;
const baseline=()=>prisma.$queryRaw`SELECT * FROM mzt_operational_metrics`;
const groups=[snapshot("regular",5000,regular),snapshot("slow",300000,slow),snapshot("growth",900000,growth)];
async function test(){
  const cpu=process.cpuUsage();
  const ticks=[];
  do{
    let start=performance.now();
    if(VARIANT==="legacy") await baseline();
    else if(process.env.SERIAL==="1"){
      for(const read of groups)assert((await read())[0].endsWith(" 1"));
    }else for(const lines of await Promise.all(groups.map(read=>read()))){
      assert(lines[0].endsWith(" 1"),lines[0]);
    }
    ticks.push(Math.round(performance.now()-start));
    for(let i=0;i<(VARIANT==="fast"?10:300)&&!fs.existsSync(PREFIX+".done");i++)await sleep(100);
  }while(!fs.existsSync(PREFIX+".done")&&ticks.length<260);
  const used=process.cpuUsage(cpu);
  console.log(JSON.stringify({ticks,cpu:used.user+used.system,rss:process.memoryUsage().rss,
    pss:Number(fs.readFileSync("/proc/self/smaps_rollup","utf8").match(/^Pss:\s+(\d+)/m)[1])}));
}
test().catch(error=>{console.error(error.message.slice(0,120));process.exitCode=1}).finally(()=>prisma.$disconnect());

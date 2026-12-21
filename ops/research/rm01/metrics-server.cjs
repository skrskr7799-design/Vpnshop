// Only for the synthetic cluster created by run.sh. No production bind option.
const assert=require("node:assert/strict");
assert.match(process.env.DATABASE_URL,/^postgresql:\/\/mzt_monitor:[a-f0-9]{48}@127\.0\.0\.1:\d+\/postgres$/);
const app=require("fastify")({logger:false});
const {prisma}=require("./src/lib/prisma.ts");
const {regular,slow,growth,snapshot}=require("./src/lib/operational-metrics.ts");
const groups=[snapshot("regular",5000,regular),snapshot("slow",300000,slow),snapshot("growth",900000,growth)];
app.get("/metrics",async(req,res)=>{
  let lines=[];
  if(process.env.KIND==="legacy"){
    const [row]=await prisma.$queryRaw`SELECT * FROM mzt_operational_metrics`;
    lines=Object.entries(row).map(([k,v])=>"mzt_"+k+" "+v);
  }else{
    for(const group of groups){
      const sample=await group();
      assert(sample[0].endsWith(" 1"));
      lines.push(...sample);
    }
  }
  return res.type("text/plain; version=0.0.4; charset=utf-8").send(lines.join("\n")+"\n");
});
app.listen({host:"127.0.0.1",port:0}).then(()=>console.log(app.server.address().port));

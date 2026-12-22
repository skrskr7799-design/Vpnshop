const assert=require("node:assert/strict");
const {spawn}=require("node:child_process");
const {once}=require("node:events");
const sleep=require("node:timers/promises").setTimeout;
const {PrismaClient}=require("@prisma/client");
const url=process.env.DATABASE_URL;
assert.match(url,/^postgresql:\/\/postgres:[a-f0-9]{48}@127\.0\.0\.1:\d+\/postgres$/);
assert.equal(process.env.REMNAWAVE_ENABLED,"false");
const client=new PrismaClient({datasourceUrl:url+"?connection_limit=1&application_name=sampler"});
const limit={public:10,admin:8,worker:8,billing:7,notifications:7,exporter:2};
const childCode=`
const net=require("node:net");
const listen=net.Server.prototype.listen;
net.Server.prototype.listen=function(options,...args){
  if(typeof options!=="object"||!options.port)throw Error("unexpected socket");
  return listen.call(this,{...options,host:"127.0.0.1"},...args);
};
const name=process.env.MZT_PROCESS;
if(name==="exporter"){
  const {regular,slow,growth}=require("./src/lib/operational-metrics.ts");
  Promise.all([regular(),slow(),growth()]).then(()=>setInterval(()=>regular().catch(()=>{}),30000));
}else import("./src/"+(name==="public"?"server":name)+".ts");
`;
const emit=v=>console.log(JSON.stringify(v));
async function sample(){
  return client.$queryRaw`SELECT application_name AS name,count(*)::int AS total,
    count(*) FILTER(WHERE state='active')::int AS active,
    count(*) FILTER(WHERE query ILIKE 'LISTEN%')::int AS listeners,
    count(*) FILTER(WHERE wait_event_type='Lock')::int AS waiting,
    max(extract(epoch FROM clock_timestamp()-backend_start))::float8 AS lifetime
    FROM pg_stat_activity WHERE datname=current_database() AND backend_type='client backend' GROUP BY 1`;
}
async function trial(limited){
  const children=[];
  const ready=i=>fetch("http://127.0.0.1:"+(3000+i)+(i?"":"/api")+"/ready",{signal:AbortSignal.timeout(3000)})
    .then(async r=>{await r.text();return r.status}).catch(()=>0);
  try{
    for(const [name,size] of Object.entries(limit)){
      const env={...process.env,MZT_PROCESS:name,DATABASE_URL:url+"?application_name="+name+(limited?"&connection_limit="+size:"")};
      if(name==="notifications")env.SMTP_URL="smtp://127.0.0.1:1";
      children.push(spawn(process.execPath,["--import","tsx","--require","tsx/cjs","-e",childCode],{env,stdio:["ignore","ignore","inherit"]}));
    }
    for(let i=0;i<40;i++){
      await sleep(500);
      assert(children.every(c=>c.exitCode===null),"process startup");
      if((await Promise.all(Array.from({length:5},(_,j)=>ready(j)))).every(n=>n===200))break;
    }
    await sleep(1000);
    const idle=await sample();
    assert(Object.keys(limit).every(name=>idle.some(x=>x.name===name)));
    const samples=[];
    const start=performance.now();
    let running=true;
    const sampler=(async()=>{while(running){samples.push(await sample());await sleep(30)}})();
    const codes=await Promise.all(Array.from({length:100},(_,j)=>ready(j%5)));
    running=false;
    await sampler;
    const duration=performance.now()-start;
    await sleep(1000);
    const recovery=await Promise.all(Array.from({length:5},(_,j)=>ready(j)));
    emit({limited,idle,samples,duration,success:codes.filter(c=>c===200).length,recovery,after:await sample()});
    assert(recovery.every(x=>x===200));
  }finally{
    await Promise.all(children.map(async c=>{
      if(c.exitCode!==null||c.signalCode)return;
      const end=once(c,"exit"); c.kill("SIGTERM");
      const timer=setTimeout(()=>c.kill("SIGKILL"),15000);
      await end;clearTimeout(timer);
    }));
  }
}
async function main(){
  await client.$queryRaw`SELECT 1 FROM rm01_disposable`;
  for(let i=0;i<(process.env.PROFILE==="full"?3:1);i++){
    await trial(i===1);await trial(i!==1);
    const pool=new PrismaClient({datasourceUrl:url+"?application_name=pressure&connection_limit=2&pool_timeout=1"});
    try{
      await pool.$connect();
      const before=performance.now();
      const requests=Array.from({length:12},()=>pool.$queryRaw`SELECT 1 FROM pg_sleep(0.55)`
        .then(()=>[200,performance.now()-before],e=>[e.code,performance.now()-before]));
      const settled=await Promise.all(requests);
      const recover=performance.now();
      await pool.$queryRaw`SELECT 1`;
      emit({settled,recoveryMs:performance.now()-recover});
    }finally{await pool.$disconnect()}
  }
}
main().finally(()=>client.$disconnect());

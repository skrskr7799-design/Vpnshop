// Separate executable in the application image. No registration in server.ts or billing.ts.
import { existsSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { Pool } from "pg";
import assert from "node:assert/strict";

async function guard() {
  const {LAB_RUN:run,LAB_KEY:key}=process.env;
  assert(process.argv[2]==="--disposable" && process.env.NODE_ENV==="test" && run && /^[a-f0-9-]{36}$/.test(run)
    && key && /^[a-f0-9]{64}$/.test(key) && !existsSync("/run/secrets") &&
    !Object.keys(process.env).some(k=>k.endsWith("_FILE") || /^(REMNAWAVE|SMTP|PG|PAYMENTS_ENABLED|GOOGLE|TELEGRAM)/.test(k)));
  assert(Object.values(networkInterfaces()).flat().every(i=>i?.internal));
  async function verify(url:string|undefined,role:string,db:string,other:string) {
    assert(url && new RegExp("^postgresql://"+role+":[a-f0-9]{48}@127[.]0[.]0[.]1:5432/"+db+"$").test(url));
    const pool=new Pool({connectionString:url,max:2,connectionTimeoutMillis:2000,statement_timeout:4500,query_timeout:5000});
    const {rows}=await pool.query(`SELECT id FROM public.lab_marker,pg_roles r WHERE current_user=r.rolname
      AND NOT (rolsuper OR rolinherit OR rolcreatedb OR rolcreaterole OR rolbypassrls)
      AND current_user=$1 AND current_database()=$2 AND NOT has_database_privilege(current_user,$3,'CONNECT')`,
      [role,db,other]);
    assert(rows.length===1 && rows[0].id===run);
    return pool;
  }
  const store=await verify(process.env.DATABASE_URL,"lab_store","lab_shop","lab_provider");
  await store.end();
  const queue=await verify(process.env.LAB_QUEUE_DSN,"lab_billing","lab_shop","lab_provider");
  await queue.end();
  const provider=await verify(process.env.LAB_DSN,"lab_truth","lab_provider","lab_shop");
  try {
    const {laboratory}=await import("./laboratory/scenarios");
    await laboratory(provider,run,key,process.argv[3]);
  } finally {await provider.end();}
}

guard().catch(error=>{
  // Never export raw provider responses, connection strings or Prisma input.
  if (error instanceof Error && error.message==="Missing provider snapshot") {
    console.error("LAB_SNAPSHOT_MISSING");
    process.exitCode=42;
    return;
  }
  console.error("LAB_FAILED",error?.name,error?.meta?.code,error?.meta?.modelName,String(error?.code??"guard").slice(0,16),String(error?.stack).split("\n")
    .filter(line=>line.includes(" at ") && line.includes("dist/")).slice(0,3).map(line=>line.slice(-100)));
  process.exitCode=1;
});

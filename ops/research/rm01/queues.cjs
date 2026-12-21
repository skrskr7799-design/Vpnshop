const assert = require("node:assert/strict");
const { PrismaClient } = require("@prisma/client");
const db = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
require.cache[require.resolve("./src/lib/prisma.ts")] = { loaded: true, exports: { prisma: db } };

async function main() {
  assert.match(process.env.DATABASE_URL, /^postgresql:\/\/postgres:[a-f0-9]{48}@127\.0\.0\.1:\d+\/postgres$/);
  const full = process.env.PROFILE === "full";
  if (process.env.MODE === "pool") {
    for (const suffix of ["", "?connection_limit=3"]) {
      const pool = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL + suffix });
      try {
        await pool.$connect();
        const start = performance.now();
        const ms = await Promise.all(Array.from({ length: full ? 24 : 8 }, async () => {
          await pool.$queryRaw`SELECT 1 FROM pg_sleep(0.20)`;
          return Math.round(performance.now() - start);
        }));
        console.log(JSON.stringify({ suffix, ms }));
      } finally { await pool.$disconnect(); }
    }
    return;
  }
  const { claimRevision } = require("./src/modules/fulfillment/revision.queue.ts");
  let claim;
  db.$on("query", e => { if (e.query.trimStart().startsWith("SELECT j.id,")) claim = e; });
  assert.equal(await claimRevision("empty", 90000, true), null);
  assert(claim);
  const count = full ? 50000 : 1000;
  await db.$queryRaw`SELECT 1 FROM rm01_disposable`;
  await db.$executeRaw`UPDATE "Subscription" SET revision=2`;
  await db.$executeRaw`INSERT INTO "DesiredAssignment"(id,"subscriptionId",revision,enabled,reason,"createdAt")
    SELECT 'z'||i,'s'||i,2,false,'PERIOD_BOUNDARY',now() FROM generate_series(1,${count}) i`;
  await db.$executeRaw`INSERT INTO "FulfillmentJob"(id,"assignmentId",status,"nextAttemptAt")
    SELECT 'a'||i,'z'||i,(ARRAY['CONFIRMED','PENDING','RETRY_WAIT','VERIFY_PENDING','RUNNING'])[1+i%5]::"JobStatus",
      now() + (CASE WHEN i<=1000 THEN interval '-1 day' ELSE interval '1 day' END)
    FROM generate_series(1,${count}) i`;
  await db.$executeRaw`ANALYZE`;
  for (let i = 0; i < 5; i++) {
    console.log(JSON.stringify(await db.$queryRawUnsafe("EXPLAIN(ANALYZE, BUFFERS, WAL, TIMING OFF, FORMAT JSON) " +
      claim.query, ...JSON.parse(claim.params))));
  }
  // Hold the INSERT gate until both consumers have actually reached lease acquisition.
  // Otherwise a late snapshot may lose the lease race and correctly return null.
  let claims;
  await db.$transaction(async tx => {
    await tx.$executeRaw`LOCK TABLE "FulfillmentLease" IN SHARE MODE`;
    claims = Promise.all(["one", "two"].map(owner => claimRevision(owner, 90000, true)));
    const started = performance.now();
    for (;;) {
      const [row] = await tx.$queryRaw`SELECT count(*)::int AS waiting FROM pg_locks
        WHERE relation = '"FulfillmentLease"'::regclass AND mode = 'RowExclusiveLock' AND NOT granted`;
      if (row.waiting === 2) break;
      assert(performance.now() - started < 3500, "Both consumers must reach the lease gate");
      await new Promise(resolve => setTimeout(resolve, 20));
    }
  });
  const jobs = await claims;
  console.log(JSON.stringify({ claimed: jobs.map(j => j?.id), revisions: jobs.map(j => j?.revision) }));
  assert(jobs.every(j => j?.revision === 2));
  assert.notEqual(jobs[0].id, jobs[1].id);
}
main().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => db.$disconnect());

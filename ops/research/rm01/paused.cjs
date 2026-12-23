// Synthetic local projections only. Refuse to run outside a newly created lab.
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const { prisma: db } = require("./src/lib/prisma.ts");
const { createFulfillmentWorker } = require("./src/modules/fulfillment/fulfillment.worker.ts");
const squad = "11111111-1111-4111-8111-111111111111";
const full = process.env.PROFILE === "full";
const worker = () => createFulfillmentWorker({
  scheduled: true, panel: {}, panelReady: async () => false, log: console,
});
const sql = q => db.$executeRawUnsafe(q);
async function seed(prefix, count, history, due = false, adopted = false) {
  const end = due ? "now()-interval '1 hour'" : "now()+interval '1 day'";
  const id = "'" + prefix + "'||lpad(i::text,5,'0')";
  await sql(`INSERT INTO "User"(id,"updatedAt") SELECT ${id},now() FROM generate_series(1,${count}) i`);
  await sql(`INSERT INTO "Subscription"(id,"userId",revision,"nextBoundaryAt","adoptedProfile")
    SELECT ${id},${id},${history + 1},${end},${adopted} FROM generate_series(1,${count}) i`);
  await sql(`INSERT INTO "PeriodGrant"(id,"subscriptionId","adminCommandId",serial,"calendarVersion","createdAt","startAt","endAt","deviceLimit")
    SELECT ${id},${id},gen_random_uuid()::text,1,1,now(),now()-interval '2 hours',${end},3 FROM generate_series(1,${count}) i`);
  await sql(`INSERT INTO "DesiredAssignment"(id,"subscriptionId",revision,enabled,reason,"createdAt","grantId","deviceLimit","expiresAt","nextBoundaryAt","internalSquads")
    SELECT ${id}||'-'||r,${id},r,true,'PERIOD_BOUNDARY',now(),${id},3,${end},${end},
      CASE WHEN r > ${history} AND ${history > 0 || due} THEN ARRAY['${squad}'] ELSE ARRAY[]::text[] END
    FROM generate_series(1,${count}) i CROSS JOIN generate_series(1,${history + 1}) r`);
}
async function trial(history, n, mixed, lock, lost = false) {
  const prefix = 'z' + n + '_', calendar = 'c' + n + '_';
  const w = worker();
  if (lost) await w.tick(); // Empty sweep first, then intentionally omit NOTIFY.
  await seed(prefix, 150, 0);
  if (mixed) await seed(calendar, 150, 0, true);
  await sql("ANALYZE");
  const baseline = await db.periodGrant.count();
  const start = performance.now();
  const times = [];
  async function drain(target) {
    while (performance.now() - start < 120_000) {
      const done = await db.subscription.count({ where: { id: { startsWith: prefix }, revision: 2 } });
      while (times.length < done) times.push(Math.round(performance.now() - start));
      if (done >= target) return;
      await wait(25);
    }
    throw Error("Catch-up timeout");
  }
  try {
    if (lock) {
      await db.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "Subscription" WHERE id=${prefix + "00001"} FOR UPDATE`;
        w.start();
        await drain(149);
      }, { timeout: 125_000 });
    } else w.start();
    await drain(150);
    if (mixed) {
      while (await db.subscription.count({ where: { id: { startsWith: calendar }, revision: 1 } })) {
        assert(performance.now() - start < 120_000);
        await wait(25);
      }
    }
  } finally { await w.stop(); }
  const elapsed = Math.round(performance.now() - start);
  assert.equal(await worker().tick(), 0);
  assert.equal(await db.subscription.count({ where: { id: { startsWith: prefix }, revision: 2 } }), 150);
  assert.equal(await db.periodGrant.count(), baseline);
  assert.equal(await db.panelBinding.count(), 0);
  assert.equal(await db.desiredAssignment.count({ where: { subscriptionId: { startsWith: prefix },
    revision: 2, internalSquads: { equals: [squad] } } }), 150);
  console.log(JSON.stringify({ history, mixed, lock, lost, firstMs: times[0], middleMs: times[74], lastMs: times[149], elapsed }));
}
async function main() {
  assert.equal(process.env.REMNAWAVE_ENABLED, "false");
  assert.match(process.env.DATABASE_URL, /^postgresql:\/\/postgres:[a-f0-9]{48}@127\.0\.0\.1:\d+\/postgres$/);
  await db.$queryRaw`SELECT 1 FROM rm01_disposable`;
  Object.assign(process.env, { REMNAWAVE_ENABLED: "true", REMNAWAVE_REVISION_MODE: "staging",
    REMNAWAVE_STAGING_ORIGIN: "https://example.invalid", REMNAWAVE_STAGING_LINK_ORIGIN: "https://links.invalid",
    REMNAWAVE_STAGING_TOKEN: "synthetic", REMNAWAVE_STAGING_INSTANCE: "staging-lab", REMNAWAVE_STAGING_SQUADS: squad });
  if (process.env.RESTART) {
    const w = worker();
    const start = Date.now();
    const until = async check => {
      while (!await check()) {
        assert(Date.now()-start<45000);
        await wait(100);
      }
    };
    try {
      w.start();
      await until(()=>w.status().listener==="listening" && w.status().ready);
      await seed("restart", 25, 0); // no hint and the initial paused scan has already finished
      require("node:fs").writeFileSync(process.env.RESTART+"/ready","1");
      await until(()=>w.status().listener==="fallback");
      const lost=Date.now();
      await until(()=>!w.status().ready);
      await until(()=>w.status().ready && w.status().listener==="listening");
      await until(async()=>await db.subscription.count({where:{revision:2}})===25);
      assert.equal(await db.periodGrant.count(),25);
      assert.equal(await db.desiredAssignment.count(),50);
      console.log(JSON.stringify({recoveredMs:Date.now()-lost,count:25}));
    } finally { await w.stop(); }
    return;
  }
  await seed("a", 150, 0, false, true);
  let n = 0;
  for (const history of full ? [0, 50000, 100000] : [0]) {
    if (history) await seed("h" + history + "_", 1000, 50);
    for (let i = 0; i < (full ? 3 : 1); i++) await trial(history, ++n, history > 0, history === 100000);
    assert.equal(await db.subscription.count({ where: { adoptedProfile: true, revision: 1 } }), 150);
    assert.equal(await db.subscription.count({ where: { id: { startsWith: "h" }, revision: 51 } }), history / 50);
  }
  if (full) await trial(100000, ++n, false, false, true);
}
main().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => db.$disconnect());

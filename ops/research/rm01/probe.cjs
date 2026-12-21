const { PrismaClient } = require("@prisma/client");
const { readFileSync } = require("node:fs");
if (!/^postgresql:\/\/postgres:[a-f0-9]{48}@127\.0\.0\.1:\d+\/postgres$/.test(process.env.DATABASE_URL) ||
    process.env.REMNAWAVE_ENABLED !== "false") throw Error("Use run.sh with its disposable local DB");
const db = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
// Substitute only the logger-equipped client in this isolated process.
require.cache[require.resolve("./src/lib/prisma.ts")] = { loaded: true, exports: { prisma: db } };
const { createFulfillmentWorker } = require("./src/modules/fulfillment/fulfillment.worker.ts");
const { refreshDueAssignments } = require("./src/modules/subscriptions/store.ts");
const { claimRevision } = require("./src/modules/fulfillment/revision.queue.ts");
const { mailSchedule } = require("./src/modules/mail/outbox.ts");
const { workerMaintenance } = require("./src/modules/fulfillment/worker-schedule.ts");
let queries = [];
db.$on("query", e => queries.push(e));
async function deadlines() {
  const actor = await db.user.create({ data: { role: "OWNER" } });
  await db.staffCredential.create({ data: { userId: actor.id, username: "scheduler", passwordHash: "fixture" } });
  const worker = createFulfillmentWorker({ scheduled: true, log: console, internalSquadUuids: [] });
  const lag = [];
  worker.start();
  try {
    for (let i = 0; i < 12; i++) {
      const id = await db.$transaction(async tx => {
        const plan = await tx.plan.create({ data: { code: crypto.randomUUID(), name: "Lab", deviceLimit: 3 } });
        const entry = await tx.offerPublication.create({ data: {
          planId: plan.id, planRevision: plan.revision, actorId: actor.id, name: plan.name, deviceLimit: 3,
          durationMonths: 1, currency: "RUB", amountMinor: 15000, dueAt: new Date(Date.now() + 250),
        } });
        if (i !== 11) await require("./src/lib/wake.ts").wakePublication(tx);
        return entry.id;
      });
      await new Promise(resolve => setTimeout(resolve, i === 11 ? 4200 : 1200));
      const row = await db.offerPublication.findUniqueOrThrow({ where: { id } });
      if (row.status !== "PUBLISHED" || +row.finishedAt < +row.dueAt) throw Error("Invalid deadline");
      lag.push(+row.finishedAt - +row.dueAt);
    }
    console.log(JSON.stringify({ lag }));
  } finally { await worker.stop(); }
}
async function run() {
  if (process.env.DEADLINES) return deadlines();
  for (const op of [() => refreshDueAssignments(1, true), () => claimRevision("lab", 90000, true),
    mailSchedule, () => workerMaintenance(true, () => false)]) {
    queries = [];
    await op();
    for (const { query, params } of queries.filter(e => e.query.trim().startsWith("SELECT"))) {
      for (let i = 0; i < 5; i++) {
        const [plan] = await db.$queryRawUnsafe("EXPLAIN(ANALYZE, BUFFERS, WAL, TIMING OFF, FORMAT JSON) " + query, ...JSON.parse(params));
        console.log(JSON.stringify({ query, i, plan }));
      }
    }
  }
  for (const on of [false, true]) {
    const w = createFulfillmentWorker({ scheduled: true, waitForSquadProfile: on, log: console,
      panel: on ? { instance: "lab", origin: "https://example.invalid" } : undefined });
    await w.tick();
    queries = [];
    const cpu = process.cpuUsage(), elapsed = [];
    for (let i = 0; i < Number(process.env.CYCLES || 12); i++) {
      const start = performance.now();
      if (await w.tick()) throw Error("Expected no work");
      elapsed.push(+(performance.now() - start).toFixed(3));
    }
    console.log(JSON.stringify({ on, calls: queries.length, elapsed, cpu: process.cpuUsage(cpu),
      rss: process.memoryUsage().rss, pssKiB: Number(readFileSync("/proc/self/smaps_rollup", "utf8").match(/Pss:\s+(\d+)/)[1]) }));
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => db.$disconnect());

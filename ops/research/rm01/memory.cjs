// Run via run.sh. Count empty ticks without retaining SQL log events or forcing GC.
if (!/^postgresql:\/\/postgres:[a-f0-9]{48}@127\.0\.0\.1:\d+\/postgres$/.test(process.env.DATABASE_URL) ||
    process.env.REMNAWAVE_ENABLED !== "false") throw Error("Use run.sh with its disposable local DB");
const { readFileSync } = require("node:fs");
const { prisma } = require("./src/lib/prisma.ts");
const { createFulfillmentWorker } = require("./src/modules/fulfillment/fulfillment.worker.ts");
const sample = () => ({
  ...process.memoryUsage(),
  pssKiB: Number(readFileSync("/proc/self/smaps_rollup", "utf8").match(/^Pss:\s+(\d+)/m)[1]),
});
async function run() {
  const worker = createFulfillmentWorker({
    scheduled: true, waitForSquadProfile: true, log: console,
    panel: process.env.LAB_PANEL === "off" ? undefined : { instance: "lab", origin: "https://example.invalid" },
  });
  const full = process.env.PROFILE === "full";
  for (const ticks of full ? [15, 20, 20, 20] : [5, 10, 10]) {
    const cpu = process.cpuUsage(), start = performance.now();
    for (let i = 0; i < ticks; i++) {
      if (process.env.LAB_MONITOR === "on" && i === 0) {
        const {regular,slow,growth}=require("./src/lib/operational-metrics.ts");
        await Promise.all([regular(), slow(), growth()]);
      }
      if (await worker.tick()) throw Error("Expected no work");
    }
    console.log(JSON.stringify({ ticks, elapsed: performance.now() - start, cpu: process.cpuUsage(cpu), ...sample() }));
  }
}
run().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => prisma.$disconnect());

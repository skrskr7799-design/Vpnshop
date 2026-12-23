// Launched only by the disposable waits harness. Never accept remote connections.
const assert = require("node:assert/strict");
const { setTimeout: sleep } = require("node:timers/promises");
const { PrismaClient } = require("@prisma/client");
const url = process.env.DATABASE_URL;
assert.match(url, /^postgresql:\/\/mzt_monitor:[a-f0-9]{48}@127\.0\.0\.1:\d+\/postgres\?connection_limit=3$/);
assert.equal(process.env.FIXTURE_OWNER, url.replace("mzt_monitor", "postgres").split("?")[0]);
const owner = new PrismaClient({datasourceUrl: process.env.FIXTURE_OWNER});
const { prisma } = require("./src/lib/prisma.ts");
const { regular, slow, growth, snapshot } = require("./src/lib/operational-metrics.ts");
async function blocked() {
  const [row] = await owner.$queryRaw`SELECT count(*)::int AS n FROM pg_stat_activity
    WHERE usename='mzt_monitor' AND wait_event_type='Lock'`;
  return row.n;
}
async function main() {
  await owner.$queryRaw`SELECT 1 FROM rm01_disposable`;
  const reads = [regular,slow,growth];
  const frames = reads.map(read => snapshot(read.name, 30000, read));
  const collect = () => Promise.all(frames.map(read => read()));
  const [version] = await owner.$queryRaw`SHOW server_version`;
  await owner.$transaction(async tx => {
    await tx.$executeRaw`LOCK TABLE "FulfillmentJob", "AudienceCampaign" IN ACCESS EXCLUSIVE MODE`;
    const start = performance.now();
    const concurrent = Promise.all(Array.from({length:10}, collect));
    await sleep(400);
    const peak = await blocked();
    const results = await concurrent;
    const elapsed = performance.now()-start;
    for (const groups of results) for (const lines of groups) {
      assert.equal(lines.length,2);
      assert.match(lines[0],/ 0$/);
    }
    await collect();
    await sleep(1800);
    const retained = await blocked();
    console.log(JSON.stringify({version,peak,elapsed,retained}));
    assert.equal(peak,3);
    assert.equal(retained,0,"all three timed out snapshots must release their DB slots");
  }, {timeout:15000});
  for (const read of reads) assert.match((await snapshot(read.name,30000,read)())[0], / 1$/);
  const slots = await Promise.all(reads.map(()=>prisma.$queryRaw`SHOW statement_timeout`));
  for(const [s] of slots) assert.equal(s.statement_timeout,"0");
}
main().finally(()=>Promise.all([owner.$disconnect(),prisma.$disconnect()]));

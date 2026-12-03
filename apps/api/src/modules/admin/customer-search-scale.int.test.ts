import { afterAll, beforeAll, expect, it } from "vitest";
import { prisma } from "../../lib/prisma";
import { checkTestDatabase, resetDatabase } from "../../test/db";
import { as, buildTestAdminApp, createEnrolledAdmin } from "./admin.test-helpers";

const id = (prefix: number, index: number) => `${prefix}0000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
const count = 100_000;
const index = 90_000;
let app: Awaited<ReturnType<typeof buildTestAdminApp>>;
let api: ReturnType<typeof as>;

// Provisioning 600,000 rows (including indexes and foreign keys) is not part
// of the API latency SLA. Keep it bounded and log each stage on slow CI hosts.
async function fixtureStage<T>(name: string, work: () => Promise<T>): Promise<T> {
  const started = performance.now();
  console.log(`Customer search fixture: start ${name}`);
  try { return await work(); }
  finally { console.log(`Customer search fixture: ${name} took ${(performance.now() - started).toFixed(0)} ms`); }
}

beforeAll(async () => {
  await fixtureStage("reset", () => resetDatabase(90_000));
  app = await fixtureStage("build app", buildTestAdminApp);
  const actor = await fixtureStage("enroll admin", () => createEnrolledAdmin("benchmark-admin@example.invalid", "ADMIN"));
  api = as(app, actor.sessionToken);
  await fixtureStage("bulk transaction", () => prisma.$transaction(async db => {
    await checkTestDatabase(db);
    await fixtureStage("User", () => db.$executeRaw`
      INSERT INTO "User"(id,email,"emailVerifiedAt","displayName","updatedAt")
      SELECT '10000000-0000-4000-8000-'||lpad(i::text,12,'0'), 'bench-'||i||'@example.invalid',
        now(), 'Bench client '||i, now() FROM generate_series(1,${count}) AS s(i)`);
    await fixtureStage("MztName", () => db.$executeRaw`
      INSERT INTO "MztName"(key,name,"userId")
      SELECT 'bench_name_'||i, 'Bench_Name_'||i, '10000000-0000-4000-8000-'||lpad(i::text,12,'0')
      FROM generate_series(1,${count}) AS s(i)`);
    const plan = await db.plan.create({ data: { code: "benchmark", name: "Benchmark", deviceLimit: 3 } });
    await fixtureStage("Order", () => db.$executeRaw`
      INSERT INTO "Order"(id,"userId","planId","durationMonths","deviceLimit",currency,amount,"expiresAt","updatedAt")
      SELECT '20000000-0000-4000-8000-'||lpad(i::text,12,'0'),
        '10000000-0000-4000-8000-'||lpad(i::text,12,'0'), ${plan.id}, 1, 3, 'RUB',
        12000, now() + interval '30 minutes', now() FROM generate_series(1,${count}) AS s(i)`);
    await fixtureStage("Payment", () => db.$executeRaw`
      INSERT INTO "Payment"(id,"orderId",provider,"externalId","merchantReference",amount,currency,"updatedAt")
      SELECT '30000000-0000-4000-8000-'||lpad(i::text,12,'0'),
        '20000000-0000-4000-8000-'||lpad(i::text,12,'0'), 'PLATEGA', 'fixture-external-'||i,
        'fixture-invoice-'||i, 12000, 'RUB', now() FROM generate_series(1,${count}) AS s(i)`);
    await fixtureStage("AuthIdentity", () => db.$executeRaw`
      INSERT INTO "AuthIdentity"(id,"userId",provider,"providerId")
      SELECT '40000000-0000-4000-8000-'||lpad(i::text,12,'0'),
        '10000000-0000-4000-8000-'||lpad(i::text,12,'0'), 'TELEGRAM',
        (10000000+i)::text FROM generate_series(1,${count}) AS s(i)`);
    await fixtureStage("Subscription", () => db.$executeRaw`
      INSERT INTO "Subscription"(id,"userId")
      SELECT '50000000-0000-4000-8000-'||lpad(i::text,12,'0'),
        '10000000-0000-4000-8000-'||lpad(i::text,12,'0') FROM generate_series(1,${count}) AS s(i)`);
  }, { timeout: 180_000 }));
}, 300_000);

afterAll(async () => {
  await app?.close();
  await fixtureStage("teardown reset", () => resetDatabase(90_000));
}, 120_000);

const lookups = {
  mztName: `BENCH_NAME_${index}`, email: `bench-${index}@example.invalid`, displayName: `Bench client ${index}`,
  telegram: String(10_000_000 + index), order: id(2, index), subscription: id(5, index), payment: id(3, index),
  providerReference: `fixture-external-${index}`, merchantReference: `fixture-invoice-${index}`,
};

it.each(Object.entries(lookups))("finds exact %s references with a 100,000-row workload per entity", async (method, query) => {
  const times: number[] = [];
  for (let sample = 0; sample < 25; sample++) {
    const start = performance.now();
    const response = await api.post("/api/users/search", { query });
    const elapsed = performance.now() - start;
    expect(response.statusCode).toBe(200);
    expect(response.json().items.map((row: { id: string }) => row.id)).toEqual([id(1, index)]);
    if (sample >= 5) times.push(elapsed);
  }
  times.sort((a, b) => a - b);
  const p95 = times[Math.ceil(times.length * 0.95) - 1]!;
  console.log(`Customer search ${method}: p95 ${p95.toFixed(1)} ms (20 samples)`);
  expect(p95, method).toBeLessThan(2_000);
}, 60_000);

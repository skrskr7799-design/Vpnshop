import type { Prisma } from "@prisma/client";
import { afterAll, beforeAll, expect, it } from "vitest";
import { prisma } from "../../lib/prisma";
import { checkTestDatabase, resetDatabase } from "../../test/db";
import { as, buildTestAdminApp, createEnrolledAdmin } from "./admin.test-helpers";

const id = (prefix: number, index: number) => `${prefix}0000000-0000-4000-8000-${String(index).padStart(12, "0")}`;
const count = 100_000;
const batchSize = 10_000;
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

// Each range commits independently. No retries of uncertain commits, no ON CONFLICT,
// and no disabling foreign keys, indexes, WAL or durability settings.
async function fixtureRows(
  table: string,
  deadline: number,
  insert: (db: Prisma.TransactionClient, first: number, last: number) => Promise<number>,
) {
  let inserted = 0;
  await fixtureStage(table, async () => {
    for (let first = 1; first <= count; first += batchSize) {
      if (performance.now() >= deadline) throw new Error(`Fixture preparation budget exhausted before ${table} range ${first}`);
      const last = Math.min(count, first + batchSize - 1);
      const rows = await fixtureStage(`${table} ${first}-${last}`, () => prisma.$transaction(async db => {
        await checkTestDatabase(db);
        // Bound SQL inside the transaction rather than waiting only for Prisma's timer.
        await db.$executeRaw`SET LOCAL statement_timeout = '60s'`;
        await db.$executeRaw`SET LOCAL lock_timeout = '10s'`;
        const affected = await insert(db, first, last);
        expect(affected, `${table} range ${first}-${last}`).toBe(last - first + 1);
        return affected;
      }, { timeout: 75_000, maxWait: 5_000 }));
      inserted += rows;
    }
    expect(inserted, `${table} total committed fixture rows`).toBe(count);
  });
}

beforeAll(async () => {
  // Leave room for one bounded SQL transaction before the existing 300s hook deadline.
  const deadline = performance.now() + 210_000;
  await fixtureStage("reset", () => resetDatabase(90_000));
  app = await fixtureStage("build app", buildTestAdminApp);
  const actor = await fixtureStage("enroll admin", () => createEnrolledAdmin("benchmark-admin@example.invalid", "ADMIN"));
  api = as(app, actor.sessionToken);
  await fixtureStage("bulk fixtures", async () => {
    await fixtureRows("User", deadline, (db, first, last) => db.$executeRaw`
      INSERT INTO "User"(id,email,"emailVerifiedAt","displayName","updatedAt")
      SELECT '10000000-0000-4000-8000-'||lpad(i::text,12,'0'), 'bench-'||i||'@example.invalid',
        now(), 'Bench client '||i, now() FROM generate_series(${first},${last}) AS s(i)`);
    await fixtureRows("MztName", deadline, (db, first, last) => db.$executeRaw`
      INSERT INTO "MztName"(key,name,"userId")
      SELECT 'bench_name_'||i, 'Bench_Name_'||i, '10000000-0000-4000-8000-'||lpad(i::text,12,'0')
      FROM generate_series(${first},${last}) AS s(i)`);
    const plan = await fixtureStage("plan", () => prisma.$transaction(async db => {
      await checkTestDatabase(db);
      await db.$executeRaw`SET LOCAL statement_timeout = '10s'`;
      return db.plan.create({ data: { code: "benchmark", name: "Benchmark", deviceLimit: 3 } });
    }, { timeout: 15_000, maxWait: 5_000 }));
    await fixtureRows("Order", deadline, (db, first, last) => db.$executeRaw`
      INSERT INTO "Order"(id,"userId","planId","durationMonths","deviceLimit",currency,amount,"expiresAt","updatedAt")
      SELECT '20000000-0000-4000-8000-'||lpad(i::text,12,'0'),
        '10000000-0000-4000-8000-'||lpad(i::text,12,'0'), ${plan.id}, 1, 3, 'RUB',
        12000, now() + interval '30 minutes', now() FROM generate_series(${first},${last}) AS s(i)`);
    await fixtureRows("Payment", deadline, (db, first, last) => db.$executeRaw`
      INSERT INTO "Payment"(id,"orderId",provider,"externalId","merchantReference",amount,currency,"updatedAt")
      SELECT '30000000-0000-4000-8000-'||lpad(i::text,12,'0'),
        '20000000-0000-4000-8000-'||lpad(i::text,12,'0'), 'PLATEGA', 'fixture-external-'||i,
        'fixture-invoice-'||i, 12000, 'RUB', now() FROM generate_series(${first},${last}) AS s(i)`);
    await fixtureRows("AuthIdentity", deadline, (db, first, last) => db.$executeRaw`
      INSERT INTO "AuthIdentity"(id,"userId",provider,"providerId")
      SELECT '40000000-0000-4000-8000-'||lpad(i::text,12,'0'),
        '10000000-0000-4000-8000-'||lpad(i::text,12,'0'), 'TELEGRAM',
        (10000000+i)::text FROM generate_series(${first},${last}) AS s(i)`);
    await fixtureRows("Subscription", deadline, (db, first, last) => db.$executeRaw`
      INSERT INTO "Subscription"(id,"userId")
      SELECT '50000000-0000-4000-8000-'||lpad(i::text,12,'0'),
        '10000000-0000-4000-8000-'||lpad(i::text,12,'0') FROM generate_series(${first},${last}) AS s(i)`);
    if (performance.now() >= deadline) throw new Error("Fixture preparation budget exhausted before count verification");
    await fixtureStage("verify persisted counts", () => prisma.$transaction(async db => {
      await checkTestDatabase(db);
      await db.$executeRaw`SET LOCAL statement_timeout = '60s'`;
      const [rows] = await db.$queryRaw<{
        users: number; names: number; orders: number; payments: number; identities: number; subscriptions: number;
      }[]>`
        SELECT
          (SELECT count(*)::int FROM "User" WHERE id LIKE '10000000-0000-4000-8000-%') AS users,
          (SELECT count(*)::int FROM "MztName" WHERE "userId" LIKE '10000000-0000-4000-8000-%') AS names,
          (SELECT count(*)::int FROM "Order" WHERE id LIKE '20000000-0000-4000-8000-%') AS orders,
          (SELECT count(*)::int FROM "Payment" WHERE id LIKE '30000000-0000-4000-8000-%') AS payments,
          (SELECT count(*)::int FROM "AuthIdentity" WHERE id LIKE '40000000-0000-4000-8000-%') AS identities,
          (SELECT count(*)::int FROM "Subscription" WHERE id LIKE '50000000-0000-4000-8000-%') AS subscriptions`;
      expect(rows).toEqual({ users: count, names: count, orders: count, payments: count, identities: count, subscriptions: count });
      console.log("Customer search fixture: verified 600000 persisted rows");
    }, { timeout: 75_000, maxWait: 5_000 }));
  });
}, 300_000);

afterAll(async () => {
  try { await app?.close(); }
  finally { await fixtureStage("teardown reset", () => resetDatabase(90_000)); }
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

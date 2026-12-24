import { appendFileSync, readFileSync } from "node:fs";
import { availableParallelism, totalmem } from "node:os";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../app";
import { env } from "../config/env";
import { createSession } from "../modules/auth/session.service";
import { hashPassword, verifyPassword, verifyAgainstDummy } from "../modules/auth/password";
import { buildTestAdminApp, createEnrolledAdmin } from "../modules/admin/admin.test-helpers";
import { checkTestDatabase, resetDatabase } from "./db";
import { createUser } from "./factories";

// Bounded, in-process injections into disposable CI instances only.
// Never bind a socket, use a production URL, log a token or contact a provider.
const emit = (record: object) => {
  const line = JSON.stringify(record);
  console.log("RLP00 " + line);
  if (process.env.VPNSHOP_RLP_CGROUP === "rlp00.slice" && process.env.RLP00_OUTPUT) {
    appendFileSync(process.env.RLP00_OUTPUT, line + "\n", { mode: 0o600 });
  }
};
const round = (n: number) => Math.round(n * 1000) / 1000;
const quantiles = (samples: number[]) => {
  if (!samples.length) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  return [0.5, 0.95, 0.99, 1].map(p => round(sorted[Math.ceil(p * sorted.length) - 1]!));
};
function readOptional(path: string) {
  try { return readFileSync(path, "utf8").trim(); } catch { return null; }
}
function memory() {
  const m = process.memoryUsage();
  const pss = readOptional("/proc/self/smaps_rollup")?.match(/^Pss:\s+(\d+) kB$/m);
  return { rss: m.rss, heapUsed: m.heapUsed, external: m.external, pssKiB: pss ? Number(pss[1]) : null };
}
const groupPath = "/sys/fs/cgroup/rlp00.slice";
function groupSample() {
  if (process.env.VPNSHOP_RLP_CGROUP !== "rlp00.slice") return null;
  const read = (name: string) => readOptional(groupPath + "/" + name);
  return { cpu: read("cpu.stat"), memoryCurrent: Number(read("memory.current")), memoryEvents: read("memory.events"),
    memoryPressure: read("memory.pressure"), cpuPressure: read("cpu.pressure") };
}
function environment() {
  return { node: process.version, availableCPUs: availableParallelism(), hostMemoryBytes: totalmem(),
    cgroupCpuMax: readOptional("/sys/fs/cgroup/cpu.max"), cgroupMemoryMax: readOptional("/sys/fs/cgroup/memory.max"),
    uvThreadpoolSize: process.env.UV_THREADPOOL_SIZE ?? "default",
    sharedEnvelope: process.env.VPNSHOP_RLP_CGROUP === "rlp00.slice" ? {
      member: readOptional("/proc/self/cgroup")?.split("\n").some(line => line.startsWith("0::/rlp00.slice/")) ?? false,
      cpuMax: readOptional(groupPath + "/cpu.max"), memoryMax: readOptional(groupPath + "/memory.max"),
      swapMax: readOptional(groupPath + "/memory.swap.max"),
    } : null };
}
async function measure(name: string, count: number, width: number, action: (i: number) => Promise<number>) {
  const initial = memory(), initialGroup = groupSample();
  let peakGroupMemory = initialGroup?.memoryCurrent ?? null;
  let peakRss = initial.rss, peakHeap = initial.heapUsed;
  const sample = () => {
    const m = process.memoryUsage();
    peakRss = Math.max(peakRss, m.rss); peakHeap = Math.max(peakHeap, m.heapUsed);
  };
  const lag = monitorEventLoopDelay({ resolution: 10 });
  lag.enable();
  const timer = setInterval(() => {
    sample();
    if (peakGroupMemory !== null) {
      const current = readOptional(groupPath + "/memory.current");
      if (current !== null) peakGroupMemory = Math.max(peakGroupMemory, Number(current));
    }
  }, 20);
  const cpu = process.cpuUsage(), started = performance.now();
  const timings = new Map<number, number[]>();
  let next = 0;
  try {
    await Promise.all(Array.from({ length: Math.min(count, width) }, async () => {
      for (;;) {
        const i = next++;
        if (i >= count) break;
        const at = performance.now(), status = await action(i);
        const values = timings.get(status) ?? [];
        values.push(performance.now() - at); timings.set(status, values);
        sample();
      }
    }));
  } finally { clearInterval(timer); lag.disable(); }
  const elapsedMs = performance.now() - started, used = process.cpuUsage(cpu);
  const codes = Object.fromEntries([...timings].map(([status, values]) => [status, values.length]));
  const result = { name, count, width, codes, elapsedMs: round(elapsedMs),
    throughputPerSecond: round(count / elapsedMs * 1000),
    latencyMs: Object.fromEntries([...timings].map(([status, values]) => [status, quantiles(values)])),
    cpuMs: round((used.user + used.system) / 1000),
    eventLoopP99Ms: lag.count ? round(lag.percentile(99) / 1e6) : null,
    initial, peakRss, peakHeap, final: memory(), initialGroup, peakGroupMemory, finalGroup: groupSample() };
  emit(result);
  expect(Object.values(codes).reduce((a, b) => a + b, 0)).toBe(count);
  return result;
}
const shared = "192.0.2.10", proxy = "192.0.2.20";
const source = (i: number) => "198.51.100." + (i + 1);

it("RLP-00B measures authenticated source fairness and actual route inventory", async () => {
  await resetDatabase(); // asserts the existing disposable DB marker/role
  const host = environment();
  if (process.env.VPNSHOP_RLP_CGROUP === "rlp00.slice") {
    expect(host.sharedEnvelope?.member).toBe(true);
    const cpu = host.sharedEnvelope?.cpuMax?.split(/\s+/).map(Number);
    expect(cpu).toHaveLength(2);
    expect(cpu![0]).toBe(2 * cpu![1]!);
    expect(host.sharedEnvelope?.memoryMax).toBe("4294967296");
    expect(host.sharedEnvelope?.swapMax).toBe("0");
  }
  emit({ kind: "environment", ...host });
  const users: string[] = [];
  for (let i = 0; i < 20; i++) {
    const user = await createUser();
    users.push((await createSession(user, {})).accessToken);
  }
  const original = env.WEB_TRUSTED_PROXIES;
  async function web(trusted = false) {
    env.WEB_TRUSTED_PROXIES = trusted ? [proxy] : [];
    try { return await buildApp(); } finally { env.WEB_TRUSTED_PROXIES = original; }
  }
  const read = (app: FastifyInstance, actor: number, remoteAddress: string, forwarded?: string) =>
    app.inject({ url: "/api/auth/me", remoteAddress, cookies: { vpn_at: users[actor]! },
      ...(forwarded ? { headers: { "x-forwarded-for": forwarded } } : {}) });

  // Equal offered request counts per verified actor. This is a compressed
  // burst of a hypothetical 14 reads/tab, not a browser journey or paced load.
  for (const [actors, tabs, topology] of [
    [1, 1, "shared"], [5, 1, "shared"], [10, 1, "shared"], [20, 1, "shared"],
    [5, 2, "shared"], [10, 2, "shared"], [20, 1, "distinct"], [20, 1, "trusted-proxy"],
  ] as const) {
    const app = await web(topology === "trusted-proxy");
    try {
      await app.ready();
      if (actors === 1) {
        emit({ kind: "routeTree", realm: "public", tree: app.printRoutes({ commonPrefix: false, includeMeta: ["config"] }) });
      }
      expect((await read(app, 0, "203.0.113.1")).statusCode).toBe(200);
      const counts = Array.from({ length: actors }, () => 0);
      const count = actors * tabs * 14;
      const result = await measure("public-" + topology + "-" + actors + "x" + tabs, count, 8, async i => {
        const actor = i % actors;
        const response = await read(app, actor, topology === "shared" ? shared : topology === "trusted-proxy" ? proxy : source(actor),
          topology === "trusted-proxy" ? source(actor) : undefined);
        if (response.statusCode === 200) counts[actor]!++;
        if (response.statusCode === 429) {
          expect(response.json()).toEqual({ error: { code: "BAD_REQUEST" } });
          expect(Number(response.headers["retry-after"])).toBeGreaterThan(0);
        }
        return response.statusCode;
      });
      expect(result.elapsedMs).toBeLessThan(55_000); // keep the compressed batch within one window
      const admitted = topology === "shared" ? Math.min(count, 120) : count;
      expect(result.codes).toEqual(admitted === count ? { 200: count } : { 200: admitted, 429: count - admitted });
      emit({ kind: "fairness", topology, actors, tabs, offeredPerActor: tabs * 14,
        minAdmitted: Math.min(...counts), maxAdmitted: Math.max(...counts), zeroAdmitted: counts.filter(n => n === 0).length });
      if (topology === "shared" && count > 120) {
        const health = await app.inject({ url: "/api/health", remoteAddress: shared });
        const independent = await app.inject({ url: "/api/health", remoteAddress: "203.0.113.2" });
        // Historical baseline at earlier SHA was 429; RLP-05C corrects only probes.
        expect(health.statusCode).toBe(200);
        expect(independent.statusCode).toBe(200);
        emit({ kind: "probe", sameSource: health.statusCode, independentSource: independent.statusCode });
      }
    } finally { await app.close(); }
  }

  const owner = await createEnrolledAdmin("rlp-fixture@example.invalid", "OWNER");
  const admin = await buildTestAdminApp({ allowedCidrs: ["192.0.2.0/24", "203.0.113.0/24"] });
  try {
    await admin.ready();
    emit({ kind: "routeTree", realm: "admin", tree: admin.printRoutes({ commonPrefix: false, includeMeta: ["config"] }) });
    const staffRead = (remoteAddress: string) => admin.inject({ url: "/api/me", remoteAddress, cookies: { vpn_admin: owner.sessionToken } });
    expect((await staffRead("203.0.113.1")).statusCode).toBe(200);
    const result = await measure("admin-single-source", 320, 8, async () => (await staffRead(shared)).statusCode);
    expect(result.elapsedMs).toBeLessThan(55_000);
    expect(result.codes).toEqual({ 200: 300, 429: 20 });
    expect((await admin.inject({ url: "/health", remoteAddress: shared })).statusCode).toBe(200);
    expect((await admin.inject({ url: "/health", remoteAddress: "203.0.113.2" })).statusCode).toBe(200);
  } finally { await admin.close(); }
}, 120_000);

it("RLP-00B characterizes native password verification cost without changing parameters", async () => {
  await checkTestDatabase();
  const plain = "isolated-rlp-fixture-password";
  const hash = await hashPassword(plain);
  expect(await verifyPassword(hash, plain)).toBe(true);
  await verifyAgainstDummy(plain);
  for (const width of [1, 2, 4, 8]) {
    for (let repeat = 1; repeat <= 2; repeat++) {
      await sleep(100);
      const result = await measure("argon-mixed-" + width + "-r" + repeat, 16, width, async i => {
        if (i % 2) await verifyAgainstDummy(plain);
        else expect(await verifyPassword(hash, plain)).toBe(true);
        return 200;
      });
      expect(result.codes).toEqual({ 200: 16 });
    }
  }
}, 120_000);

it("RLP-00B measures authenticated reads competing with native password work", async () => {
  await resetDatabase();
  const tokens: string[] = [];
  for (let i = 0; i < 8; i++) tokens.push((await createSession(await createUser(), {})).accessToken);
  const plain = "isolated-rlp-overlap-password";
  const hash = await hashPassword(plain);
  expect(await verifyPassword(hash, plain)).toBe(true);
  await verifyAgainstDummy(plain);
  // Alternate order to expose warmup/GC sensitivity; no production requests,
  // real provider traffic, or full login/credential mutation in this fixture.
  for (const [repeat, widths] of [[1, [0, 1, 2, 4, 8]], [2, [8, 4, 2, 1, 0]]] as const) {
    for (const width of widths) {
      const app = await buildApp();
      try {
        await app.ready();
        const read = async (i: number) => {
          const actor = i % tokens.length;
          return (await app.inject({ url: "/api/auth/me", remoteAddress: source(actor),
            cookies: { vpn_at: tokens[actor]! } })).statusCode;
        };
        for (let i = 0; i < tokens.length; i++) expect(await read(i)).toBe(200);
        const label = "overlap-" + width + "-r" + repeat;
        await sleep(100);
        const started = performance.now();
        const reads = measure(label + "-reads", 240, 8, read);
        const hashes = width ? measure(label + "-hash", 64, width, async i => {
          if (i % 2) await verifyAgainstDummy(plain);
          else expect(await verifyPassword(hash, plain)).toBe(true);
          return 200;
        }) : Promise.resolve(null);
        const [readResult, hashResult] = await Promise.all([reads, hashes]);
        expect(readResult.codes).toEqual({ 200: 240 });
        if (hashResult) expect(hashResult.codes).toEqual({ 200: 64 });
        emit({ kind: "overlap", label, elapsedMs: round(performance.now() - started), readMs: readResult.elapsedMs,
          hashMs: hashResult?.elapsedMs ?? null });
      } finally { await app.close(); }
    }
  }
}, 120_000);

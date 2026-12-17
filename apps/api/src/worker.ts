import { inspectPanel, type PanelReport } from "./modules/remnawave/panel-health";
import { serviceLogger } from "./lib/telemetry";
import { databaseReady } from "./modules/health/health.routes";
import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { z } from "zod";
import { stagingPanel } from "./config/staging-panel";
import { panelSettings } from "./config/panel-env";
import { prisma } from "./lib/prisma";
import { DEFAULT_LEASE_MS } from "./modules/fulfillment/fulfillment.constants";
import { writeWorkerHeartbeat } from "./modules/fulfillment/worker-heartbeat";
import { createFulfillmentWorker } from "./modules/fulfillment/fulfillment.worker";
import { RemnawaveClient } from "./modules/remnawave/remnawave.client";

const settings = z.object({

  WORKER_HEALTH_HOST: z.string().default("127.0.0.1"),
  WORKER_HEALTH_PORT: z.coerce.number().int().min(1).max(65535).default(3002),
  WORKER_DRAIN_MS: z.coerce.number().int().min(100).max(300_000).default(55_000),
  WORKER_LEASE_MS: z.coerce.number().int().min(3000).max(600_000).default(DEFAULT_LEASE_MS),
  WORKER_HTTP_TIMEOUT_MS: z.coerce.number().int().positive().max(120_000).default(20_000),
}).refine(v => v.WORKER_HTTP_TIMEOUT_MS + 250 < v.WORKER_LEASE_MS, "HTTP deadline must fit inside lease").safeParse(process.env);
if (!settings.success) throw new Error("Invalid worker configuration: " +
  settings.error.issues.map(i => i.path.join(".") || i.message).join(", "));
const config = settings.data;
const probes = Fastify({ logger: serviceLogger("worker"), disableRequestLogging: true });
const staging = stagingPanel(config.WORKER_HTTP_TIMEOUT_MS);
let report: PanelReport | undefined;
let nextPanelCheck = 0;
async function stagingReady() {
  if (!staging) return false;
  if (Date.now() >= nextPanelCheck) {
    report = await inspectPanel(staging.client, staging.squads, report?.lastSuccess ?? null);
    if (report.reason) probes.log.warn({ reasonCode: report.reason }, "Remnawave operations paused");
    nextPanelCheck = Date.now() + (report.reason ? 60_000 : 300_000);
  }
  return report?.reason === null;
}
if (staging) probes.get("/panel", async () => report ?? { status: "pending" });
const legacy = process.env.NODE_ENV === "test" && process.env.REMNAWAVE_ENABLED !== "false" && !staging ? z.object(panelSettings).parse(process.env) : undefined;
const worker = createFulfillmentWorker({
  // External operations require explicit revision mode.
  panel: staging?.panel,
  panelReady: staging ? stagingReady : undefined,
  waitForSquadProfile: !!staging,
  scheduled: !legacy,
  api: legacy && new RemnawaveClient({
    baseUrl: legacy.REMNAWAVE_URL, token: legacy.REMNAWAVE_TOKEN, apiKey: legacy.REMNAWAVE_API_KEY,
    trustedProxyHeaders: legacy.REMNAWAVE_TRUSTED_PROXY_HEADERS, timeoutMs: config.WORKER_HTTP_TIMEOUT_MS,
  }),
  internalSquadUuids: legacy?.REMNAWAVE_INTERNAL_SQUAD_UUIDS ?? [],
  leaseMs: config.WORKER_LEASE_MS,
  log: probes.log,
});
probes.get("/health", async () => ({ status: "alive" }));
probes.get("/ready", async (_req, reply) => {
  const state = worker.status();
  const ready = state.ready && await databaseReady();
  return reply.code(ready ? 200 : 503).send({ ...state, ready });
});

const heartbeatId = randomUUID();
async function reportHeartbeat(ready: boolean) {
  try { await writeWorkerHeartbeat(heartbeatId, ready); } catch { probes.log.warn("Worker heartbeat is unavailable"); }
}
const heartbeat = setInterval(() => { if (!draining) void reportHeartbeat(worker.status().ready); }, 15_000);
heartbeat.unref();

let draining = false;
async function shutdown() {
  if (draining) return;
  draining = true;
  const deadline = setTimeout(() => {
    probes.log.warn("Drain deadline exceeded, active lease will expire");
    process.exit(1);
  }, config.WORKER_DRAIN_MS);
  try {
    clearInterval(heartbeat);
    await worker.stop();
    await reportHeartbeat(false);
    await probes.close();
    await prisma.$disconnect();
  } finally {
    clearTimeout(deadline);
  }
}
await probes.listen({ host: config.WORKER_HEALTH_HOST, port: config.WORKER_HEALTH_PORT });
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
worker.start();

import { panelHttp } from "./lib/integration-metrics";
import { startMetrics, serviceLogger } from "./lib/telemetry";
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
const legacy = process.env.NODE_ENV === "test" && process.env.REMNAWAVE_ENABLED !== "false" && !staging ? z.object(panelSettings).parse(process.env) : undefined;
const worker = createFulfillmentWorker({
  // Panel integration is explicit. Default runtime processes local period boundaries only.
  panel: staging?.panel,
  panelReady: staging ? () => staging.readiness.check(probes.log) : undefined,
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
if (staging) probes.get("/panel", async () => staging.readiness.report ?? { status: "pending" });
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
let reporting: Promise<void> | undefined;
const heartbeat = setInterval(() => {
  if (draining || reporting) return;
  reporting = reportHeartbeat(worker.status().ready).finally(() => { reporting = undefined; });
}, 15_000);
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
    await Promise.all([worker.stop(), reporting]);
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
await startMetrics(() => {
  const state = worker.status();
  const report = staging?.readiness.report;
  return [
    panelHttp.render(),
    "mzt_worker_progress_ready " + Number(state.ready),
    "mzt_worker_listener_fallback " + Number(state.listener === "fallback"),
    "mzt_panel_admitted " + Number(staging?.readiness.current() ?? false),
    "mzt_panel_route_current " + Number(staging?.client.routeVerified ?? false),
    "mzt_panel_check_ok " + (report ? Number(!report.reason) : -1),
    "mzt_panel_last_success_timestamp_seconds " + (report?.lastSuccess ? Date.parse(report.lastSuccess)/1000 : -1),
  ].join("\n") + "\n";
});
worker.start();

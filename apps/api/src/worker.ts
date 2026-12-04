import { serviceLogger } from "./lib/telemetry";
import { databaseReady } from "./modules/health/health.routes";
import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import { z } from "zod";
import { stagingPanel } from "./config/staging-panel";
import { panelSettings } from "./config/panel-env";
import { prisma } from "./lib/prisma";
import { DEFAULT_LEASE_MS } from "./modules/fulfillment/fulfillment.constants";
import { createFulfillmentWorker } from "./modules/fulfillment/fulfillment.worker";
import { deliverCampaignBatch } from "./modules/admin/audience-campaigns";
import { publishDueOffers } from "./modules/commerce/offer-publications";
import { refreshDueAssignments } from "./modules/subscriptions/store";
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
let panelVerified = false;
let nextPanelCheck = 0;
async function stagingReady() {
  if (!staging) return false;
  if (Date.now() < nextPanelCheck) return panelVerified;
  panelVerified = false;
  try {
    const metadata = await staging.client.getMetadata();
    if (metadata.version !== "3.4.9") {
      probes.log.warn({ reasonCode: "PANEL_CONTRACT_MISMATCH" }, "Remnawave operations paused");
      return false;
    }
    const known = await staging.client.listInternalSquads();
    panelVerified = staging.squads.every(id => known.some(squad => squad.uuid.toLowerCase() === id));
    if (!panelVerified) probes.log.warn({ reasonCode: "PANEL_SQUAD_UNKNOWN" }, "Remnawave operations paused");
    return panelVerified;
  } catch {
    probes.log.warn({ reasonCode: "PANEL_CHECK_UNAVAILABLE" }, "Remnawave operations paused");
    return false;
  } finally {
    nextPanelCheck = Date.now() + (panelVerified ? 5 * 60_000 : 60_000);
  }
}
const legacy = process.env.NODE_ENV === "test" && process.env.REMNAWAVE_ENABLED !== "false" && !staging ? z.object(panelSettings).parse(process.env) : undefined;
const worker = createFulfillmentWorker({
  // Staging is explicit. Default runtime processes local period boundaries only.
  panel: staging?.panel,
  panelReady: staging ? stagingReady : undefined,
  waitForSquadProfile: !!staging,
  maintenance: legacy ? undefined : async () => {
    if (!await databaseReady()) throw new Error("SCHEMA_NOT_READY");
    const refreshed = await refreshDueAssignments(20, !!staging);
    return refreshed + await publishDueOffers() + await deliverCampaignBatch();
  },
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
  try {
    const [clock] = await prisma.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AT TIME ZONE 'UTC' AS now`;
    const observedAt = clock!.now;
    await prisma.$executeRaw`
      INSERT INTO "WorkerHeartbeat" (id, "observedAt", ready, "readyChangedAt")
      VALUES (${heartbeatId}, ${observedAt}, ${ready}, ${observedAt})
      ON CONFLICT (id) DO UPDATE SET
        "observedAt" = excluded."observedAt",
        ready = excluded.ready,
        "readyChangedAt" = CASE WHEN "WorkerHeartbeat".ready = excluded.ready
          THEN coalesce("WorkerHeartbeat"."readyChangedAt", excluded."readyChangedAt") ELSE excluded."readyChangedAt" END
      WHERE "WorkerHeartbeat"."observedAt" <= excluded."observedAt"`;
    await prisma.workerHeartbeat.deleteMany({ where: { observedAt: { lt: new Date(+observedAt - 86_400_000) } } });
  } catch { probes.log.warn("Worker heartbeat is unavailable"); }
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

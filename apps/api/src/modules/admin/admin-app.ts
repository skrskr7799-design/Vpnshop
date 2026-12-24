import { metricsRoutes } from "./routes/metrics.routes";
import { inventoryCommands, inventoryRoutes } from "./panel-inventory.routes";
import { audienceCommands, audienceRoutes } from "./audience";
import { addHttpTelemetry, serviceLogger, telemetryRequestId, startMetrics } from "../../lib/telemetry";
import { createHealthRoutes, setDrain } from "../health/health.routes";
import { staffNotificationRoutes } from "./routes/notification.routes";
import { staffSupportRoutes } from "../support/support.routes";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import ipaddr from "ipaddr.js";
import Fastify, { type RouteOptions } from "fastify";
import { runtimeMetadata } from "../../config/product";
import { env, isProd } from "../../config/env";
import { AppError } from "../../lib/errors";
import { createReadAdmission } from "../../lib/read-admission";
import { renderAdmissionMetrics } from "../../lib/admission-metrics";
import { passwordAdmissionSnapshot } from "../auth/password";
import { registerErrorHandler } from "../../lib/error-handler";
import { registerCommandProtocol } from "./commands";
import { staffCommands, staffRoutes } from "./staff";
import { createIpGuard } from "./admin.ip-guard";
import { explicitPublicAdminAccess } from "../../config/proxy";
import { adminAuditRoutes } from "./routes/audit.routes";
import { staffPasskeyRoutes } from "../passkeys/staff.routes";
import { adminAuthRoutes } from "./routes/auth.routes";
import { adminDashboardRoutes, type DashboardDeps } from "./routes/dashboard.routes";
import { adminReadRoutes, adminJobsReadRoutes } from "./routes/read.routes";
import { registerStoreRoutes } from "./routes/store.routes";
import type { AssignmentPanel } from "../remnawave/remnawave.assignment";
import { panelAccessCommands, storeCommands } from "./store-commands";
import { supportCommands } from "../support/support.service";
import { adminPlansRoutes } from "./routes/plans.routes";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export type AdminAppOptions = DashboardDeps & {
  /** Disposable research only; never configured in the deployed entrypoint. */
  researchRouteObserver?: (route: RouteOptions) => void;
  researchAdmissionClock?: () => number;
  researchMetricsObserver?: (scrape: () => string) => void;
  assignmentPanel?: AssignmentPanel;
  /** Для тестов: переопределяет ADMIN_ALLOWED_CIDRS */
  allowedCidrs?: string[];
  /** Для тестов: выключить логирование */
  logger?: boolean;
};

// Отдельный сервер админки: своя кука, свой origin, свой порт. Публичный API этих маршрутов не содержит вообще.
export async function buildAdminApp(options: AdminAppOptions) {
  if ((options.researchRouteObserver || options.researchAdmissionClock || options.researchMetricsObserver) && env.NODE_ENV !== "test") throw new Error("Research route observer is test-only");
  const cidrs = options.allowedCidrs ?? env.ADMIN_ALLOWED_CIDRS;
  const origin = new URL(env.ADMIN_ORIGIN);
  if (isProd && (!cidrs.length || origin.protocol !== "https:" || origin.origin !== env.ADMIN_ORIGIN ||
      origin.hostname === new URL(env.WEB_ORIGIN).hostname)) {
    throw new Error("Admin requires a dedicated HTTPS origin and a nonempty production CIDR allowlist");
  }
  for (const entry of env.ADMIN_TRUSTED_PROXIES) {
    if (!ipaddr.isValid(entry)) {
      const [, prefix] = ipaddr.parseCIDR(entry);
      if (prefix === 0) throw new Error("An unrestricted admin proxy range is forbidden");
    }
  }
  const app = Fastify({
    disableRequestLogging: true,
    // Не доверяем X-Forwarded-For по умолчанию: иначе IP-фильтр обходится подделкой заголовка
    trustProxy: env.ADMIN_TRUSTED_PROXIES.length ? env.ADMIN_TRUSTED_PROXIES : false,
    logger: options.logger === false ? false : serviceLogger("admin-api"),
    genReqId: telemetryRequestId,
  });
  if (options.researchRouteObserver) app.addHook("onRoute", options.researchRouteObserver);
  const admission = env.READ_ADMISSION_MODE === "verified-read-v1"
    ? createReadAdmission("admin", options.researchAdmissionClock) : null;
  if (admission) app.addHook("onRoute", admission.observe);
  const metrics = addHttpTelemetry(app, () => renderAdmissionMetrics(admission?.snapshot() ?? null, passwordAdmissionSnapshot()));
  options.researchMetricsObserver?.(metrics);
  app.addHook("onListen", async () => startMetrics(metrics));
  registerErrorHandler(app);
  setDrain(app);

  await app.register(helmet);
  await app.register(cors, { origin: env.ADMIN_ORIGIN, credentials: true });
  await app.register(cookie);
  await app.register(rateLimit, { global: true, max: 300, timeWindow: "1 minute" });
  app.decorateRequest("admin", null);

  const publicInternet = options.allowedCidrs === undefined && explicitPublicAdminAccess(env.ADMIN_ACCESS_MODE, cidrs);
  const ipAllowed = createIpGuard(publicInternet ? [] : cidrs);

  const healthRoutes = createHealthRoutes(options.researchAdmissionClock);
  await app.register(healthRoutes);

  // Чужому адресу админка отвечает как несуществующая
  app.addHook("onRequest", async (req) => {
    if (req.routeOptions.url === "/health" || req.routeOptions.url === "/ready") return;
    if (req.raw.socket.localAddress?.replace(/^::ffff:/, "") === "172.30.77.11") throw new AppError(404, "NOT_FOUND");
    if (!ipAllowed(req.ip)) throw new AppError(404, "NOT_FOUND");
  });
  // CSRF: изменяющие запросы только с нашего фронта (вдобавок к SameSite=Strict)
  app.addHook("onRequest", async (req) => {
    if (SAFE_METHODS.has(req.method)) return;
    if (req.headers.origin !== env.ADMIN_ORIGIN) throw new AppError(403, "BAD_ORIGIN");
  });
  // Ответы админки не кэшируются нигде
  app.addHook("onSend", async (_req, reply) => {
    reply.header("Cache-Control", "no-store");
  });

  await app.register(
    async (api) => {
      api.get("/config", (_req, reply) => reply.header("Cache-Control", "no-store").send(runtimeMetadata(env)));
      const execute = registerCommandProtocol(api, { ...staffCommands, ...storeCommands, ...audienceCommands, ...inventoryCommands(options.assignmentPanel), ...panelAccessCommands(options.assignmentPanel), ...supportCommands });
      registerStoreRoutes(api, execute, options.assignmentPanel);
      await api.register(staffRoutes);
      await api.register(healthRoutes);
      await api.register(adminAuthRoutes);
      await api.register(staffPasskeyRoutes, { prefix: "/auth/staff-passkeys" });
      await api.register(metricsRoutes);
      await api.register(adminDashboardRoutes, { panel: options.panel });
      await api.register(adminPlansRoutes);
      await api.register(audienceRoutes);
      await api.register(inventoryRoutes, { panel: options.assignmentPanel });
      await api.register(adminReadRoutes, { panel: options.assignmentPanel });
      await api.register(adminJobsReadRoutes);
      await api.register(adminAuditRoutes);
      await api.register(staffSupportRoutes);
      await api.register(staffNotificationRoutes);
    },
    { prefix: "/api" },
  );

  return app;
}

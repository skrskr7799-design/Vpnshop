import { registrationStatus } from "./modules/auth/registration-policy";
import { customerPasskeyRoutes } from "./modules/passkeys/customer.routes";
import { prisma } from "./lib/prisma";
import { addHttpTelemetry, serviceLogger, telemetryRequestId, startMetrics } from "./lib/telemetry";
import { ownerSupportRoutes } from "./modules/support/support.routes";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type RouteOptions } from "fastify";
import { paymentRestriction, publicConfig } from "./config/product";
import { env } from "./config/env";
import { AppError } from "./lib/errors";
import { createReadAdmission } from "./lib/read-admission";
import { renderAdmissionMetrics } from "./lib/admission-metrics";
import { passwordAdmissionSnapshot } from "./modules/auth/password";
import { registerErrorHandler } from "./lib/error-handler";
import { authRoutes } from "./modules/auth/auth.routes";
import { commerceRoutes } from "./modules/commerce/commerce.routes";
import { createHealthRoutes, setDrain } from "./modules/health/health.routes";
import { ownerNoticeRoutes } from "./modules/notifications/customer-notices";
import { oauthRoutes } from "./modules/oauth/oauth.routes";
import { loadProviders } from "./modules/oauth/providers";
import { paymentFixture, paymentWebhookRoutes } from "./modules/payments/payments.routes";
import type { AssignmentPanel } from "./modules/remnawave/remnawave.assignment";
import type { PaymentProviderAdapter } from "./modules/payments/provider";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export async function buildApp(options: { payments?: PaymentProviderAdapter; panel?: AssignmentPanel; researchRouteObserver?: (route: RouteOptions) => void; researchAdmissionClock?: () => number; researchMetricsObserver?: (scrape: () => string) => void } = {}) {
  if ((options.researchRouteObserver || options.researchAdmissionClock || options.researchMetricsObserver) && env.NODE_ENV !== "test") throw new Error("Research route observer is test-only");
  const payments = paymentFixture(options.payments);
  if (env.PAYMENTS_ENABLED && env.NODE_ENV !== "test") throw new Error("Payments require an admitted provider contract");
  const providers = loadProviders();
  const panel = env.REMNAWAVE_ENABLED === false ? undefined : options.panel;
  const restriction = () => paymentRestriction(env, { provider: !!payments, panel: !!panel });
  const configuration = async () => {
    const allowed = await registrationStatus(prisma);
    const registrationMethods = { email: allowed.email, google: allowed.google && providers.has("google"),
      telegram: allowed.telegram && providers.has("telegram") };
    return publicConfig(env, {
    registration: Object.values(registrationMethods).some(Boolean), registrationMethods,
    support: env.SUPPORT_ENABLED && !env.MAINTENANCE_MODE,
    payments: !restriction() && !!payments, maintenance: env.MAINTENANCE_MODE,
    google: providers.has("google"), telegram: providers.has("telegram"),
  });
  };
  const app = Fastify({
    // за reverse proxy: корректный IP клиента для rate limit и аудита
    trustProxy: env.WEB_TRUSTED_PROXIES.length ? env.WEB_TRUSTED_PROXIES : false,
    disableRequestLogging: true,
    logger: serviceLogger("public-api"),
    genReqId: telemetryRequestId,
  });

  if (options.researchRouteObserver) app.addHook("onRoute", options.researchRouteObserver);
  const admission = env.READ_ADMISSION_MODE === "verified-read-v1"
    ? createReadAdmission("public", options.researchAdmissionClock) : null;
  if (admission) app.addHook("onRoute", admission.observe);
  const metrics = addHttpTelemetry(app, () => renderAdmissionMetrics(admission?.snapshot() ?? null, passwordAdmissionSnapshot()));
  options.researchMetricsObserver?.(metrics);
  app.addHook("onListen", async () => startMetrics(metrics));
  setDrain(app);
  await app.register(helmet);
  await app.register(cors, { origin: env.WEB_ORIGIN, credentials: true });
  await app.register(cookie, { secret: env.COOKIE_SECRET });
  await app.register(rateLimit, { global: true, max: 120, timeWindow: "1 minute" });

  app.decorateRequest("auth", null);

  registerErrorHandler(app);

  // Всё, что вызывает браузер с куками, живёт под /api.
  await app.register(async hook => { paymentWebhookRoutes(hook, payments); });
  await app.register(
    async (api) => {
      // CSRF: на изменяющих запросах Origin обязан совпасть с нашим фронтом.
      // Вместе с SameSite=Lax и приёмом только application/json этого достаточно.
      api.addHook("onRequest", async (req) => {
        if (SAFE_METHODS.has(req.method)) return;
        if (req.headers.origin !== env.WEB_ORIGIN) throw new AppError(403, "BAD_ORIGIN");
      });

      api.get("/config", async (_req, reply) => reply.header("Cache-Control", "no-store").send(await configuration()));
      await api.register(createHealthRoutes(options.researchAdmissionClock));
      await api.register(ownerSupportRoutes);
      await api.register(ownerNoticeRoutes);
      await api.register(commerceRoutes, { payments, panel, restriction });
      await api.register(authRoutes, { prefix: "/auth", panel });
      await api.register(customerPasskeyRoutes, { prefix: "/auth/passkeys" });
      await api.register(oauthRoutes, { prefix: "/auth/oauth", providers });
    },
    { prefix: "/api" },
  );

  return app;
}

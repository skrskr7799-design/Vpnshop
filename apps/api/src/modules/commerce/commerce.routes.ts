import { renewalBlock, requireRenewable } from "../subscriptions/term";
import { periodTail } from "../subscriptions/store";
import { catalogQuerySchema, checkoutBodySchema, checkoutKeySchema, orderParamsSchema } from "@vpn/shared";
import type { FastifyPluginAsync } from "fastify";
import { AppError } from "../../lib/errors";
import { keysetQuery } from "../../lib/keyset";
import { listOrders, listPayments, listPeriods, orderProjection, subscriptionOverview } from "../account/projections";
import { lockIdentityOwner, requireLiveFamily } from "../auth/session.service";
import { prisma } from "../../lib/prisma";
import { authenticate } from "../auth/authenticate";
import { paymentOwnerRoutes } from "../payments/payments.routes";
import { ProviderRegistry, type CheckoutSource } from "../payments/registry";
import { getCurrentUser } from "../auth/auth.service";
import { enqueuePanelAccess, panelAccessInput, panelAccessStatus } from "../fulfillment/panel-access-actions";
import { subscriptionDevices, subscriptionLink } from "../fulfillment/subscription-access";
import type { AssignmentPanel } from "../remnawave/remnawave.assignment";
import { computeTargetExpireAt } from "../remnawave/remnawave.dates";
import { dbNow, requireCurrentOffer, toOffer } from "./offers";
import { checkout, ownerOrder, snapshot } from "./orders";
import { issuanceConfigurationBlocked, requireIssuanceConfiguration } from "./purchase-admission";

export const commerceRoutes: FastifyPluginAsync<{ payments?: CheckoutSource; panel?: AssignmentPanel; restriction: () => string | undefined }> = async (app, { payments, panel, restriction }) => {
  app.get("/plans", async (req, reply) => {
    const { currency } = catalogQuerySchema.parse(req.query);
    const [versions, asOf] = await prisma.$transaction(async db => [
      await db.offerVersion.findMany({
        where: { currency, withdrawnAt: null, offer: { isActive: true, plan: { isActive: true } } },
        include: { offer: { select: { planId: true } } },
        orderBy: [{ offer: { plan: { sortOrder: "asc" } } }, { offer: { plan: { code: "asc" } } },
          { durationMonths: "asc" }, { currency: "asc" }, { id: "asc" }],
      }),
      await dbNow(db),
    ], { isolationLevel: "RepeatableRead" });
    reply.header("Cache-Control", "no-store");
    return { offers: versions.map(version => toOffer(version, version.offer.planId)), asOf: asOf.toISOString() };
  });

  app.register(async orders => {
    orders.addHook("onRequest", async (_req, reply) => { reply.header("Cache-Control", "private, no-store").header("Referrer-Policy", "no-referrer"); });
    orders.addHook("preHandler", async req => {
      await authenticate(req);
      await getCurrentUser(req.auth!.userId);
    });

    paymentOwnerRoutes(orders, payments, restriction);

    orders.post("/me/subscription/access", {
      bodyLimit: 1024, config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
    }, async (req, reply) => {
      if (req.body !== undefined && (typeof req.body !== "object" || req.body === null ||
          Array.isArray(req.body) || Object.keys(req.body).length)) throw new AppError(400, "VALIDATION_ERROR");
      reply.header("Referrer-Policy", "no-referrer");
      const link = await subscriptionLink(req.auth!.userId, panel);
      await requireLiveFamily(req.auth!);
      return link;
    });

    orders.post("/orders", async (req, reply) => {
      const { offerVersionId } = checkoutBodySchema.parse(req.body);
      const key = checkoutKeySchema.parse(req.headers["idempotency-key"]);
      const order = await checkout(req.auth!.userId, key, offerVersionId, restriction, true);
      return reply.code(201).send({ orderId: order.id, snapshot: snapshot(order), expiresAt: order.expiresAt.toISOString() });
    });

    orders.get("/me/subscription", req => subscriptionOverview(req.auth!.userId, panel));
    orders.get("/me/subscription/devices", {
      config: { rateLimit: { max: 12, timeWindow: "1 minute" } },
    }, async req => {
      const devices = await subscriptionDevices(req.auth!.userId, panel);
      await requireLiveFamily(req.auth!);
      return devices;
    });
    orders.get("/me/subscription/management", async req => {
      const status = await panelAccessStatus(prisma, req.auth!.userId, panel);
      await requireLiveFamily(req.auth!);
      return status;
    });
    orders.post("/me/subscription/management", {
      bodyLimit: 1024, config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
    }, async (req, reply) => {
      const blocked = restriction();
      if (blocked === "MAINTENANCE_MODE") throw new AppError(503, blocked);
      const key = checkoutKeySchema.parse(req.headers["idempotency-key"]);
      const input = panelAccessInput.parse(req.body);
      const auth = req.auth!;
      const action = await prisma.$transaction(async db => {
        await lockIdentityOwner(db, auth.userId);
        await requireLiveFamily(auth, db);
        return enqueuePanelAccess(db, auth.userId, key, input, true, panel);
      });
      return reply.code(202).send(action);
    });
    orders.get("/me/subscription/renewal", async req => {
      const { offerVersionId } = checkoutBodySchema.parse(req.query);
      const userId = req.auth!.userId;
      return prisma.$transaction(async db => {
        const version = await requireCurrentOffer(db, offerVersionId);
        const subscription = await db.subscription.findUnique({ where: { userId }, select: { id: true, legacyUnverified: true } });
        if (subscription?.legacyUnverified) throw new AppError(409, "LEGACY_ACCESS_UNVERIFIED");
        await requireIssuanceConfiguration(db, userId);
        await requireRenewable(db, userId, version.deviceLimit);
        const tail = subscription && await periodTail(db, subscription.id);
        const now = await dbNow(db);
        return { estimatedEndAt: computeTargetExpireAt(tail?.endAt ?? null, version.durationMonths, now).toISOString() };
      }, { isolationLevel: "RepeatableRead" });
    });
    orders.get("/me/subscription/periods", req => {
      const { limit, cursor } = keysetQuery.parse(req.query);
      return listPeriods(req.auth!.userId, limit, cursor);
    });
    orders.get("/orders", req => {
      const { limit, cursor } = keysetQuery.parse(req.query);
      return listOrders(req.auth!.userId, limit, cursor);
    });
    orders.get("/orders/:id/payments", req => {
      const { id } = orderParamsSchema.parse(req.params);
      const { limit, cursor } = keysetQuery.parse(req.query);
      return listPayments(req.auth!.userId, id, limit, cursor);
    });

    orders.get("/orders/:id", async req => {
      const { id } = orderParamsSchema.parse(req.params);
      const order = await ownerOrder(req.auth!.userId, id);
      if (!order) throw new AppError(404, "NOT_FOUND");
      const now = await dbNow(prisma);
      const open = !!payments && !restriction() && order.status === "PENDING" && order.expiresAt > now &&
        order.currency === "RUB" && order.offerVersionId !== null &&
        !await issuanceConfigurationBlocked(prisma, req.auth!.userId) &&
        !await renewalBlock(prisma, req.auth!.userId, now, order.deviceLimit);
      const activeAttempt = open && await prisma.payment.findFirst({
        where: { orderId: id, OR: [
          { status: { notIn: ["FAILED", "EXPIRED", "CANCELED"] } }, { externalId: { not: null } },
        ] }, select: { id: true },
      });
      const allowedChannels = !open ? [] : payments instanceof ProviderRegistry
        ? [...new Set((await payments.candidates(prisma,order.currency,order.amount,"WEB")).flatMap(r=>r.config.methods))]
        : payments.channels;
      return {
        ...await orderProjection(req.auth!.userId, id, now), allowedChannels, canStartPayment: open && allowedChannels.length>0 && !activeAttempt,
      };
    });
  });
};

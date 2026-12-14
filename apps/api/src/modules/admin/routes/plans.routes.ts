import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { AppError } from "../../../lib/errors";
import { keysetQuery, keysetPage, keysetWhere, newestFirst } from "../../../lib/keyset";
import { prisma } from "../../../lib/prisma";
import { requireAdmin } from "../admin.middleware";

const planParams = z.strictObject({ id: z.uuid() });

const versionFields = { id: true, planPriceId: true, version: true, name: true, amount: true, currency: true,
  deviceLimit: true, durationMonths: true, publishedAt: true, withdrawnAt: true } as const;
const publicationFields = { id: true, status: true, createdAt: true, dueAt: true, finishedAt: true, name: true,
  amountMinor: true, currency: true, durationMonths: true, deviceLimit: true, offerVersionId: true } as const;

export const adminPlansRoutes: FastifyPluginAsync = async (app) => {
  app.get("/plans", { preHandler: requireAdmin("plans:read") }, async req => {
    const { cursor, limit, active } = keysetQuery.extend({ active: z.enum(["true", "false"]).optional() }).parse(req.query);
    const scope = "admin-plans:" + (active ?? "all");
    const rows = await prisma.plan.findMany({ where: {
      isActive: active === undefined ? undefined : active === "true", ...keysetWhere(scope, cursor),
    }, orderBy: newestFirst, take: limit + 1, select: {
      id: true, code: true, name: true, deviceLimit: true, isActive: true, sortOrder: true, revision: true, createdAt: true,
    } });
    return keysetPage(scope, rows, limit, row => row);
  });

  app.get("/plans/:id/versions", { preHandler: requireAdmin("plans:read") }, async req => {
    const { id } = planParams.parse(req.params);
    const { cursor, limit } = keysetQuery.parse(req.query);
    const scope = "admin-plan-versions:" + id;
    const where = keysetWhere(scope, cursor);
    return prisma.$transaction(async db => {
      const plan = await db.plan.findUnique({ where: { id } });
      if (!plan) throw new AppError(404, "PLAN_NOT_FOUND");
      // One current version per price (OfferVersion_one_current), independent of history depth.
      const current = await db.offerVersion.findMany({
        where: { offer: { planId: id }, withdrawnAt: null },
        orderBy: [{ durationMonths: "asc" }, { currency: "asc" }, { id: "asc" }],
        select: { ...versionFields, offer: { select: { isActive: true } } },
      });
      const currentOffers = current.map(({ offer, ...version }) => ({
        ...version, priceActive: offer.isActive, catalogAvailable: plan.isActive && offer.isActive,
      }));
      const publications = await db.offerPublication.findMany({
        where: { planId: id, status: "SCHEDULED" }, take: 1, select: publicationFields,
      });
      const rows = await db.offerVersion.findMany({
        where: { offer: { planId: id }, OR: where.OR?.map(({ createdAt, id }) => ({ publishedAt: createdAt, id })) },
        orderBy: [{ publishedAt: "desc" }, { id: "desc" }], take: limit + 1, select: versionFields,
      });
      return { plan, currentOffers, publications,
        ...keysetPage(scope, rows.map(row => ({ ...row, createdAt: row.publishedAt })), limit, row => row) };
    }, { isolationLevel: "RepeatableRead" });
  });

  app.get("/plans/:id/publications", { preHandler: requireAdmin("plans:read") }, async req => {
    const { id } = planParams.parse(req.params);
    const { cursor, limit } = keysetQuery.parse(req.query);
    const scope = "admin-plan-publications:" + id;
    const where = keysetWhere(scope, cursor);
    const rows = await prisma.offerPublication.findMany({
      where: { planId: id, status: { not: "SCHEDULED" }, ...where },
      orderBy: newestFirst, take: limit + 1, select: publicationFields,
    });
    if (!rows.length && !await prisma.plan.findUnique({ where: { id }, select: { id: true } }))
      throw new AppError(404, "PLAN_NOT_FOUND");
    return keysetPage(scope, rows, limit, row => row);
  });
};

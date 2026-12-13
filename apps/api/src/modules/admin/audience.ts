import { wakeWorker } from "../../lib/wake";
import { supportText } from "@vpn/shared";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { sha256 } from "../../lib/crypto";
import { AppError } from "../../lib/errors";
import { keysetPage, keysetQuery, keysetWhere, newestFirst } from "../../lib/keyset";
import { prisma } from "../../lib/prisma";
import { lockIdentityOwner, revokeAllUserSessions } from "../auth/session.service";
import { appendCompensation, requireCompensationPolicy } from "../subscriptions/compensation";
import { writeAudit } from "./admin.audit";
import { can } from "./admin.permissions";
import { adminOf, requireAdmin } from "./admin.middleware";
import { all, members } from "./audience-members";
import { command, expectVersion } from "./commands";

const maxAudience = 200;
const maxCampaign = 5000;
const effects = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("REVOKE_SESSIONS") }),
  z.strictObject({ kind: z.literal("COMPENSATE"), incidentId: z.string().regex(/^[A-Za-z0-9._-]{3,100}$/),
    days: z.number().int().min(1).max(30) }),
  z.strictObject({ kind: z.literal("SERVICE"), title: supportText.max(120), body: supportText }),
  z.strictObject({ kind: z.literal("MARKETING"), title: supportText.max(120), body: supportText }),
]);
const segmentInput = z.strictObject({ name: z.string().trim().min(1).max(100), kind: z.enum(["ALL", "RECENT", "DORMANT", "EXPIRING"]) });
const snapshot = z.array(z.strictObject({ id: z.uuid(), version: z.iso.datetime(), basis: z.strictObject({
  periodId: z.uuid(), revision: z.number().int().nonnegative(),
}).nullish() })).max(maxCampaign);
const effectHash = (effect: z.infer<typeof effects>) => sha256(JSON.stringify(effect));

export const audienceCommands = {
  "segment.create": command("users:write", segmentInput, async (ctx, input) => {
    if (ctx.targetId !== "new") throw new AppError(400, "INVALID_TARGET");
    expectVersion(ctx.expectedVersion, 0);
    if (await ctx.db.customerSegment.findUnique({ where: { name: input.name } })) throw new AppError(409, "SEGMENT_NAME_TAKEN");
    const segment = await ctx.db.customerSegment.create({ data: input });
    return { id: segment.id, revision: segment.revision };
  }),
  "segment.archive": command("users:write", z.strictObject({}), async ctx => {
    const segment = await ctx.db.customerSegment.findUnique({ where: { id: z.uuid().parse(ctx.targetId) } });
    if (!segment || segment.archived) throw new AppError(404, "NOT_FOUND");
    expectVersion(ctx.expectedVersion, segment.revision);
    await ctx.db.customerSegment.update({ where: { id: segment.id }, data: { archived: true, revision: { increment: 1 } } });
    return { id: segment.id, archived: true };
  }),
  "audience.preview": command("users:write", effects, async (ctx, effect) => {
    if (effect.kind === "COMPENSATE") {
      if (!can(ctx.actor.role, "subscription:adjust")) throw new AppError(403, "FORBIDDEN");
      requireCompensationPolicy();
    }
    const segment = ctx.targetId === "all" ? all :
      await ctx.db.customerSegment.findUnique({ where: { id: z.uuid().parse(ctx.targetId) } });
    if (!segment || segment.archived) throw new AppError(404, "NOT_FOUND");
    expectVersion(ctx.expectedVersion, segment.revision);
    const limit = effect.kind === "SERVICE" || effect.kind === "MARKETING" ? maxCampaign : maxAudience;
    const recipients = await ctx.db.user.findMany({ where: {
      ...await members(ctx.db, segment.kind, ctx.now, { limit: limit + 1, marketing: effect.kind === "MARKETING" }), ...(effect.kind === "MARKETING" && { marketingNoticesOptIn: true }),
    }, orderBy: { id: "asc" }, take: limit + 1, select: { id: true, updatedAt: true } });
    if (recipients.length > limit) throw new AppError(409, limit === maxCampaign ? "CAMPAIGN_TOO_LARGE" : "AUDIENCE_TOO_LARGE");
    const bases = new Map<string, { periodId: string; revision: number }>();
    if (effect.kind === "COMPENSATE") {
      const periods = await ctx.db.periodGrant.findMany({
        where: { subscription: { userId: { in: recipients.map(row => row.id) }, legacyUnverified: false },
          startAt: { lte: ctx.now }, endAt: { gt: ctx.now }, orderId: { not: null }, adjustment: { is: null } },
        select: { id: true, subscription: { select: { userId: true, revision: true } } },
      });
      for (const period of periods) bases.set(period.subscription.userId, { periodId: period.id, revision: period.subscription.revision });
    }
    const id = ctx.commandId;
    const expiresAt = new Date(+ctx.now + 15 * 60_000);
    const data = { id, segmentId: segment.id, segmentRevision: segment.revision, effectHash: effectHash(effect), expiresAt,
      recipients: recipients.map(row => ({ id: row.id, version: row.updatedAt.toISOString(), ...(effect.kind === "COMPENSATE" && { basis: bases.get(row.id) ?? null }) })) };
    await ctx.db.adminAudiencePreview.upsert({ where: { actorId: ctx.actor.userId },
      create: { ...data, actorId: ctx.actor.userId }, update: { ...data, consumedAt: null } });
    return { id, count: recipients.length, expiresAt: expiresAt.toISOString() };
  }),
  "audience.apply": command("users:write", effects, async (ctx, effect) => {
    if (effect.kind === "COMPENSATE") {
      if (!can(ctx.actor.role, "subscription:adjust")) throw new AppError(403, "FORBIDDEN");
      requireCompensationPolicy();
    }
    const preview = await ctx.db.adminAudiencePreview.findUnique({ where: { id: z.uuid().parse(ctx.targetId) } });
    if (!preview || preview.actorId !== ctx.actor.userId) throw new AppError(404, "NOT_FOUND");
    expectVersion(ctx.expectedVersion, preview.segmentRevision);
    if (preview.consumedAt || preview.expiresAt <= ctx.now || preview.effectHash !== effectHash(effect)) {
      throw new AppError(409, "AUDIENCE_PREVIEW_CHANGED");
    }
    const segment = preview.segmentId === "all" ? all :
      await ctx.db.customerSegment.findUnique({ where: { id: preview.segmentId } });
    if (!segment || segment.archived || segment.revision !== preview.segmentRevision) throw new AppError(409, "AUDIENCE_PREVIEW_CHANGED");
    const recipients = snapshot.parse(preview.recipients);
    if (recipients.length > maxAudience && (effect.kind === "SERVICE" || effect.kind === "MARKETING")) {
      await ctx.db.audienceCampaign.create({ data: {
        id: preview.id, actorId: ctx.actor.userId, segmentId: segment.id, segmentRevision: segment.revision,
        total: recipients.length, title: effect.title, body: effect.body, marketing: effect.kind === "MARKETING",
      } });
      await ctx.db.audienceCampaignRecipient.createMany({ data: recipients.map(row => ({
        campaignId: preview.id, userId: row.id, version: new Date(row.version),
      })) });
      await ctx.db.adminAudiencePreview.update({ where: { id: preview.id }, data: { consumedAt: ctx.now, recipients: [] } });
      await wakeWorker(ctx.db);
      return { id: preview.id, campaign: true, count: recipients.length };
    }
    const outcomes: { id: string; status: string }[] = [];
    for (const target of recipients) {
      const user = await lockIdentityOwner(ctx.db, target.id);
      if (effect.kind === "MARKETING" && user && !user.marketingNoticesOptIn) {
        outcomes.push({ id: target.id, status: "NO_CONSENT" });
        continue;
      }
      if (!user || user.role !== "USER" || user.status !== "ACTIVE" || user.activationRequired || user.updatedAt.toISOString() !== target.version) {
        outcomes.push({ id: target.id, status: "CHANGED" });
        continue;
      }
      const member = await ctx.db.user.findFirst({ where: { id: user.id, ...await members(ctx.db, segment.kind, ctx.now, { userId: user.id, limit: 1 }) }, select: { id: true } });
      if (!member) {
        outcomes.push({ id: target.id, status: "CHANGED" });
        continue;
      }
      if (effect.kind === "COMPENSATE") {
        let status = "INELIGIBLE";
        if (target.basis) {
          try {
            await appendCompensation(ctx.db, target.id, String(target.basis.revision), ctx.reason, {
              incidentId: effect.incidentId, durationSeconds: effect.days * 86_400, affectedPeriodId: target.basis.periodId,
            });
            status = "COMPENSATED";
          } catch (error) {
            if (!(error instanceof AppError)) throw error;
            if (error.code === "INCIDENT_ALREADY_COMPENSATED") status = "ALREADY_COMPENSATED";
            else if (error.code === "VERSION_CONFLICT") status = "CHANGED";
            else if (error.code !== "INELIGIBLE_PERIOD") throw error;
          }
        }
        outcomes.push({ id: target.id, status });
        continue;
      }
      if (effect.kind === "REVOKE_SESSIONS") {
        await revokeAllUserSessions(user.id, ctx.db);
        await ctx.db.user.update({ where: { id: user.id }, data: { updatedAt: new Date(Math.max(+ctx.now, +user.updatedAt + 1)) } });
      } else await ctx.db.customerNotice.create({ data: {
        userId: user.id, title: effect.title, body: effect.body, marketing: effect.kind === "MARKETING",
      } });
      outcomes.push({ id: target.id, status: effect.kind === "REVOKE_SESSIONS" ? "REVOKED" : "SENT" });
    }
    await ctx.db.adminAudiencePreview.update({ where: { id: preview.id }, data: { consumedAt: ctx.now, recipients: [] } });
    return { id: preview.id, outcomes };
  }),
};

export const audienceRoutes: FastifyPluginAsync = async app => {
  app.get("/segments", { preHandler: requireAdmin("users:write") }, async req => {
    const { cursor, limit } = keysetQuery.parse(req.query);
    const scope = "admin-segments";
    const rows = await prisma.customerSegment.findMany({
      where: { archived: false, ...keysetWhere(scope, cursor) }, orderBy: newestFirst, take: limit + 1,
    });
    return keysetPage(scope, rows, limit, row => row);
  });
  app.get("/segments/campaign", { preHandler: requireAdmin("users:write") }, async req => {
    const actorId = adminOf(req).userId;
    const items = await prisma.audienceCampaign.findMany({ where: { actorId }, orderBy: [{ queuedAt: "desc" }, { id: "desc" }], take: 50,
      select: { id: true, total: true, queuedAt: true, completedAt: true, marketing: true } });
    return { items };
  });
  app.get("/segments/campaign/:id", { preHandler: requireAdmin("users:write") }, async req => {
    const { id } = z.strictObject({ id: z.uuid() }).parse(req.params);
    const { after } = z.object({ after: z.uuid().optional() }).parse(req.query);
    const campaign = await prisma.audienceCampaign.findFirst({ where: { id, actorId: adminOf(req).userId },
      select: { total: true, completedAt: true } });
    if (!campaign) throw new AppError(404, "NOT_FOUND");
    const rows = await prisma.audienceCampaignRecipient.findMany({
      where: { campaignId: id, userId: { gt: after } }, orderBy: { userId: "asc" }, take: 51,
      select: { userId: true, status: true },
    });
    const pending = await prisma.audienceCampaignRecipient.count({ where: { campaignId: id, status: "PENDING" } });
    return { ...campaign, processed: campaign.total - pending,
      items: rows.slice(0, 50).map(row => ({ id: row.userId, status: row.status })),
      next: rows.length > 50 ? rows[49]!.userId : null };
  });
  app.get("/segments/preview/:id/export", { preHandler: requireAdmin("users:write") }, async (req, reply) => {
    const { id } = z.strictObject({ id: z.uuid() }).parse(req.params);
    const actor = adminOf(req);
    const ids = await prisma.$transaction(async db => {
      const preview = await db.adminAudiencePreview.findFirst({ where: {
        id, actorId: actor.userId, consumedAt: null, expiresAt: { gt: new Date() },
      }, select: { recipients: true } });
      if (!preview) throw new AppError(404, "NOT_FOUND");
      // Only validated UUIDs are emitted. Spreadsheet formulas and personal data cannot enter a cell.
      const rows = snapshot.parse(preview.recipients).map(row => row.id);
      await writeAudit(db, { actorId: actor.userId, role: actor.role, permission: "users:write", action: "audience.export",
        entity: "audience", entityId: id, data: { count: rows.length } });
      return rows;
    });
    return reply.header("Cache-Control", "private, no-store").header("Content-Disposition", "attachment; filename=audience.csv")
      .type("text/csv; charset=utf-8").send(["customer_id", ...ids, ""].join("\r\n"));
  });
  app.get("/segments/preview/:id", { preHandler: requireAdmin("users:write") }, async req => {
    const { id } = z.strictObject({ id: z.uuid() }).parse(req.params);
    const preview = await prisma.adminAudiencePreview.findFirst({ where: {
      id, actorId: adminOf(req).userId, consumedAt: null, expiresAt: { gt: new Date() },
    }, select: { recipients: true, expiresAt: true, segmentRevision: true } });
    if (!preview) throw new AppError(404, "NOT_FOUND");
    return { ...preview, recipients: snapshot.parse(preview.recipients).slice(0, maxAudience).map(row => ({ id: row.id, ...(row.basis !== undefined && {
      status: row.basis ? "Подходит для начисления" : "Нет подходящего оплаченного периода",
    }) })) };
  });
};

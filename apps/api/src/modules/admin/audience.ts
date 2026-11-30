import type { CustomerSegmentKind, Prisma } from "@prisma/client";
import { supportText } from "@vpn/shared";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { sha256 } from "../../lib/crypto";
import { AppError } from "../../lib/errors";
import { keysetPage, keysetQuery, keysetWhere, newestFirst } from "../../lib/keyset";
import { prisma } from "../../lib/prisma";
import { lockIdentityOwner, revokeAllUserSessions } from "../auth/session.service";
import { adminOf, requireAdmin } from "./admin.middleware";
import { command, expectVersion } from "./commands";

const day = 86_400_000;
const maxAudience = 200;
const effects = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("REVOKE_SESSIONS") }),
  z.strictObject({ kind: z.literal("SERVICE"), title: supportText.max(120), body: supportText }),
  z.strictObject({ kind: z.literal("MARKETING"), title: supportText.max(120), body: supportText }),
]);
const segmentInput = z.strictObject({ name: z.string().trim().min(1).max(100), kind: z.enum(["ALL", "RECENT", "DORMANT", "EXPIRING"]) });
const snapshot = z.array(z.strictObject({ id: z.string(), version: z.iso.datetime() })).max(maxAudience);
const all = { id: "all", kind: "ALL", revision: 0, archived: false } as const;

function members(kind: CustomerSegmentKind, now: Date): Prisma.UserWhereInput {
  const base = { role: "USER", status: "ACTIVE", activationRequired: false } as const;
  if (kind === "RECENT") return { ...base, createdAt: { gte: new Date(+now - 30 * day) } };
  if (kind === "DORMANT") return { ...base, createdAt: { lt: new Date(+now - 30 * day) },
    sessionFamilies: { none: { createdAt: { gte: new Date(+now - 30 * day) } } } };
  if (kind === "EXPIRING") return { ...base, subscription: {
    legacyUnverified: false, holds: { none: { releasedAt: null } },
    periods: {
      some: { startAt: { lte: now }, endAt: { gt: now, lte: new Date(+now + 7 * day) }, adjustment: { is: null } },
      none: { endAt: { gt: new Date(+now + 7 * day) }, adjustment: { is: null } },
    },
  } };
  return base;
}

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
    const segment = ctx.targetId === "all" ? all :
      await ctx.db.customerSegment.findUnique({ where: { id: z.uuid().parse(ctx.targetId) } });
    if (!segment || segment.archived) throw new AppError(404, "NOT_FOUND");
    expectVersion(ctx.expectedVersion, segment.revision);
    const recipients = await ctx.db.user.findMany({ where: {
      ...members(segment.kind, ctx.now), ...(effect.kind === "MARKETING" && { marketingNoticesOptIn: true }),
    }, orderBy: { id: "asc" }, take: maxAudience + 1, select: { id: true, updatedAt: true } });
    if (recipients.length > maxAudience) throw new AppError(409, "AUDIENCE_TOO_LARGE");
    const id = ctx.commandId;
    const expiresAt = new Date(+ctx.now + 15 * 60_000);
    const data = { id, segmentId: segment.id, segmentRevision: segment.revision, effectHash: effectHash(effect), expiresAt,
      recipients: recipients.map(row => ({ id: row.id, version: row.updatedAt.toISOString() })) };
    await ctx.db.adminAudiencePreview.upsert({ where: { actorId: ctx.actor.userId },
      create: { ...data, actorId: ctx.actor.userId }, update: { ...data, consumedAt: null } });
    return { id, count: recipients.length, expiresAt: expiresAt.toISOString() };
  }),
  "audience.apply": command("users:write", effects, async (ctx, effect) => {
    const preview = await ctx.db.adminAudiencePreview.findUnique({ where: { id: z.uuid().parse(ctx.targetId) } });
    if (!preview || preview.actorId !== ctx.actor.userId) throw new AppError(404, "NOT_FOUND");
    expectVersion(ctx.expectedVersion, preview.segmentRevision);
    if (preview.consumedAt || preview.expiresAt <= ctx.now || preview.effectHash !== effectHash(effect)) {
      throw new AppError(409, "AUDIENCE_PREVIEW_CHANGED");
    }
    const segment = preview.segmentId === "all" ? all :
      await ctx.db.customerSegment.findUnique({ where: { id: preview.segmentId } });
    if (!segment || segment.archived || segment.revision !== preview.segmentRevision) throw new AppError(409, "AUDIENCE_PREVIEW_CHANGED");
    const outcomes: { id: string; status: string }[] = [];
    for (const target of snapshot.parse(preview.recipients)) {
      const user = await lockIdentityOwner(ctx.db, target.id);
      if (effect.kind === "MARKETING" && user && !user.marketingNoticesOptIn) {
        outcomes.push({ id: target.id, status: "NO_CONSENT" });
        continue;
      }
      if (!user || user.role !== "USER" || user.status !== "ACTIVE" || user.activationRequired || user.updatedAt.toISOString() !== target.version) {
        outcomes.push({ id: target.id, status: "CHANGED" });
        continue;
      }
      const member = await ctx.db.user.findFirst({ where: { id: user.id, ...members(segment.kind, ctx.now) }, select: { id: true } });
      if (!member) {
        outcomes.push({ id: target.id, status: "CHANGED" });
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
  app.get("/segments/preview/:id", { preHandler: requireAdmin("users:write") }, async req => {
    const { id } = z.strictObject({ id: z.uuid() }).parse(req.params);
    const preview = await prisma.adminAudiencePreview.findFirst({ where: {
      id, actorId: adminOf(req).userId, consumedAt: null, expiresAt: { gt: new Date() },
    }, select: { recipients: true, expiresAt: true, segmentRevision: true } });
    if (!preview) throw new AppError(404, "NOT_FOUND");
    return { ...preview, recipients: snapshot.parse(preview.recipients).map(row => ({ id: row.id })) };
  });
};

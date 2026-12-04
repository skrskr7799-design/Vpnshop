import { Prisma, type SupportPriority } from "@prisma/client";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { env } from "../../../config/env";
import { AppError } from "../../../lib/errors";
import { keysetBoundary, keysetPage, keysetQuery } from "../../../lib/keyset";
import { prisma } from "../../../lib/prisma";
import { eventAudience, markCaseRead } from "../../support/support.service";
import { adminOf, requireAdmin } from "../admin.middleware";

type Entry = {
  id: string;
  caseId: string;
  createdAt: Date;
  kind: string;
  priority: SupportPriority;
};

const notificationQuery = keysetQuery.extend({ limit: z.coerce.number().int().min(1).max(30).default(15) });
const limited = { preHandler: requireAdmin("support:read"), config: { rateLimit: { max: 40, timeWindow: "1 minute" } }, bodyLimit: 1024 };

export const staffNotificationRoutes: FastifyPluginAsync = async app => {
  app.get("/notifications", limited, async req => {
    const { userId, sessionId } = adminOf(req);
    const reader = { id: userId, isStaff: true };
    const input = notificationQuery.parse(req.query);
    const scope = JSON.stringify(["staff-notifications", userId, sessionId]);
    const boundary = keysetBoundary(scope, input.cursor);
    const older = boundary ? Prisma.sql`AND (e."createdAt", e.id) < (${boundary.createdAt}, ${boundary.id})` : Prisma.empty;
    const unread = Prisma.sql`
      FROM "SupportEvent" e LEFT JOIN "SupportReadCursor" r
        ON r."caseId" = e."caseId" AND r."readerId" = ${userId}
      WHERE ${eventAudience(reader)} AND (r."seenAt" IS NULL OR e."createdAt" > r."seenAt")`;
    return prisma.$transaction(async db => {
      const [total] = await db.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS count ${unread}`;
      const rows = await db.$queryRaw<Entry[]>`
        SELECT pending.*, c.priority FROM (
          SELECT e.id, e."caseId", e."createdAt", coalesce(e.kind::text, 'SUPPORT_EVENT') AS kind
          ${unread} ${older}
          ORDER BY e."createdAt" DESC, e.id DESC LIMIT ${input.limit + 1}
        ) pending JOIN "SupportCase" c ON c.id = pending."caseId"
        ORDER BY pending."createdAt" DESC, pending.id DESC`;
      return {
        ...keysetPage(scope, rows, input.limit, ({ caseId, ...row }) => ({
          ...row, reference: caseId.slice(0, 8), destination: "/support/" + caseId,
        })),
        unreadCount: Number(total?.count ?? 0),
        supportAcceptingNew: env.SUPPORT_ENABLED,
      };
    }, { isolationLevel: "RepeatableRead" });
  });

  app.post("/notifications/read", limited, async (req, reply) => {
    const { id } = z.strictObject({ id: z.uuid() }).parse(req.body);
    const reader = { id: adminOf(req).userId, isStaff: true };
    await prisma.$transaction(async db => {
      const [event] = await db.$queryRaw<{ caseId: string; createdAt: Date }[]>`
        SELECT e."caseId", e."createdAt" FROM "SupportEvent" e WHERE e.id = ${id} AND ${eventAudience(reader)}`;
      if (!event) throw new AppError(404, "NOT_FOUND");
      await markCaseRead(reader, event.caseId, event.createdAt, db);
    });
    return reply.code(204).send();
  });
};

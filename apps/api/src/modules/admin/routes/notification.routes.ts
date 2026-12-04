import { Prisma, type SupportPriority } from "@prisma/client";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { env } from "../../../config/env";
import { AppError } from "../../../lib/errors";
import { keysetBoundary, keysetPage, keysetQuery } from "../../../lib/keyset";
import { prisma } from "../../../lib/prisma";
import { dbNow } from "../../commerce/offers";
import { eventAudience, markCaseRead } from "../../support/support.service";
import { adminOf, requireAdmin } from "../admin.middleware";
import { lockActor } from "../commands";
import { markOperationRead, operationalNotificationSources } from "../operational-notifications";

type Entry = {
  id: string;
  targetId: string;
  createdAt: Date;
  kind: string;
  priority: SupportPriority | null;
  observedAt: Date | null;
  freshness: "FRESH" | "STALE" | null;
  source: "support" | "operations";
};

const query = keysetQuery.extend({ limit: z.coerce.number().int().min(1).max(30).default(15) });
const limited = { preHandler: requireAdmin("support:read"), config: { rateLimit: { max: 40, timeWindow: "1 minute" } }, bodyLimit: 1024 };
const eventId = z.string().min(1).max(128).regex(/^[a-zA-Z0-9_:-]+$/);

function destination(row: Entry) {
  if (row.source === "support") return "/support/" + row.targetId;
  switch (row.kind) {
    case "REGISTRATION_REVIEW": return "/users/registrations";
    case "PAYMENT_CASE": return "/payments/cases/" + row.targetId;
    case "FULFILLMENT_REVIEW": return "/jobs/" + row.targetId;
    default: return "/operations";
  }
}

export const staffNotificationRoutes: FastifyPluginAsync = async app => {
  app.get("/notifications", limited, async req => {
    const { userId, sessionId, role } = adminOf(req);
    const reader = { id: userId, isStaff: true };
    const input = query.parse(req.query);
    const scope = JSON.stringify(["staff-notifications", userId, sessionId, role]);
    const boundary = keysetBoundary(scope, input.cursor);
    const older = boundary ? Prisma.sql`WHERE (n."createdAt", n.id) < (${boundary.createdAt}, ${boundary.id})` : Prisma.empty;
    return prisma.$transaction(async db => {
      const operations = operationalNotificationSources(role, await dbNow(db));
      const unread = Prisma.sql`
        SELECT e.id, e."caseId" AS "targetId", e."createdAt", coalesce(e.kind::text, 'SUPPORT_EVENT') AS kind,
          NULL::timestamp AS "observedAt", NULL::text AS freshness, 'support' AS source
        FROM "SupportEvent" e LEFT JOIN "SupportReadCursor" r ON r."caseId" = e."caseId" AND r."readerId" = ${userId}
        WHERE ${eventAudience(reader)} AND (r."seenAt" IS NULL OR e."createdAt" > r."seenAt")
        UNION ALL
        SELECT o.id, o."targetId", o."createdAt", o.kind, o."observedAt", o.freshness, 'operations' AS source FROM (${operations}) o
        WHERE NOT EXISTS (SELECT 1 FROM "StaffOperationalRead" r WHERE r."readerId" = ${userId} AND r."eventId" = o.id)`;
      const [total] = await db.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS count FROM (${unread}) n`;
      const rows = await db.$queryRaw<Entry[]>`
        SELECT pending.*, c.priority FROM (
          SELECT * FROM (${unread}) n ${older}
          ORDER BY n."createdAt" DESC, n.id DESC LIMIT ${input.limit + 1}
        ) pending LEFT JOIN "SupportCase" c ON pending.source = 'support' AND c.id = pending."targetId"
        ORDER BY pending."createdAt" DESC, pending.id DESC`;
      return {
        ...keysetPage(scope, rows, input.limit, ({ targetId, ...row }) => ({
          ...row, reference: row.kind.startsWith("WORKER_") ? "" : targetId.slice(0, 8), destination: destination({ targetId, ...row }),
        })),
        unreadCount: Number(total?.count ?? 0),
        supportAcceptingNew: env.SUPPORT_ENABLED,
      };
    }, { isolationLevel: "RepeatableRead" });
  });

  app.post("/notifications/read", limited, async (req, reply) => {
    const { id } = z.strictObject({ id: eventId }).parse(req.body);
    const actor = adminOf(req);
    const reader = { id: actor.userId, isStaff: true };
    await prisma.$transaction(async db => {
      const current = await lockActor(db, actor, "support:read");
      if (!z.uuid().safeParse(id).success) return markOperationRead(db, current.actor.role, actor.userId, id, current.now);
      const [event] = await db.$queryRaw<{ caseId: string; createdAt: Date }[]>`
        SELECT e."caseId", e."createdAt" FROM "SupportEvent" e WHERE e.id = ${id} AND ${eventAudience(reader)}`;
      if (!event) throw new AppError(404, "NOT_FOUND");
      await markCaseRead(reader, event.caseId, event.createdAt, db);
    });
    return reply.code(204).send();
  });
};

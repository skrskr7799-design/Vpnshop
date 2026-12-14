import { z } from "zod";
import { AppError } from "../../lib/errors";
import { keysetPage, keysetQuery, keysetWhere, newestFirst } from "../../lib/keyset";
import { prisma } from "../../lib/prisma";
import { sessionClient, sessionNetwork } from "../auth/session-presentation";
import { sessionIps } from "../auth/session.service";
import { dbNow } from "../commerce/offers";

const query = keysetQuery.extend({ section: z.enum(["active", "history", "all"]).optional() });
const fields = { id: true, userAgent: true, createdAt: true, lastSeenAt: true, expiresAt: true, revokedAt: true } as const;
const staffFields = { ...fields, ip: true, idleExpiresAt: true } as const;
export const liveSessions = (now: Date) => ({ revokedAt: null, expiresAt: { gt: now }, idleExpiresAt: { gt: now } });

export function sessionPage(userId: string, realm: "STAFF" | "CUSTOMER", raw: unknown, current?: string) {
  const { section, limit, cursor } = query.parse(raw);
  // Older consumers request a single chronological page including the caller.
  const pinned = section ? current : undefined;
  const scope = JSON.stringify(["sessions", realm, userId, section, current]);
  const boundary = keysetWhere(scope, cursor);
  return prisma.$transaction(async db => {
    const now = await dbNow(db);
    const staff = realm === "STAFF";
    if (staff ? !await db.staffCredential.findUnique({ where: { userId }, select: { userId: true } })
      : !await db.user.findFirst({ where: { id: userId, role: "USER" }, select: { id: true } })) {
      throw new AppError(404, "NOT_FOUND");
    }
    const live = staff ? liveSessions(now) : { revokedAt: null, expiresAt: { gt: now } };
    const total = staff ? await db.adminSession.count({ where: { userId } }) : await db.sessionFamily.count({ where: { userId } });
    const active = staff ? await db.adminSession.count({ where: { userId, ...live } })
      : await db.sessionFamily.count({ where: { userId, ...live } });
    const own = current ? await db.adminSession.findFirst({ where: { userId, id: current }, select: staffFields }) : null;
    const filter = section === "active" ? live : section === "history" ? { NOT: live } : {};
    const where = { userId, ...(pinned && { id: { not: pinned } }), ...filter, ...boundary };
    const args = { where, orderBy: newestFirst, take: limit + 1 };
    const rows = staff ? await db.adminSession.findMany({ ...args, select: staffFields })
      : await db.sessionFamily.findMany({ ...args, select: { ...fields, loginMethod: true, passkeyLogin: true } });
    const page = keysetPage(scope, [...rows], limit, row => row);
    const ips = staff ? null : await sessionIps(userId, page.items.map(row => row.id), now, db);
    const visible = own ? [own, ...page.items.filter(row => row.id !== own.id)] : page.items;
    const items = visible.map(row => {
      const idle = "idleExpiresAt" in row ? row.idleExpiresAt : null;
      const state = row.revokedAt ? "REVOKED" : !row.expiresAt || (staff && !idle) ? "UNKNOWN"
        : row.expiresAt <= now || (idle && idle <= now) ? "EXPIRED" : "ACTIVE";
      const common = { id: row.id, createdAt: row.createdAt, lastSeenAt: row.lastSeenAt, expiresAt: row.expiresAt,
        revokedAt: row.revokedAt, state, userAgent: row.userAgent, client: sessionClient(row.userAgent) };
      return "ip" in row ? { ...common, idleExpiresAt: idle, current: row.id === current,
        network: sessionNetwork(state === "ACTIVE" ? row.ip : null, "login") }
        : { ...common, loginMethod: row.passkeyLogin ? "PASSKEY" : row.loginMethod,
          network: sessionNetwork(ips?.get(row.id), "session_issue_or_refresh") };
    });
    return { items, nextCursor: page.nextCursor, sessionCounts: { active, history: total - active }, asOf: now };
  }, { isolationLevel: "RepeatableRead" });
}

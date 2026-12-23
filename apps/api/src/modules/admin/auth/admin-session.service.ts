import type { AdminSession, Prisma, StaffCredential, User } from "@prisma/client";
import { env } from "../../../config/env";
import { generateToken, sha256 } from "../../../lib/crypto";
import { prisma } from "../../../lib/prisma";
import { policyIsCurrent, requiresFactor } from "./policy";
import { isAdminRole, type AdminRole } from "../admin.permissions";

// Сессии серверные: в куке только случайный токен, в БД его хэш.
// Поэтому отзыв сессии, блокировка админа и смена роли действуют мгновенно.
const TOUCH_INTERVAL_MS = 60_000;

const ttlMs = () => env.ADMIN_SESSION_HOURS * 3_600_000;
const idleMs = () => env.ADMIN_IDLE_MINUTES * 60_000;

export type AdminContext = { userId: string; email: string | null; username: string; requiresTotp: boolean; enrolled: boolean; credentialVersion: number; role: AdminRole; sessionId: string };
export type SessionMeta = { ip?: string; userAgent?: string };

export async function createAdminSession(
  userId: string,
  meta: SessionMeta,
  now: Date = new Date(),
  db: Prisma.TransactionClient = prisma,
  factorVerified = false,
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateToken();
  const expiresAt = new Date(now.getTime() + ttlMs());
  await db.adminSession.create({
    data: {
      userId,
      tokenHash: sha256(token),
      ip: meta.ip,
      userAgent: meta.userAgent?.slice(0, 255),
      lastSeenAt: now,
      idleExpiresAt: new Date(now.getTime() + idleMs()),
      expiresAt, policy: env.ADMIN_2FA_POLICY, factorVerified,
    },
  });
  return { token, expiresAt };
}

export async function resolveAdminSession(token: string, now: Date = new Date(), touch = true): Promise<AdminContext | null> {
  // Session and its unique owner, credential and optional TOTP in one statement.
  // Keep the independent current policy check and the guarded sliding touch.
  type SessionRow = Pick<AdminSession, "id" | "userId" | "lastSeenAt" | "expiresAt" | "policy" | "factorVerified">
    & Pick<StaffCredential, "username" | "contactEmail" | "version"> & Pick<User, "role"> & { enrolled: boolean };
  const [session] = await prisma.$queryRaw<SessionRow[]>`
    SELECT s.id, s."userId", s."lastSeenAt", s."expiresAt", s.policy, s."factorVerified",
      u.role::text, c.username, c."contactEmail", c.version, t."confirmedAt" IS NOT NULL AS enrolled
    FROM "AdminSession" s JOIN "User" u ON u.id = s."userId"
    JOIN "StaffCredential" c ON c."userId" = u.id
    LEFT JOIN "AdminTotp" t ON t."userId" = u.id
    WHERE s."tokenHash" = ${sha256(token)} AND s."revokedAt" IS NULL
      AND s."expiresAt" > ${now} AND s."idleExpiresAt" > ${now}
      AND c."temporaryUntil" IS NULL AND c."deactivatedAt" IS NULL AND u.status = 'ACTIVE'`;
  if (!session || !isAdminRole(session.role) || session.policy !== env.ADMIN_2FA_POLICY) return null;
  const requiresTotp = requiresFactor(session.enrolled);
  if (requiresTotp && (!session.enrolled || !session.factorVerified) || !await policyIsCurrent(prisma)) return null;

  // Скользящее окно бездействия, но не дальше абсолютного предела; пишем не чаще раза в минуту
  if (touch && now.getTime() - session.lastSeenAt.getTime() >= TOUCH_INTERVAL_MS) {
    const idle = Math.min(now.getTime() + idleMs(), session.expiresAt.getTime());
    await prisma.adminSession.updateMany({
      where: { id: session.id, revokedAt: null, lastSeenAt: session.lastSeenAt },
      data: { lastSeenAt: now, idleExpiresAt: new Date(idle) },
    });
  }
  return { userId: session.userId, email: session.contactEmail, username: session.username, requiresTotp, enrolled: session.enrolled,
    credentialVersion: session.version, role: session.role, sessionId: session.id };
}

export async function revokeAdminSession(token: string, db: Prisma.TransactionClient = prisma): Promise<void> {
  await db.adminSession.updateMany({ where: { tokenHash: sha256(token), revokedAt: null }, data: { revokedAt: new Date() } });
}

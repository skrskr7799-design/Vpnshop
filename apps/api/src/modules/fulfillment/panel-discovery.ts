import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import type { AssignmentPanel, PanelUser } from "../remnawave/remnawave.assignment";

const hour = 3_600_000;

export async function scheduleIdentityDiscovery(panel: AssignmentPanel, now: Date) {
  if (!panel.discoveryTag || !panel.readUsersPage) return;
  const scope = { panelInstance: panel.instance, panelOrigin: panel.origin, discoveryTag: panel.discoveryTag };
  const recent = await prisma.panelInventory.findFirst({ where: scope, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  if (recent && +now - +recent.createdAt < hour) return;
  const lastComplete = await prisma.panelInventory.findFirst({ where: { ...scope, status: "COMPLETED" },
    orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  const since = lastComplete?.createdAt ?? new Date(0);
  const [changes] = await prisma.$queryRaw<{ exists: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM "User" u WHERE u."role" = 'USER' AND u."emailVerifiedAt" > ${since}
      UNION ALL
      SELECT 1 FROM "AuthIdentity" a WHERE a.provider = 'TELEGRAM' AND a."verifiedAt" > ${since}
      UNION ALL
      SELECT 1 FROM "SessionFamily" f JOIN "User" u ON u.id = f."userId"
      WHERE f."createdAt" > ${since} AND (u."emailVerifiedAt" IS NOT NULL OR EXISTS (
        SELECT 1 FROM "AuthIdentity" a WHERE a."userId" = u.id AND a.provider = 'TELEGRAM' AND a."verifiedAt" IS NOT NULL
      ))
    ) AS "exists"`;
  if (changes?.exists) await prisma.panelInventory.createMany({ data: scope, skipDuplicates: true });
}

export async function knownPanelProfile(db: Prisma.TransactionClient, panel: AssignmentPanel, userId: string) {
  if (!panel.discoveryTag) return false;
  const baseline = await db.panelInventory.findFirst({ where: {
    panelInstance: panel.instance, panelOrigin: panel.origin, discoveryTag: panel.discoveryTag, status: "COMPLETED",
  }, orderBy: [{ finishedAt: "desc" }, { id: "desc" }], select: { id: true } });
  if (!baseline) return false;
  return !!await db.panelInventoryFinding.findFirst({ where: { inventoryId: baseline.id, userId,
    code: { in: ["PANEL_CONTACT_CANDIDATE", "PANEL_CONTACT_LOCAL_SUBSCRIPTION", "PANEL_CONTACT_AMBIGUOUS"] },
  }, select: { id: true } });
}

export async function identifyPanelCandidates(db: Prisma.TransactionClient, users: PanelUser[], trustedTag: string, now: Date) {
  const emails = users.flatMap(user => user.email ? [user.email.toLowerCase()] : []);
  const subjects = users.flatMap(user => Number.isSafeInteger(user.telegramId) ? [String(user.telegramId)] : []);
  const status = { role: "USER", status: "ACTIVE", activationRequired: false } as const;
  const localEmails = emails.length ? await db.user.findMany({
    where: { ...status, email: { in: emails }, emailVerifiedAt: { not: null } }, select: { id: true, email: true },
  }) : [];
  const localTelegram = subjects.length ? await db.authIdentity.findMany({
    where: { provider: "TELEGRAM", providerId: { in: subjects }, verifiedAt: { not: null }, user: status },
    select: { userId: true, providerId: true },
  }) : [];
  const byEmail = new Map(localEmails.map(user => [user.email, user.id]));
  const byTelegram = new Map(localTelegram.map(identity => [identity.providerId, identity.userId]));
  const candidates = new Map<number, { userId: string | null; code: string }>();
  for (const remote of users) {
    const emailMatch = remote.email ? byEmail.get(remote.email.toLowerCase()) : undefined;
    const telegramMatch = remote.telegramId == null ? undefined : byTelegram.get(String(remote.telegramId));
    const userId = emailMatch ?? telegramMatch;
    if (!userId) continue;
    const conflicting = (remote.email && !emailMatch) || (remote.telegramId != null && !telegramMatch) ||
      (emailMatch && telegramMatch && emailMatch !== telegramMatch);
    if (conflicting) {
      candidates.set(remote.id, { userId: emailMatch && telegramMatch && emailMatch !== telegramMatch ? null : userId,
        code: "PANEL_CONTACT_AMBIGUOUS" });
      continue;
    }
    const trusted = remote.tag === trustedTag && !!remote.marker && remote.status === "ACTIVE" && remote.expiresAt > now;
    candidates.set(remote.id, { userId, code: trusted ? "PANEL_CONTACT_CANDIDATE" : "PANEL_CONTACT_UNTRUSTED" });
  }
  return candidates;
}

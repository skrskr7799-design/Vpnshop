import { contactPolicy, enabledFor, supersededContact } from "./adoption-policy";
import type { PanelContacts } from "../remnawave/remnawave.client";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import type { AssignmentPanel, PanelUser } from "../remnawave/remnawave.assignment";

const hour = 3_600_000;

export async function scheduleIdentityDiscovery(panel: AssignmentPanel, now: Date) {
  if (!panel.readUsersPage) return;
  const policy = await contactPolicy(prisma);
  if (policy) {
    // Bounded catch-up for customers verified before the current discovery decision.
    // Only necessary when commercial creation is enabled; never trigger from login.
    if (enabledFor(policy, panel)) await prisma.$executeRaw`
      INSERT INTO "PanelInventory" (id,"panelInstance","panelOrigin","discoveryPolicyId","discoveryUserId")
      SELECT gen_random_uuid()::text, ${panel.instance}, ${panel.origin}, ${policy.commandId}, u.id
      FROM "User" u WHERE u.role='USER' AND u.status='ACTIVE'
        AND NOT u."activationRequired" AND NOT u."mztNameRequired"
        AND EXISTS (SELECT FROM "AdminOperationalSettings" a WHERE a.id='default'
          AND a."commercialCreation"->>'enabled'='true'
          AND a."commercialCreation"->>'instance'=${panel.instance}
          AND a."commercialCreation"->>'origin'=${panel.origin}
          AND a."legacyAdoption"->>'commandId'=${policy.commandId})
        AND ((u."emailVerifiedAt" IS NOT NULL AND u.email IS NOT NULL) OR EXISTS (
          SELECT FROM "AuthIdentity" a WHERE a."userId"=u.id AND a.provider='TELEGRAM' AND a."verifiedAt" IS NOT NULL))
        AND NOT EXISTS (SELECT FROM "Subscription" sub JOIN "PanelBinding" b ON b."subscriptionId"=sub.id
          WHERE sub."userId"=u.id AND b."remoteUserId" IS NOT NULL)
        AND NOT EXISTS (SELECT FROM "PanelInventory" i WHERE i."discoveryUserId"=u.id
          AND i."discoveryPolicyId"=${policy.commandId} AND i."panelInstance"=${panel.instance} AND i."panelOrigin"=${panel.origin})
      ORDER BY u.id LIMIT 20 ON CONFLICT DO NOTHING`;
    if (policy.interval === "manual" || policy.instance !== panel.instance || policy.origin !== panel.origin) return;
    const last = await prisma.panelInventory.findFirst({ where: {
      panelInstance: panel.instance, panelOrigin: panel.origin, discoveryUserId: null,
    }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
    if (!last || +now - +last.createdAt >= Number(policy.interval) * hour) {
      await prisma.panelInventory.createMany({ data: { panelInstance: panel.instance, panelOrigin: panel.origin,
        discoveryTag: panel.discoveryTag, discoveryPolicyId: enabledFor(policy, panel) ? policy.commandId : null }, skipDuplicates: true });
    }
    return;
  }
  if (!panel.discoveryTag) return;
  const scope = { discoveryUserId: null, panelInstance: panel.instance, panelOrigin: panel.origin, discoveryTag: panel.discoveryTag };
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
    ) AS "exists"`;
  if (changes?.exists) await prisma.panelInventory.createMany({ data: scope, skipDuplicates: true });
}

export async function knownPanelProfile(db: Prisma.TransactionClient, panel: AssignmentPanel, userId: string, initial = false) {
  if (initial && await db.panelInventoryFinding.findFirst({ where: {
    userId, adoptionState: { in: ["QUEUED", "REVIEW"] },
    OR: [{ adoptionCode: null }, { adoptionCode: { not: supersededContact } }, { inventory: { discoveryUserId: null } }],
  }, select: { id: true } })) return true;
  // An outstanding positive finding vetoes creation, never proves absence.
  if (await db.panelInventoryFinding.findFirst({ where: { userId, inventory: { discoveryUserId: userId,
    panelInstance: panel.instance, panelOrigin: panel.origin }, AND: [
      { OR: [{ adoptionState: null }, { adoptionState: { not: "ADOPTED" } }] },
      { OR: [{ adoptionCode: null }, { adoptionCode: { not: supersededContact } }] },
    ] }, select: { id: true } })) return true;
  if (!initial && !panel.discoveryTag) return false;
  const baseline = await db.panelInventory.findFirst({ where: {
    panelInstance: panel.instance, panelOrigin: panel.origin, discoveryUserId: null, discoveryTag: panel.discoveryTag, status: "COMPLETED",
  }, orderBy: [{ finishedAt: "desc" }, { id: "desc" }], select: { id: true } });
  if (!baseline) return false;
  return !!await db.panelInventoryFinding.findFirst({ where: { inventoryId: baseline.id, userId,
    code: { in: ["PANEL_CONTACT_CANDIDATE", "PANEL_CONTACT_LOCAL_SUBSCRIPTION", "PANEL_CONTACT_AMBIGUOUS", "PANEL_CONTACT_UNTRUSTED"] },
  }, select: { id: true } });
}

export async function identifyPanelCandidates(db: Prisma.TransactionClient, users: PanelUser[], trustedTag: string | null, now: Date) {
  const emails = users.flatMap(user => user.email ? [user.email.toLowerCase()] : []);
  const subjects = users.flatMap(user => Number.isSafeInteger(user.telegramId) ? [String(user.telegramId)] : []);
  const status = { role: "USER", status: "ACTIVE", activationRequired: false } as const;
  const localEmails = emails.length ? await db.user.findMany({
    where: { ...status, email: { in: emails, mode: "insensitive" }, emailVerifiedAt: { not: null } }, select: { id: true, email: true },
  }) : [];
  // Prisma's relation query also selects protected identity columns under mzt_worker.
  const localTelegram = subjects.length ? await db.$queryRaw<{ userId: string; providerId: string }[]>`
    SELECT a."userId", a."providerId" FROM "AuthIdentity" a JOIN "User" u ON u.id = a."userId"
    WHERE a.provider = 'TELEGRAM' AND a."verifiedAt" IS NOT NULL AND a."providerId" = ANY(${subjects}::text[])
      AND u.role = 'USER' AND u.status = 'ACTIVE' AND NOT u."activationRequired"` : [];
  const byEmail = new Map<string, string | null>();
  for (const user of localEmails) {
    const key = user.email!.toLowerCase();
    byEmail.set(key, byEmail.has(key) ? null : user.id);
  }
  const byTelegram = new Map(localTelegram.map(identity => [identity.providerId, identity.userId]));
  const candidates = new Map<number, { userId: string | null; code: string }>();
  for (const remote of users) {
    const emailMatch = remote.email ? byEmail.get(remote.email.toLowerCase()) : undefined;
    const telegramMatch = remote.telegramId == null ? undefined : byTelegram.get(String(remote.telegramId));
    if (emailMatch === null) {
      candidates.set(remote.id, { userId: null, code: "PANEL_CONTACT_AMBIGUOUS" });
      continue;
    }
    const userId = emailMatch ?? telegramMatch;
    if (!userId) continue;
    const conflicting = (remote.email && !emailMatch) || (remote.telegramId != null && !telegramMatch) ||
      (emailMatch && telegramMatch && emailMatch !== telegramMatch);
    if (conflicting) {
      candidates.set(remote.id, { userId: emailMatch && telegramMatch && emailMatch !== telegramMatch ? null : userId,
        code: "PANEL_CONTACT_AMBIGUOUS" });
      continue;
    }
    const trusted = trustedTag && remote.tag === trustedTag && !!remote.marker && remote.status === "ACTIVE" && remote.expiresAt > now;
    candidates.set(remote.id, { userId, code: trusted ? "PANEL_CONTACT_CANDIDATE" : "PANEL_CONTACT_UNTRUSTED" });
  }
  return candidates;
}

// A candidate is a veto, never authorization to bind. Transport errors propagate
// to the revision processor so its existing retry and review policy still applies.
export async function lookupFirstProfile(panel: AssignmentPanel, contacts: PanelContacts, guard: () => Promise<void>) {
  if (!contacts.email && !contacts.telegramId) return "PANEL_IDENTITY_UNVERIFIED";
  // A version mismatch must never fall through to the manual adoption contains query.
  const search = panel.openIdentitySearch ? await panel.openIdentitySearch(guard) : panel.findUsersByContact;
  if (!search) return "PANEL_LOOKUP_INCOMPLETE";
  let candidate: number | undefined;
  let incomplete = false;
  let covered = true;
  for (const field of ["telegramId", "email"] as const) {
    if (contacts[field] === undefined) continue;
    const value = String(contacts[field]);
    if (!panel.openIdentitySearch) await guard();
    const { users, total, evidence } = await search(field, value);
    if (panel.openIdentitySearch) await guard();
    if (total !== users.length) incomplete = true;
    if (evidence?.scope !== "complete-exact-identity" ||
        evidence.instance !== panel.instance || evidence.origin !== panel.origin ||
        evidence.field !== field || evidence.value !== value) covered = false;
    for (const row of users) {
      const actual = field === "email" ? row.email?.toLowerCase() : row.telegramId;
      if (actual !== contacts[field] || !Number.isSafeInteger(row.id) || row.id <= 0) {
        incomplete = true;
        continue;
      }
      if (users.length > 1 || (candidate !== undefined && candidate !== row.id) ||
          (row.email != null && row.email.toLowerCase() !== contacts.email) ||
          (row.telegramId != null && row.telegramId !== contacts.telegramId)) return "PANEL_CONTACT_CONFLICT";
      candidate = row.id;
    }
  }
  if (incomplete) return "PANEL_LOOKUP_INCOMPLETE";
  if (candidate !== undefined) return "PANEL_EXISTING_PROFILE_REVIEW";
  return covered ? "ABSENT" : "PANEL_LOOKUP_INCOMPLETE";
}

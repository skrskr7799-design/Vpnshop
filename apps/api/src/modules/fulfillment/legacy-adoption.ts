import { createHash } from "node:crypto";
import type { PanelInventoryFinding, Prisma } from "@prisma/client";
import { RevisionReview } from "./revision.queue";
import { prisma } from "../../lib/prisma";
import { dbNow } from "../commerce/offers";
import type { AssignmentPanel, PanelUser } from "../remnawave/remnawave.assignment";
import type { PanelContacts } from "../remnawave/remnawave.client";
import { adoptionPolicy, type AdoptionPolicy } from "./adoption-policy";

export function legacySnapshot(policy: AdoptionPolicy, userId: string, profile: PanelUser) {
  // Bind the scan to its exact generation and rights. Mutable notes are never evidence.
  const fingerprint = createHash("sha256").update(JSON.stringify([userId, profile.id, profile.username, profile.createdAt,
    profile.telegramId, profile.email, profile.status, profile.expiresAt, profile.deviceLimit, [...profile.squads].sort()])).digest("hex");
  return "legacy:" + policy.commandId + ":" + fingerprint;
}

export function legacyProof(profile: PanelUser, policy: AdoptionPolicy, finding: PanelInventoryFinding,
  contacts: PanelContacts, now: Date) {
  return !!finding.userId && Number.isSafeInteger(profile.id) && profile.id > 0 && BigInt(profile.id) === finding.remoteUserId &&
    !!profile.username && !!profile.createdAt && profile.createdAt <= now && !!contacts.telegramId &&
    profile.telegramId === contacts.telegramId && (profile.email === null || (!!profile.email && profile.email === contacts.email)) &&
    profile.status === "ACTIVE" && profile.expiresAt > now && Number.isFinite(+profile.expiresAt) &&
    Number.isInteger(profile.deviceLimit) && profile.deviceLimit! > 0 && profile.deviceLimit! <= 2147483647 &&
    profile.squads.length > 0 && new Set(profile.squads).size === profile.squads.length &&
    profile.squads.every(id => policy.squads.includes(id)) &&
    finding.adoptionApproval === legacySnapshot(policy, finding.userId, profile);
}

export async function currentLegacyPolicy(db: Prisma.TransactionClient, panel: AssignmentPanel,
  finding: PanelInventoryFinding, now: Date) {
  const policy = await adoptionPolicy(db, panel);
  if (!policy || !panel.contractCurrent?.() || !finding.adoptionApproval?.startsWith("legacy:" + policy.commandId + ":"))
    return null;
  const latest = await db.panelInventory.findFirst({ where: { panelInstance: panel.instance, panelOrigin: panel.origin,
    status: "COMPLETED", discoveryUserId: null, createdAt: { gte: new Date(policy.since) }, finishedAt: { gt: new Date(+now - 30 * 60_000) } },
    orderBy: [{ finishedAt: "desc" }, { id: "desc" }], select: { id: true } });
  return latest?.id === finding.inventoryId ? policy : null;
}

export async function inspectLegacy(panel: AssignmentPanel, finding: PanelInventoryFinding, leaseId: string,
  contacts: PanelContacts, policy: AdoptionPolicy) {
  const guard = async () => {
    const now = await dbNow(prisma);
    const owned = await prisma.panelInventoryFinding.findFirst({ where: { id: finding.id,
      adoptionLeaseId: leaseId, adoptionState: "QUEUED", adoptionLeaseUntil: { gt: new Date(+now + panel.timeoutMs) } },
      select: { id: true } });
    if (!owned || !panel.contractCurrent?.()) throw new RevisionReview("PANEL_CANDIDATE_STALE");
  };
  if (!contacts.telegramId) throw new RevisionReview("PANEL_IDENTITY_UNVERIFIED");
  const search = await panel.openIdentitySearch?.(guard);
  if (!search) throw new RevisionReview("PANEL_LOOKUP_INCOMPLETE");
  let candidate: PanelUser | undefined;
  for (const field of ["telegramId", "email"] as const) {
    if (contacts[field] === undefined) continue;
    const value = String(contacts[field]);
    const { users, total, evidence } = await search(field, value);
    if (total !== users.length || evidence?.scope !== "complete-exact-identity" || evidence.field !== field ||
        evidence.value !== value || evidence.origin !== panel.origin || evidence.instance !== panel.instance)
      throw new RevisionReview("PANEL_LOOKUP_INCOMPLETE");
    if (field === "email" && candidate?.email === null && !users.length) continue;
    const row = users[0];
    if (users.length !== 1 || !row || row[field] !== contacts[field] || !legacyProof(row, policy, finding, contacts, await dbNow(prisma)))
      throw new RevisionReview("PANEL_CONTACT_AMBIGUOUS");
    if (field === "telegramId") {
      if (evidence.legacy?.policyId !== policy.commandId || evidence.legacy.remoteId !== row.id ||
          evidence.legacy.createdAt !== row.createdAt!.toISOString()) throw new RevisionReview("PANEL_LOOKUP_INCOMPLETE");
      candidate = row;
    }
  }
  await guard();
  const remote = candidate && await panel.readBack(candidate.id);
  if (!remote || !legacyProof(remote, policy, finding, contacts, await dbNow(prisma)))
    throw new RevisionReview("PANEL_ADOPTION_PROOF_CHANGED");
  return remote;
}

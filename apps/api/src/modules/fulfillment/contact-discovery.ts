import { createHash } from "node:crypto";
import { z } from "zod";
import type { PanelInventory, PanelInventoryFinding, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { dbNow } from "../commerce/offers";
import { lockStaffWrites } from "../admin/auth/write-lock";
import { writeAudit } from "../admin/admin.audit";
import type { AssignmentPanel, PanelUser } from "../remnawave/remnawave.assignment";
import type { PanelContacts } from "../remnawave/remnawave.client";
import { RemnawaveError } from "../remnawave/remnawave.errors";
import { contactPolicy, enabledFor, supersededContact, type ContactPolicy } from "./adoption-policy";
import { confirmedPanelContacts } from "./panel-contacts";
import { RevisionReview } from "./revision.queue";
import { backoffMs } from "./fulfillment.backoff";

export const contactCandidate = "PANEL_VISIBLE_CANDIDATE";
export const rejectedContact = "PANEL_ADOPTION_REJECTED";
export const contactWindow = 30 * 60_000;
export const searchBudget = (panel: AssignmentPanel) => 22 * panel.timeoutMs + 30_000;

export function validPolicy(profile: PanelUser) {
  const limit = profile.deviceLimit;
  return (limit === null || (Number.isInteger(limit) && limit >= 0 && limit <= 2147483647)) &&
    new Set(profile.squads).size === profile.squads.length && profile.squads.every(id => z.uuid().safeParse(id).success);
}

export function contactSnapshot(policy: ContactPolicy, userId: string, contacts: PanelContacts, profile: PanelUser) {
  return "visible:" + policy.commandId + ":" + createHash("sha256").update(JSON.stringify([
    policy.instance, policy.origin, userId, contacts.email, contacts.telegramId,
    profile.id, profile.username, profile.createdAt, profile.adoptionDigest, profile.email?.toLowerCase(),
    profile.telegramId, profile.status, profile.expiresAt, profile.deviceLimit, [...profile.squads].sort(),
  ])).digest("hex");
}

function verify(profile: PanelUser, contacts: PanelContacts, now: Date) {
  if (!profile.adoptionDigest || !profile.createdAt || !(profile.createdAt <= now) || !profile.username ||
      !Number.isSafeInteger(profile.id) || profile.id <= 0 || !validPolicy(profile))
    throw new RevisionReview("PANEL_ADOPTION_PARAMETERS");
  if (profile.status !== "ACTIVE" || !(profile.expiresAt > now)) throw new RevisionReview("PANEL_INACTIVE_PROFILE");
  if (profile.email === undefined || profile.telegramId === undefined || (!profile.email && !profile.telegramId) ||
      (profile.email !== null && profile.email.toLowerCase() !== contacts.email) ||
      (profile.telegramId !== null && profile.telegramId !== contacts.telegramId))
    throw new RevisionReview("PANEL_CONTACT_CONFLICT");
}

// A bounded visible match is useful only for operator-authorized positive adoption.
export async function visibleCandidate(panel: AssignmentPanel, policy: ContactPolicy, userId: string,
  contacts: PanelContacts, guard: () => Promise<void>, seen?: Set<number>) {
  if (!panel.searchVisibleContacts || (!contacts.email && !contacts.telegramId))
    throw new RevisionReview("PANEL_IDENTITY_UNVERIFIED");
  const matches = new Map<keyof PanelContacts, PanelUser>();
  for (const field of ["telegramId", "email"] as const) {
    if (contacts[field] === undefined) continue;
    await guard();
    const rows = await panel.searchVisibleContacts(field, String(contacts[field]), guard);
    for (const row of rows) if (Number.isSafeInteger(row.id) && row.id > 0) seen?.add(row.id);
    if (rows.length > 1) throw new RevisionReview("PANEL_CONTACT_AMBIGUOUS");
    const row = rows[0];
    if (!row) continue;
    if ((field === "email" ? row.email?.toLowerCase() : row.telegramId) !== contacts[field])
      throw new RevisionReview("PANEL_LOOKUP_INCOMPLETE");
    matches.set(field, row);
  }
  await guard();
  const candidate = matches.get("telegramId") ?? matches.get("email");
  if (!candidate) return null;
  verify(candidate, contacts, await dbNow(prisma));
  const snapshot = contactSnapshot(policy, userId, contacts, candidate);
  for (const field of ["telegramId","email"] as const) {
    const row = matches.get(field);
    if (row && row.id !== candidate.id) throw new RevisionReview("PANEL_CONTACT_AMBIGUOUS");
    if (!row && candidate[field] !== null) throw new RevisionReview("PANEL_LOOKUP_INCOMPLETE");
    if (row && contactSnapshot(policy, userId, contacts, row) !== snapshot)
      throw new RevisionReview("PANEL_ADOPTION_PROOF_CHANGED");
  }
  return candidate;
}

// Full scans can veto a positive match, but are never required to prove one.
export async function knownConflict(db: Prisma.TransactionClient, panel: AssignmentPanel, userId: string, profile: PanelUser) {
  if (profile.email && await db.user.findFirst({ where: { id: { not: userId }, emailVerifiedAt: { not: null },
    email: { equals: profile.email, mode: "insensitive" } }, select: { id: true } })) return true;
  const full = await db.panelInventory.findFirst({ where: { panelInstance: panel.instance, panelOrigin: panel.origin,
    discoveryUserId: null, status: "COMPLETED", discoveryPolicyId: { not: null } },
    orderBy: [{ finishedAt: "desc" }, { id: "desc" }], select: { id: true } });
  return !!full && !!await db.panelInventoryFinding.findFirst({ where: { inventoryId: full.id, OR: [
    { userId, remoteUserId: { not: BigInt(profile.id) } },
    { remoteUserId: BigInt(profile.id), code: "PANEL_CONTACT_AMBIGUOUS" },
  ] }, select: { id: true } });
}

export async function latestContactInventory(db: Prisma.TransactionClient, panel: AssignmentPanel,
  policy: ContactPolicy, userId: string) {
  const latest = await db.panelInventory.findFirst({ where: { discoveryUserId: userId,
    discoveryPolicyId: policy.commandId, panelInstance: panel.instance, panelOrigin: panel.origin },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, status: true } });
  return latest?.status === "COMPLETED" ? latest.id : null;
}

export async function admissionPolicy(db: Prisma.TransactionClient, panel: AssignmentPanel,
  finding: PanelInventoryFinding, now: Date) {
  const policy = await contactPolicy(db);
  // A fresh staff command renews only the read/verification window for this exact
  // snapshot. It never renews automatic authority or permits a different profile.
  const requestedAt = finding.adoptionActorId ? finding.adoptionRequestedAt : finding.createdAt;
  if (!enabledFor(policy, panel) || (!finding.adoptionActorId && policy.mode !== "AUTO") ||
      !finding.userId || finding.adoptionCode === supersededContact ||
      !finding.adoptionApproval?.startsWith("visible:" + policy.commandId + ":") ||
      !requestedAt || +requestedAt > +now || +now - +requestedAt >= contactWindow || !panel.contractCurrent?.()) return null;
  return await latestContactInventory(db, panel, policy, finding.userId) === finding.inventoryId ? policy : null;
}

export async function inspectContact(panel: AssignmentPanel, finding: PanelInventoryFinding, leaseId: string, contacts: PanelContacts) {
  const now = await dbNow(prisma);
  const policy = await admissionPolicy(prisma, panel, finding, now);
  if (!policy) throw new RevisionReview("PANEL_CANDIDATE_STALE");
  const guard = async () => {
    const at = await dbNow(prisma);
    if (!panel.contractCurrent?.() || !await prisma.panelInventoryFinding.findFirst({ where: {
      id: finding.id, adoptionState: "QUEUED", adoptionLeaseId: leaseId,
      adoptionLeaseUntil: { gt: new Date(+at + panel.timeoutMs) } }, select: { id: true } }))
      throw new RevisionReview("PANEL_CANDIDATE_STALE");
  };
  const userId = finding.userId!;
  const candidate = await visibleCandidate(panel, policy, userId, contacts, guard);
  if (!candidate || BigInt(candidate.id) !== finding.remoteUserId ||
      contactSnapshot(policy, userId, contacts, candidate) !== finding.adoptionApproval)
    throw new RevisionReview("PANEL_ADOPTION_PROOF_CHANGED");
  await guard();
  const remote = await panel.readBack(candidate.id);
  await guard();
  if (!remote || contactSnapshot(policy, userId, contacts, remote) !== finding.adoptionApproval)
    throw new RevisionReview("PANEL_ADOPTION_PROOF_CHANGED");
  verify(remote, contacts, await dbNow(prisma));
  return remote;
}

export function discoveryError(error: unknown) {
  if (error instanceof RevisionReview) return error.message;
  if (error instanceof RemnawaveError && error.kind === "unauthorized") return "PANEL_AUTH_FAILED";
  return error instanceof RemnawaveError && error.retryable ? "PANEL_READ_FAILED" : "PANEL_LOOKUP_INCOMPLETE";
}

export async function discover(panel: AssignmentPanel, run: PanelInventory, leaseId: string) {
  const userId = run.discoveryUserId!;
  const owned = { id: run.id, status: "RUNNING" as const, leaseId };
  const policy = await contactPolicy(prisma);
  const contacts = await confirmedPanelContacts(prisma, userId, "first-create");
  const guard = async () => {
    const at = await dbNow(prisma);
    if (!panel.contractCurrent?.() || !await prisma.panelInventory.findFirst({ where: { ...owned,
      leaseUntil: { gt: new Date(+at + panel.timeoutMs) } }, select: { id: true } }))
      throw new RevisionReview("PANEL_CANDIDATE_STALE");
  };
  const seen = new Set<number>();
  let candidate: PanelUser | null = null;
  let code: string | null = null;
  try {
    if (!enabledFor(policy, panel) || policy.commandId !== run.discoveryPolicyId)
      throw new RevisionReview("PANEL_CANDIDATE_STALE");
    if (await prisma.panelBinding.findFirst({ where: { subscription: { userId }, remoteUserId: { not: null } } }))
      throw new RevisionReview("PANEL_ALREADY_BOUND");
    candidate = await visibleCandidate(panel, policy, userId, contacts, guard, seen);
    if (!candidate) code = "PANEL_NO_VISIBLE_MATCH";
  } catch (error) {
    code = discoveryError(error);
  }
  await prisma.$transaction(async db => {
    await lockStaffWrites(db);
    const at = await dbNow(db);
    const current = await contactPolicy(db);
    const currentContacts = await confirmedPanelContacts(db, userId, "first-create");
    if (!enabledFor(current, panel) || current.commandId !== run.discoveryPolicyId ||
        currentContacts.email !== contacts.email || currentContacts.telegramId !== contacts.telegramId)
      code = "PANEL_CANDIDATE_STALE";
    if (candidate && !code) {
      if (await db.panelBinding.findFirst({ where: { panelInstance: panel.instance,
        OR: [{ remoteUserId: BigInt(candidate.id) }, { username: candidate.username }] } })) code = "PANEL_IDENTITY_CONFLICT";
      else if (await db.subscription.findUnique({ where: { userId } }) ||
          await db.order.findFirst({ where: { userId }, select: { id: true } })) code = "PANEL_ADOPTION_LOCAL_RIGHTS";
    }
    const retry = code === "PANEL_READ_FAILED" && run.failures < 4;
    const complete = !code || code === "PANEL_NO_VISIBLE_MATCH" || code === "PANEL_ALREADY_BOUND";
    const result = await db.panelInventory.updateMany({ where: { ...owned, leaseUntil: { gt: at } }, data: {
      status: retry ? "RUNNING" : complete ? "COMPLETED" : "FAILED", leaseId: null, leaseUntil: null,
      finishedAt: retry ? null : at, errorCode: code, matched: candidate && !code ? 1 : 0, conflicts: complete || retry ? 0 : 1,
      ...(retry && { failures: { increment: 1 }, dueAt: new Date(+at + backoffMs(run.failures + 1)) }),
    } });
    // A completed fresh visible result replaces historical targeted findings, not
    // the independent full-scan veto or the strict proof required for creation.
    // Failed/incomplete/canceled searches must never clear existing conflicts.
    const snapshot = candidate && current && !code ? contactSnapshot(current, userId, contacts, candidate) : null;
    // Rejecting an exact snapshot survives rescans and policy changes, not a change
    // in identity or terms. A rejection never counts as a negative search.
    const rejected = snapshot && candidate ? await db.panelInventoryFinding.findFirst({ where: {
      userId, remoteUserId: BigInt(candidate.id), code: contactCandidate, adoptionState: "REJECTED",
      adoptionApproval: { endsWith: ":" + snapshot.split(":").at(-1)! },
      inventory: { discoveryUserId: userId, panelInstance: panel.instance, panelOrigin: panel.origin },
    }, select: { id: true } }) : null;
    if (result.count && (!code || code === "PANEL_NO_VISIBLE_MATCH")) {
      const historical = {
        userId, inventoryId: { not: run.id }, inventory: { discoveryUserId: userId,
          panelInstance: panel.instance, panelOrigin: panel.origin },
        OR: [{ adoptionCode: null }, { adoptionCode: { not: supersededContact } }],
      };
      const replaced = await db.panelInventoryFinding.updateMany({ where: {
        ...historical, AND: [{ OR: [{ adoptionState: null }, { adoptionState: { notIn: ["ADOPTED","REJECTED"] } }] }],
      }, data: { adoptionState: "REVIEW", adoptionCode: supersededContact, adoptionLeaseId: null, adoptionLeaseUntil: null } });
      const archivedRejections = await db.panelInventoryFinding.updateMany({ where: {
        ...historical, adoptionState: "REJECTED",
      }, data: { adoptionCode: supersededContact } });
      if (replaced.count || archivedRejections.count) await writeAudit(db, { actorId: null, action: "inventory.contact_superseded",
        entity: "inventory", entityId: run.id, data: { userId, replaced: replaced.count + archivedRejections.count, result: code ?? contactCandidate } });
    }
    if (result.count && !candidate && seen.size && !retry && code && code !== "PANEL_CANDIDATE_STALE") {
      const reason = code;
      await db.panelInventoryFinding.createMany({ data: [...seen].map(id => ({
        inventoryId: run.id, userId, createdAt: at, remoteUserId: BigInt(id),
        code: reason, adoptionCode: reason, adoptionState: "REVIEW",
      })) });
    }
    if (result.count && candidate && current && code !== "PANEL_CANDIDATE_STALE") {
      await db.panelInventoryFinding.create({ data: { inventoryId: run.id, userId, createdAt: at,
        remoteUserId: BigInt(candidate.id), code: code ?? contactCandidate, adoptionCode: code ?? (rejected ? rejectedContact : null),
        adoptionState: code ? "REVIEW" : rejected ? "REJECTED" : current.mode === "AUTO" ? "QUEUED" : null,
        adoptionApproval: snapshot,
        contactSummary: { expiresAt: candidate.expiresAt.toISOString(), deviceLimit: candidate.deviceLimit,
          methods: [...(candidate.email ? ["EMAIL"] : []), ...(candidate.telegramId != null ? ["TELEGRAM"] : [])] } } });
    }
  });
  return 1;
}

import { randomUUID } from "node:crypto";
import type { PanelInventoryFinding, Prisma } from "@prisma/client";
import { AppError } from "../../lib/errors";
import { isUniqueViolation } from "../../lib/db-errors";
import { prisma } from "../../lib/prisma";
import { lockStaffWrites } from "../admin/auth/write-lock";
import { can, isAdminRole } from "../admin/admin.permissions";
import { dbNow } from "../commerce/offers";
import type { AssignmentPanel, PanelUser } from "../remnawave/remnawave.assignment";
import type { PanelContacts } from "../remnawave/remnawave.client";
import { auditDecision, createSubscription, projectAssignment, subscriptionTransaction } from "../subscriptions/store";
import { confirmedPanelContacts } from "./panel-contacts";

const maxScanAge = 30 * 60_000;

export async function queuePanelAdoption(db: Prisma.TransactionClient, panel: AssignmentPanel | undefined, id: string, actorId: string) {
  if (!panel?.findUsersByContact || !panel.discoveryTag) throw new AppError(503, "PANEL_ADOPTION_DISABLED");
  const candidate = await db.panelInventoryFinding.findUnique({ where: { id } });
  if (!candidate || !await eligibleFinding(db, panel, candidate)) throw new AppError(409, "PANEL_CANDIDATE_STALE");
  const changed = await db.panelInventoryFinding.updateMany({ where: { id, OR: [{ adoptionState: null }, { adoptionState: "REVIEW" }] },
    data: { adoptionState: "QUEUED", adoptionActorId: actorId, adoptionLeaseId: null, adoptionLeaseUntil: null, adoptionCode: null } });
  if (!changed.count) throw new AppError(409, "PANEL_ADOPTION_ALREADY_REQUESTED");
  return { id, status: "QUEUED" };
}

export async function latestAdoptionInventory(db: Prisma.TransactionClient, panel?: AssignmentPanel) {
  if (!panel?.findUsersByContact || !panel.discoveryTag) return undefined;
  const now = await dbNow(db);
  const latest = await db.panelInventory.findFirst({ where: {
    panelInstance: panel.instance, panelOrigin: panel.origin, discoveryTag: panel.discoveryTag,
    status: "COMPLETED", finishedAt: { gt: new Date(+now - maxScanAge) },
  }, orderBy: [{ finishedAt: "desc" }, { id: "desc" }], select: { id: true } });
  return latest?.id;
}

async function eligibleFinding(db: Prisma.TransactionClient, panel: AssignmentPanel, finding: PanelInventoryFinding) {
  return !!finding.userId && finding.code === "PANEL_CONTACT_CANDIDATE" &&
    await latestAdoptionInventory(db, panel) === finding.inventoryId;
}

export async function queueInventoryAdoption(db: Prisma.TransactionClient, panel: AssignmentPanel | undefined, inventoryId: string, actorId: string) {
  if (await latestAdoptionInventory(db, panel) !== inventoryId) throw new AppError(409, "PANEL_CANDIDATE_STALE");
  const count = await db.panelInventoryFinding.updateMany({ where: {
    inventoryId, userId: { not: null }, code: "PANEL_CONTACT_CANDIDATE", adoptionState: null,
  }, data: { adoptionState: "QUEUED", adoptionActorId: actorId } });
  return { id: inventoryId, queued: count.count };
}

export async function cancelInventoryAdoption(db: Prisma.TransactionClient, inventoryId: string) {
  const count = await db.panelInventoryFinding.updateMany({ where: { inventoryId, adoptionState: "QUEUED" },
    data: { adoptionState: "REVIEW", adoptionCode: "PANEL_ADOPTION_CANCELED", adoptionLeaseId: null, adoptionLeaseUntil: null } });
  return { id: inventoryId, canceled: count.count };
}

function matchesContacts(remote: PanelUser, contacts: PanelContacts) {
  return (remote.email != null || remote.telegramId != null) &&
    (remote.email == null || remote.email.toLowerCase() === contacts.email) &&
    (remote.telegramId == null || remote.telegramId === contacts.telegramId);
}

function profileProof(panel: AssignmentPanel, profile: PanelUser | null, candidate: PanelInventoryFinding, now: Date) {
  return profile && Number.isSafeInteger(profile.id) && BigInt(profile.id) === candidate.remoteUserId &&
    !!profile.marker && profile.tag === panel.discoveryTag && profile.status === "ACTIVE" && profile.expiresAt > now &&
    Number.isInteger(profile.deviceLimit) && profile.deviceLimit! > 0 && profile.squads.length > 0 &&
    profile.squads.every(id => panel.allowedSquads?.includes(id));
}

export async function advancePanelAdoption(panel: AssignmentPanel) {
  if (!panel.findUsersByContact || !panel.discoveryTag) return 0;
  const now = await dbNow(prisma);
  const scope = { adoptionState: "QUEUED", OR: [{ adoptionLeaseUntil: null }, { adoptionLeaseUntil: { lte: now } }],
    inventory: { panelInstance: panel.instance, panelOrigin: panel.origin, discoveryTag: panel.discoveryTag } };
  const finding = await prisma.panelInventoryFinding.findFirst({ where: scope, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  if (!finding?.userId || !finding.adoptionActorId) return 0;
  const { id, userId, adoptionActorId } = finding;
  const leaseId = randomUUID();
  const leaseUntil = new Date(+now + 3 * panel.timeoutMs + 30_000);
  const claimed = await prisma.panelInventoryFinding.updateMany({ where: { id, ...scope },
    data: { adoptionLeaseId: leaseId, adoptionLeaseUntil: leaseUntil } });
  if (!claimed.count) return 0;
  const owned = { id, adoptionState: "QUEUED", adoptionLeaseId: leaseId };
  const review = async (code: string) => {
    await prisma.panelInventoryFinding.updateMany({ where: owned,
      data: { adoptionState: "REVIEW", adoptionLeaseId: null, adoptionLeaseUntil: null, adoptionCode: code } });
    return 1;
  };

  if (!await eligibleFinding(prisma, panel, finding)) return review("PANEL_CANDIDATE_STALE");
  let remote: PanelUser | null;
  try {
    remote = await panel.readBack(Number(finding.remoteUserId));
    const contacts = await confirmedPanelContacts(prisma, userId);
    if (!remote || !profileProof(panel, remote, finding, now) || !matchesContacts(remote, contacts)) {
      return review("PANEL_ADOPTION_PROOF_CHANGED");
    }
    const lookups: Array<["email" | "telegramId", string]> = [];
    if (remote.email) lookups.push(["email", remote.email.toLowerCase()]);
    if (remote.telegramId != null) lookups.push(["telegramId", String(remote.telegramId)]);
    for (const [field, value] of lookups) {
      const result = await panel.findUsersByContact(field, value);
      if (result.total !== result.users.length) return review("PANEL_CONTACT_AMBIGUOUS");
      const exact = result.users.filter(row => field === "email" ? row.email?.toLowerCase() === value : String(row.telegramId) === value);
      const current = exact[0];
      if (exact.length !== 1 || !current || !profileProof(panel, current, finding, now) ||
          current.username !== remote.username || current.marker !== remote.marker ||
          current.email?.toLowerCase() !== remote.email?.toLowerCase() || current.telegramId !== remote.telegramId ||
          !matchesContacts(current, contacts)) {
        return review("PANEL_CONTACT_AMBIGUOUS");
      }
      remote = current;
    }
  } catch {
    return review("PANEL_READ_FAILED");
  }
  if (!remote) return review("PANEL_ADOPTION_PROOF_CHANGED");
  const profile = remote;
  try {
    await subscriptionTransaction(async db => {
      await lockStaffWrites(db);
      const at = await dbNow(db);
      const locked = await db.panelInventoryFinding.updateMany({
        where: { ...owned, adoptionLeaseUntil: { gt: at }, userId, adoptionActorId },
        data: { adoptionCode: null },
      });
      if (!locked.count) return;
      const admin = await db.staffCredential.findUnique({ where: { userId: adoptionActorId },
        select: { deactivatedAt: true, user: { select: { role: true, status: true } } } });
      if (!admin || admin.deactivatedAt || admin.user.status !== "ACTIVE" || !isAdminRole(admin.user.role) ||
          !can(admin.user.role, "bindings:write")) throw new AppError(403, "PANEL_ADOPTION_ACTOR_REVOKED");
      const [owner] = await db.$queryRaw<{ eligible: boolean }[]>`SELECT mzt_lock_panel_profile_owner(${userId}) AS eligible`;
      if (!owner?.eligible || !profileProof(panel, profile, finding, at) || !await eligibleFinding(db, panel, finding) ||
          !matchesContacts(profile, await confirmedPanelContacts(db, userId))) {
        throw new AppError(409, "PANEL_ADOPTION_PROOF_CHANGED");
      }
      // Payment allocation takes the same unique subscription key and row lock.
      const subscription = await createSubscription(db, userId);
      if (subscription.legacyUnverified || subscription.revision !== 0) throw new AppError(409, "PANEL_ADOPTION_LOCAL_RIGHTS");
      const baseline = await projectAssignment(db, subscription, at, "PANEL_ADOPTION_BASELINE", true);
      await db.panelBinding.create({ data: {
        subscriptionId: subscription.id, panelInstance: panel.instance, origin: panel.origin, username: profile.username,
        marker: profile.marker!, remoteUserId: BigInt(profile.id), confirmedRevision: baseline.revision, confirmedAt: at,
      } });
      const observation = await db.panelObservation.create({ data: {
        assignmentId: baseline.id, panelInstance: panel.instance, revision: baseline.revision, remoteUserId: BigInt(profile.id),
        status: profile.status, expiresAt: profile.expiresAt, deviceLimit: profile.deviceLimit, squads: profile.squads,
        owner: leaseId, generation: 1n, comparison: "PANEL_PROFILE_ADOPTED", observedAt: now,
      } });
      const period = await db.periodGrant.create({ data: {
        subscriptionId: subscription.id, serial: 1, startAt: at, endAt: profile.expiresAt, createdAt: at,
        deviceLimit: profile.deviceLimit!, calendarVersion: 1, panelObservationId: observation.id,
      } });
      await projectAssignment(db, { ...subscription, revision: baseline.revision }, at, "PANEL_PROFILE_ADOPTED", true);
      await db.panelInventoryFinding.update({ where: { id },
        data: { adoptionState: "ADOPTED", adoptionLeaseId: null, adoptionLeaseUntil: null, adoptionCode: "PANEL_PROFILE_ADOPTED" } });
      await auditDecision(db, subscription.id, "subscription.panel_profile_adopted", { findingId: id, periodId: period.id }, adoptionActorId);
    });
  } catch (error) {
    if (error instanceof AppError) return review(error.code);
    if (isUniqueViolation(error)) return review("PANEL_IDENTITY_CONFLICT");
    throw error;
  }
  return 1;
}

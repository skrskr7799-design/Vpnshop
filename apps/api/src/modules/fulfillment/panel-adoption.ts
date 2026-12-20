import { contactPolicy, enabledFor, supersededContact } from "./adoption-policy";
import { knownConflict, admissionPolicy, contactCandidate, rejectedContact, contactSnapshot, latestContactInventory, discoveryError, inspectContact, searchBudget, validPolicy } from "./contact-discovery";
import { backoffMs } from "./fulfillment.backoff";
import { lockTerm } from "../subscriptions/term";
import { RevisionReview } from "./revision.queue";
import { currentLegacyPolicy, inspectLegacy, legacyProof } from "./legacy-adoption";
import { legacyMarker } from "./legacy-binding";
import { createHash, randomUUID } from "node:crypto";
import type { PanelInventoryFinding, Prisma } from "@prisma/client";
import { AppError } from "../../lib/errors";
import { isUniqueViolation } from "../../lib/db-errors";
import { prisma } from "../../lib/prisma";
import { lockStaffWrites } from "../admin/auth/write-lock";
import { can, isAdminRole } from "../admin/admin.permissions";
import { dbNow } from "../commerce/offers";
import type { AssignmentPanel, PanelUser } from "../remnawave/remnawave.assignment";
import type { PanelContacts } from "../remnawave/remnawave.client";
import { auditDecision, createSubscription, periodEnd, periodTail, projectAssignment, subscriptionTransaction } from "../subscriptions/store";
import { confirmedPanelContacts } from "./panel-contacts";

const maxScanAge = 30 * 60_000;

export async function queuePanelAdoption(db: Prisma.TransactionClient, panel: AssignmentPanel | undefined, id: string, actorId: string, approval?: string) {
  if (!panel || (await contactPolicy(db))?.mode === "OFF") throw new AppError(503, "PANEL_ADOPTION_DISABLED");
  const candidate = await db.panelInventoryFinding.findUnique({ where: { id } });
  if (!candidate || !await eligibleFinding(db, panel, candidate)) throw new AppError(409, "PANEL_CANDIDATE_STALE");
  const preview = candidate.adoptionPreview as { approval?: string; resolvable?: boolean } | null;
  if (approval && (!preview?.resolvable || preview.approval !== approval)) throw new AppError(409, "PANEL_ADOPTION_PREVIEW_CHANGED");
  const changed = await db.panelInventoryFinding.updateMany({ where: { id,
    ...(approval && { adoptionPreview: { path: ["approval"], equals: approval } }), OR: [{ adoptionState: null }, { adoptionState: "REVIEW" }] },
    data: { adoptionState: "QUEUED", adoptionActorId: actorId,
      ...(candidate.code === contactCandidate && { adoptionRequestedAt: await dbNow(db) }),
      adoptionApproval: candidate.code === contactCandidate ? candidate.adoptionApproval : approval ?? null, adoptionLeaseId: null, adoptionLeaseUntil: null, adoptionCode: null } });
  if (!changed.count) throw new AppError(409, "PANEL_ADOPTION_ALREADY_REQUESTED");
  return { id, status: "QUEUED" };
}

export async function rejectContactCandidate(db: Prisma.TransactionClient, panel: AssignmentPanel | undefined, id: string, actorId: string) {
  const finding = await db.panelInventoryFinding.findUnique({ where: { id } });
  if (!panel || !finding || finding.code !== contactCandidate || !await eligibleFinding(db, panel, finding))
    throw new AppError(409, "PANEL_CANDIDATE_STALE");
  const changed = await db.panelInventoryFinding.updateMany({ where: { id, OR: [{ adoptionState: null }, { adoptionState: "REVIEW" }] },
    data: { adoptionState: "REJECTED", adoptionCode: rejectedContact, adoptionActorId: actorId,
      adoptionLeaseId: null, adoptionLeaseUntil: null } });
  if (!changed.count) throw new AppError(409, "PANEL_ADOPTION_ALREADY_REQUESTED");
  return { id, status: "REJECTED" };
}

export async function reopenContactCandidate(db: Prisma.TransactionClient, panel: AssignmentPanel | undefined, id: string) {
  const policy = await contactPolicy(db);
  if (!panel || !enabledFor(policy, panel)) throw new AppError(409, "PANEL_CANDIDATE_STALE");
  const finding = await db.panelInventoryFinding.findFirst({ where: { id, code: contactCandidate, adoptionState: "REJECTED",
    adoptionCode: rejectedContact, inventory: { panelInstance: panel.instance, panelOrigin: panel.origin } } });
  if (!finding?.userId || !finding.adoptionApproval || !/^visible:[^:]+:[a-f0-9]{64}$/.test(finding.adoptionApproval) ||
      await db.panelBinding.findFirst({ where: { subscription: { userId: finding.userId }, remoteUserId: { not: null } } }))
    throw new AppError(409, "PANEL_CANDIDATE_STALE");
  await db.panelInventoryFinding.updateMany({ where: { userId: finding.userId, remoteUserId: finding.remoteUserId,
    code: contactCandidate, adoptionState: "REJECTED", adoptionApproval: { endsWith: ":" + finding.adoptionApproval.split(":").at(-1)! },
    inventory: { discoveryUserId: finding.userId, panelInstance: panel.instance, panelOrigin: panel.origin } },
    data: { adoptionState: "REVIEW" } });
  await db.panelInventory.createMany({ data: { panelInstance: panel.instance, panelOrigin: panel.origin,
    discoveryUserId: finding.userId, discoveryPolicyId: policy.commandId }, skipDuplicates: true });
  return { id, status: "REVIEW" };
}

export async function latestAdoptionInventory(db: Prisma.TransactionClient, panel?: AssignmentPanel) {
  if (!panel?.findUsersByContact || !panel.discoveryTag || (await contactPolicy(db))?.mode === "OFF") return undefined;
  const now = await dbNow(db);
  const latest = await db.panelInventory.findFirst({ where: {
    panelInstance: panel.instance, panelOrigin: panel.origin, discoveryTag: panel.discoveryTag,
    discoveryUserId: null, status: "COMPLETED", finishedAt: { gt: new Date(+now - maxScanAge) },
  }, orderBy: [{ finishedAt: "desc" }, { id: "desc" }], select: { id: true } });
  return latest?.id;
}

async function eligibleFinding(db: Prisma.TransactionClient, panel: AssignmentPanel, finding: PanelInventoryFinding) {
  if (finding.code === contactCandidate && finding.userId) {
    const policy = await contactPolicy(db);
    return enabledFor(policy, panel) && finding.adoptionCode !== supersededContact &&
      !!finding.adoptionApproval?.startsWith("visible:" + policy.commandId + ":") &&
      await latestContactInventory(db, panel, policy, finding.userId) === finding.inventoryId;
  }
  return !!finding.userId && ["PANEL_CONTACT_CANDIDATE", "PANEL_CONTACT_LOCAL_SUBSCRIPTION"].includes(finding.code) &&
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
    validPolicy(profile);
}

export async function advancePanelAdoption(panel: AssignmentPanel) {
  const manual = panel.findUsersByContact && panel.discoveryTag;
  if (!manual && !panel.openIdentitySearch && !panel.searchVisibleContacts) return 0;
  const now = await dbNow(prisma);
  const scope = { adoptionState: "QUEUED", OR: [{ adoptionLeaseUntil: null }, { adoptionLeaseUntil: { lte: now } }],
    inventory: { panelInstance: panel.instance, panelOrigin: panel.origin },
    AND: [{ OR: [
      { code: contactCandidate },
      ...(manual ? [{ adoptionActorId: { not: null }, inventory: { discoveryTag: panel.discoveryTag } }] : []),
      { adoptionActorId: null, adoptionApproval: { startsWith: "legacy:" } },
    ] }] };
  const finding = await prisma.panelInventoryFinding.findFirst({ where: scope, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
  if (!finding?.userId) return 0;
  const { id, userId, adoptionActorId } = finding;
  const visible = finding.code === contactCandidate;
  const automatic = adoptionActorId === null;
  const legacy = visible || automatic;
  const leaseId = randomUUID();
  const leaseUntil = new Date(+now + (visible ? searchBudget(panel) : (automatic ? 8 : 3) * panel.timeoutMs + 30_000));
  const claimed = await prisma.panelInventoryFinding.updateMany({ where: { id, ...scope },
    data: { adoptionLeaseId: leaseId, adoptionLeaseUntil: leaseUntil } });
  if (!claimed.count) return 0;
  const owned = { id, adoptionState: "QUEUED", adoptionLeaseId: leaseId };
  const review = async (code: string) => {
    await prisma.panelInventoryFinding.updateMany({ where: owned,
      data: { adoptionState: "REVIEW", adoptionLeaseId: null, adoptionLeaseUntil: null, adoptionCode: code } });
    return 1;
  };

  if (!automatic && !await eligibleFinding(prisma, panel, finding)) return review("PANEL_CANDIDATE_STALE");
  const contacts = await confirmedPanelContacts(prisma, userId, legacy ? "first-create" : "sync");
  let remote: PanelUser | null;
  try {
    if ((await contactPolicy(prisma))?.mode === "OFF") return review("PANEL_CANDIDATE_STALE");
    if (visible) {
      remote = await inspectContact(panel, finding, leaseId, contacts);
    } else if (automatic) {
      const policy = await currentLegacyPolicy(prisma, panel, finding, now);
      if (!policy) return review("PANEL_CANDIDATE_STALE");
      remote = await inspectLegacy(panel, finding, leaseId, contacts, policy);
    } else {
      remote = await panel.readBack(Number(finding.remoteUserId));
      if (remote && !validPolicy(remote)) return review("PANEL_ADOPTION_PARAMETERS");
      if (remote && !matchesContacts(remote, contacts)) return review("PANEL_CONTACT_CONFLICT");
      if (!remote || !profileProof(panel, remote, finding, now)) {
        return review("PANEL_ADOPTION_PROOF_CHANGED");
      }
      const lookups: Array<["email" | "telegramId", string]> = [];
      if (remote.email) lookups.push(["email", remote.email.toLowerCase()]);
      if (remote.telegramId != null) lookups.push(["telegramId", String(remote.telegramId)]);
      for (const [field, value] of lookups) {
        const result = await panel.findUsersByContact!(field, value);
        if (result.total !== result.users.length) return review("PANEL_CONTACT_AMBIGUOUS");
        const exact = result.users.filter(row => field === "email" ? row.email?.toLowerCase() === value : String(row.telegramId) === value);
        const current = exact[0];
        if (exact.length !== 1 || !current) return review("PANEL_CONTACT_AMBIGUOUS");
        if (+current.expiresAt !== +remote.expiresAt || current.deviceLimit !== remote.deviceLimit ||
            [...current.squads].sort().join() !== [...remote.squads].sort().join()) return review("PANEL_ADOPTION_PROOF_CHANGED");
        if (!profileProof(panel, current, finding, now) ||
            current.username !== remote.username || current.marker !== remote.marker ||
            current.email?.toLowerCase() !== remote.email?.toLowerCase() || current.telegramId !== remote.telegramId ||
            !matchesContacts(current, contacts)) {
          return review("PANEL_CONTACT_AMBIGUOUS");
        }
        remote = current;
      }
    }
  } catch (error) {
    if (visible) {
      const code = discoveryError(error);
      if (code !== "PANEL_READ_FAILED" || finding.adoptionFailures >= 4) return review(code);
      const retry = new Date(+(await dbNow(prisma)) + backoffMs(finding.adoptionFailures + 1));
      await prisma.panelInventoryFinding.updateMany({ where: owned, data: {
        adoptionLeaseId: null, adoptionLeaseUntil: retry, adoptionFailures: { increment: 1 }, adoptionCode: code,
      } });
      return 1;
    }
    if (error instanceof RevisionReview) return review(error.message);
    return review("PANEL_READ_FAILED");
  }
  if (!remote) return review("PANEL_ADOPTION_PROOF_CHANGED");
  const profile = remote;
  try {
    await subscriptionTransaction(async db => {
      await lockStaffWrites(db);
      const at = await dbNow(db);
      const locked = await db.panelInventoryFinding.updateMany({
        where: { ...owned, adoptionLeaseUntil: { gt: at }, userId, adoptionActorId, adoptionApproval: finding.adoptionApproval },
        data: { adoptionCode: null },
      });
      if (!locked.count) return;
      if (adoptionActorId !== null) {
        const admin = await db.staffCredential.findUnique({ where: { userId: adoptionActorId },
          select: { deactivatedAt: true, user: { select: { role: true, status: true } } } });
        if (!admin || admin.deactivatedAt || admin.user.status !== "ACTIVE" || !isAdminRole(admin.user.role) ||
            !can(admin.user.role, "bindings:write")) throw new AppError(403, "PANEL_ADOPTION_ACTOR_REVOKED");
      }
      await lockTerm(db, userId);
      const [owner] = await db.$queryRaw<{ eligible: boolean }[]>`SELECT mzt_lock_panel_profile_owner(${userId}) AS eligible`;
      if (!owner?.eligible) throw new AppError(409, "PANEL_ADOPTION_PROOF_CHANGED");
      const policy = !visible && automatic ? await currentLegacyPolicy(db, panel, finding, at) : null;
      const consent = visible ? await admissionPolicy(db, panel, finding, at) : null;
      if (visible) {
        const current = await confirmedPanelContacts(db, userId, "first-create");
        if (!consent || profile.expiresAt <= at ||
            contactSnapshot(consent, userId, current, profile) !== finding.adoptionApproval)
          throw new AppError(409, "PANEL_ADOPTION_PROOF_CHANGED");
        if (await knownConflict(db, panel, userId, profile)) throw new RevisionReview("PANEL_CONTACT_AMBIGUOUS");
        if (await db.order.findFirst({ where: { userId }, select: { id: true } }) ||
            await db.subscription.findUnique({ where: { userId } }))
          throw new AppError(409, "PANEL_ADOPTION_LOCAL_RIGHTS");
      } else if (automatic) {
        const current = await confirmedPanelContacts(db, userId, "first-create");
        if (!policy || current.email !== contacts.email || current.telegramId !== contacts.telegramId ||
            !legacyProof(profile, policy, finding, current, at)) throw new AppError(409, "PANEL_ADOPTION_PROOF_CHANGED");
      } else {
        if (!await eligibleFinding(db, panel, finding)) throw new AppError(409, "PANEL_CANDIDATE_STALE");
        if (!profileProof(panel, profile, finding, at)) throw new AppError(409, "PANEL_ADOPTION_PROOF_CHANGED");
        if (!matchesContacts(profile, await confirmedPanelContacts(db, userId)))
          throw new AppError(409, "PANEL_CONTACT_CONFLICT");
      }
      // Payment allocation takes the same unique subscription key and row lock.
      const subscription = await createSubscription(db, userId);
      const binding = await db.panelBinding.findUnique({ where: { subscriptionId: subscription.id } });
      if (subscription.legacyUnverified || binding?.remoteUserId != null || binding?.createDispatched ||
          (binding && (binding.origin !== panel.origin || binding.panelInstance !== panel.instance))) {
        throw new AppError(409, "PANEL_ADOPTION_LOCAL_RIGHTS");
      }
      if (await db.fulfillmentLease.findFirst({ where: { userId, jobId: { not: null }, expiresAt: { gt: at } } })) {
        throw new AppError(409, "PANEL_ADOPTION_REVISION_BUSY");
      }
      const tail = await periodTail(db, subscription.id);
      const resolving = subscription.revision !== 0;
      if (legacy) {
        if (resolving || binding || tail.serial || subscription.adminDeviceLimit !== null || subscription.adminDeviceLimitInherited || subscription.adoptedProfile || subscription.adoptedSquads.length ||
            await db.serviceHold.findFirst({ where: { subscriptionId: subscription.id, releasedAt: null } }))
          throw new AppError(409, "PANEL_ADOPTION_LOCAL_RIGHTS");
      } else if (resolving) {
        const periods = await db.periodGrant.findMany({ where: { subscriptionId: subscription.id, endAt: { gt: at } },
          include: { adjustment: true }, orderBy: { startAt: "asc" } });
        const future = periods.filter(row => periodEnd(row) > at && periodEnd(row) > row.startAt);
        const paidEndsAt = future.filter(row => row.orderId !== null).reduce<Date | null>((end, row) =>
          !end || periodEnd(row) > end ? periodEnd(row) : end, null);
        const localEnd = tail.endAt && tail.endAt > at ? tail.endAt : null;
        const resultEnd = new Date(Math.max(+profile.expiresAt, +(localEnd ?? 0)));
        const held = !!await db.serviceHold.findFirst({ where: { subscriptionId: subscription.id, releasedAt: null }, select: { id: true } });
        let coverage = at;
        const continuous = future.every(period => {
          if (period.startAt > coverage) return false;
          coverage = periodEnd(period);
          return true;
        });
        const resolvable = !held && (!binding?.blockedReason || binding.blockedReason === "PANEL_IDENTITY_CONFLICT") && continuous &&
          (!localEnd || +coverage === +localEnd) &&
          (!subscription.adminDeviceLimitInherited || profile.deviceLimit === null) &&
          (subscription.adminDeviceLimit === null || subscription.adminDeviceLimit === profile.deviceLimit) &&
          future.every(period => period.deviceLimit === profile.deviceLimit || profile.deviceLimit === 0 ||
            (profile.deviceLimit !== null && period.deviceLimit !== null && period.deviceLimit > 0 && period.deviceLimit <= profile.deviceLimit)) &&
          (profile.expiresAt >= resultEnd || !!panel.accessWrites);
        const approval = createHash("sha256").update(JSON.stringify([finding.id, subscription.revision, profile.id,
          profile.username, profile.marker, profile.expiresAt, profile.deviceLimit, [...profile.squads].sort(),
          localEnd, paidEndsAt, resultEnd, resolvable])).digest("hex");
        if (!resolvable || finding.adoptionApproval !== approval) {
          await db.panelInventoryFinding.update({ where: { id }, data: {
            adoptionState: "REVIEW", adoptionLeaseId: null, adoptionLeaseUntil: null, adoptionApproval: null,
            adoptionCode: resolvable ? "PANEL_ADOPTION_CONFIRM_REQUIRED" : "PANEL_ADOPTION_LOCAL_RIGHTS",
            adoptionPreview: { approval, resolvable, panelExpiresAt: profile.expiresAt.toISOString(),
              localEndAt: localEnd?.toISOString() ?? null, paidEndsAt: paidEndsAt?.toISOString() ?? null,
              resultEndsAt: resultEnd.toISOString(), deviceLimit: profile.deviceLimit },
          } });
          return;
        }
      }
      const policySnapshot = { adoptedProfile: true, adoptedDeviceLimit: profile.deviceLimit, adoptedSquads: profile.squads };
      await db.subscription.update({ where: { id: subscription.id }, data: policySnapshot });
      Object.assign(subscription, policySnapshot);
      const baseline = await projectAssignment(db, subscription, at, "PANEL_ADOPTION_BASELINE", true);
      const identity = { username: profile.username, marker: legacy
        ? legacyMarker(userId, panel.instance, panel.origin, profile.id, profile.username, profile.createdAt!, profile.telegramId ?? contacts.email!)
        : profile.marker!, remoteUserId: BigInt(profile.id),
        confirmedRevision: baseline.revision, confirmedAt: at, blockedReason: null };
      if (legacy) {
        await db.panelBinding.create({ data: { subscriptionId: subscription.id, panelInstance: panel.instance,
          origin: panel.origin, ...identity, legacyCreatedAt: profile.createdAt! } });
      } else await db.panelBinding.upsert({ where: { subscriptionId: subscription.id },
        create: { subscriptionId: subscription.id, panelInstance: panel.instance, origin: panel.origin, ...identity },
        update: identity });
      const observation = await db.panelObservation.create({ data: {
        assignmentId: baseline.id, panelInstance: panel.instance, revision: baseline.revision, remoteUserId: BigInt(profile.id),
        status: profile.status, expiresAt: profile.expiresAt, deviceLimit: profile.deviceLimit, squads: profile.squads,
        owner: leaseId, generation: 1n, comparison: "PANEL_PROFILE_ADOPTED", observedAt: now,
      } });
      const startAt = new Date(Math.max(+at, +(tail.endAt ?? at)));
      const period = profile.expiresAt > startAt ? await db.periodGrant.create({ data: {
        subscriptionId: subscription.id, serial: tail.serial + 1, startAt, endAt: profile.expiresAt, createdAt: at,
        deviceLimit: profile.deviceLimit, calendarVersion: 1, panelObservationId: observation.id,
      } }) : null;
      await projectAssignment(db, { ...subscription, revision: baseline.revision }, at,
        resolving ? "PANEL_PROFILE_RESOLVED" : "PANEL_PROFILE_ADOPTED", true);
      await db.panelInventoryFinding.update({ where: { id },
        data: { adoptionState: "ADOPTED", adoptionLeaseId: null, adoptionLeaseUntil: null, adoptionCode: "PANEL_PROFILE_ADOPTED" } });
      await auditDecision(db, subscription.id, "subscription.panel_profile_adopted", { findingId: id, periodId: period?.id ?? null,
        ...(consent && { actor: automatic ? "SYSTEM" : "STAFF", policyCommandId: consent.commandId, policyVersion: consent.version }),
        ...(policy && { actor: "SYSTEM", policyCommandId: policy.commandId, policyVersion: policy.version }) }, adoptionActorId);
      if (legacy) {
        // Command Protocol and this transaction hold the same staff advisory lock through commit.
        const end = await dbNow(db);
        if (!period || end >= leaseUntil || end >= profile.expiresAt ||
            !(visible ? await admissionPolicy(db, panel, finding, end) : await currentLegacyPolicy(db, panel, finding, end))) throw new AppError(409, "PANEL_CANDIDATE_STALE");
      }
    });
  } catch (error) {
    if (error instanceof RevisionReview) return review(error.message);
    if (error instanceof AppError) return review(error.code);
    if (isUniqueViolation(error)) return review("PANEL_IDENTITY_CONFLICT");
    throw error;
  }
  return 1;
}

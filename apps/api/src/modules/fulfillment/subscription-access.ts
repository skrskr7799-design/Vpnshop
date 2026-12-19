import { bindingIdentityMatches, legacyOwnerMatches } from "./legacy-binding";
import { periodEnd } from "../subscriptions/store";
import { createHash } from "node:crypto";
import type { PanelBinding, Prisma } from "@prisma/client";
import { AppError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { dbNow } from "../commerce/offers";
import { coversProfile, type AssignmentPanel } from "../remnawave/remnawave.assignment";
import { absoluteProfile } from "./revision.processor";
import { driftIntervalMs } from "./revision.queue";

import { subscriptionLinkAllowed } from "./subscription-link-policy";

export const activePanelAccess = ["QUEUED", "DISPATCHED", "REVIEW"] as const;

export function bindingFingerprint(binding: PanelBinding) {
  return createHash("sha256").update(JSON.stringify([binding.panelInstance, binding.origin, binding.username,
    binding.marker, binding.remoteUserId?.toString(), ...(binding.legacyCreatedAt ? ["legacy", binding.legacyCreatedAt] : [])])).digest("hex");
}

export function deviceSelector(binding: PanelBinding, device: { hwid?: string; createdAt: Date }) {
  if (!device.hwid) return undefined;
  return createHash("sha256").update(JSON.stringify([binding.marker, device.hwid, device.createdAt.toISOString()])).digest("hex");
}

export async function readAccessTarget(db: Prisma.TransactionClient, userId: string, panel: AssignmentPanel, forLink: boolean) {
  if (forLink && !await subscriptionLinkAllowed(db, userId)) throw new AppError(403, "SUBSCRIPTION_LINK_DISABLED");
  const now = await dbNow(db);
  const subscription = await db.subscription.findUnique({ where: { userId }, include: {
    panelBinding: true, holds: { where: { releasedAt: null }, select: { id: true }, take: 1 },
  } });
  if (!subscription) throw new AppError(409, "ACCESS_NOT_READY");
  if (subscription.legacyUnverified || subscription.holds.length || subscription.panelBinding?.blockedReason) {
    throw new AppError(409, "ACCESS_HELD");
  }
  const desired = await db.desiredAssignment.findUnique({
    where: { subscriptionId_revision: { subscriptionId: subscription.id, revision: subscription.revision } },
    include: { job: true, grant: { include: { adjustment: true } } },
  });
  if (desired && (!desired.enabled || !desired.expiresAt || desired.expiresAt <= now ||
      !desired.grant || desired.grant.startAt > now ||
      periodEnd(desired.grant) <= now)) {
    throw new AppError(409, "ACCESS_EXPIRED");
  }
  const binding = subscription.panelBinding;
  if (!desired || !binding || !binding.remoteUserId || binding.panelInstance !== panel.instance ||
      binding.origin !== panel.origin || binding.confirmedRevision !== desired.revision ||
      desired.job?.status !== "CONFIRMED" || !binding.confirmedAt ||
      now.getTime() - binding.confirmedAt.getTime() > 2 * (panel.syncIntervalMs ?? driftIntervalMs)) {
    throw new AppError(409, "ACCESS_NOT_READY");
  }
  if (binding.legacyCreatedAt && !await legacyOwnerMatches(db, userId, binding)) throw new AppError(409, "ACCESS_NOT_READY");
  return { desired, binding, adopted: subscription.adoptedProfile };
}

function accessTarget(userId: string, panel: AssignmentPanel, forLink = true) {
  return prisma.$transaction(async db => {
    let confirmedRotations = 0;
    if (forLink) {
      const rotations = { userId, kind: "ROTATE" as const };
      if (await db.panelAccessAction.findFirst({
        where: { ...rotations, status: { in: [...activePanelAccess] } }, select: { id: true },
      })) throw new AppError(409, "PANEL_ROTATION_PENDING");
      confirmedRotations = await db.panelAccessAction.count({ where: { ...rotations, status: "CONFIRMED" } });
    }
    return { ...await readAccessTarget(db, userId, panel, forLink), confirmedRotations };
  }, { isolationLevel: "RepeatableRead" });
}

export async function subscriptionLink(userId: string, panel?: AssignmentPanel) {
  if (!panel) throw new AppError(503, "PANEL_UNAVAILABLE");
  const before = await accessTarget(userId, panel);
  const result = await panel.getSubscriptionLink(Number(before.binding.remoteUserId)).catch(() => {
    throw new AppError(503, "PANEL_UNAVAILABLE");
  });
  const after = await accessTarget(userId, panel);
  if (!result || before.desired.id !== after.desired.id || before.confirmedRotations !== after.confirmedRotations || !await bindingIdentityMatches(prisma, userId, panel, after.binding, result.user) ||
      result.user.status !== "ACTIVE" || !coversProfile(result.user, absoluteProfile(after.desired, after.adopted ? result.user.squads : undefined))) {
    throw new AppError(409, "ACCESS_NOT_READY");
  }
  return { subscriptionUrl: result.url };
}

export async function subscriptionDevices(userId: string, panel?: AssignmentPanel) {
  if (!panel?.getUserDevices) throw new AppError(503, "DEVICES_UNAVAILABLE");
  const before = await accessTarget(userId, panel, false);
  const id = Number(before.binding.remoteUserId);
  const remote = await panel.readBack(id).catch(() => { throw new AppError(503, "DEVICES_UNAVAILABLE"); });
  if (!remote || !await bindingIdentityMatches(prisma, userId, panel, before.binding, remote) || remote.status !== "ACTIVE" ||
      !coversProfile(remote, absoluteProfile(before.desired, before.adopted ? remote.squads : undefined))) throw new AppError(409, "ACCESS_NOT_READY");
  const result = await panel.getUserDevices(id).catch(() => { throw new AppError(503, "DEVICES_UNAVAILABLE"); });
  const after = await accessTarget(userId, panel, false);
  if (before.desired.id !== after.desired.id || !await bindingIdentityMatches(prisma, userId, panel, after.binding, remote)) {
    throw new AppError(409, "ACCESS_NOT_READY");
  }
  return {
    total: result.total, limit: remote.deviceLimit,
    items: result.devices.slice(0, 100).map(device => ({
      selector: panel.accessWrites ? deviceSelector(after.binding, device) : undefined,
      platform: device.platform?.slice(0, 80) ?? null, model: device.deviceModel?.slice(0, 120) ?? null,
      registeredAt: device.createdAt.toISOString(), updatedAt: device.updatedAt.toISOString(),
    })),
  };
}

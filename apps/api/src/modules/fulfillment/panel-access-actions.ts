import { bindingIdentityMatches } from "./legacy-binding";
import { wakeWorker } from "../../lib/wake";
import { createHash, randomBytes } from "node:crypto";
import type { PanelAccessAction, PanelAccessStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { AppError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { requirePurchaseAdmission } from "../commerce/purchase-admission";
import { dbNow } from "../commerce/offers";
import type { AssignmentPanel } from "../remnawave/remnawave.assignment";
import { coversProfile } from "../remnawave/remnawave.assignment";
import { lockSubscription } from "../subscriptions/store";
import { absoluteProfile } from "./revision.processor";
import { activePanelAccess, bindingFingerprint, deviceSelector, readAccessTarget } from "./subscription-access";
import { subscriptionLinkAllowed } from "./subscription-link-policy";

const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const rotationLimit = 2;
const active = [...activePanelAccess];

export const panelAccessInput = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("ROTATE") }),
  z.strictObject({ kind: z.literal("UNLINK_ONE"), selector: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.strictObject({ kind: z.literal("UNLINK_ALL") }),
]);
const actionSelect = { id: true, kind: true, status: true, createdAt: true, updatedAt: true } as const;

export async function panelAccessStatus(db: Prisma.TransactionClient, userId: string, panel?: AssignmentPanel) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { panelRotationUses: true, updatedAt: true } });
  if (!user) throw new AppError(404, "NOT_FOUND");
  const [actions, linkAllowed] = await Promise.all([
    db.panelAccessAction.findMany({ where: { userId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 10,
      select: actionSelect }),
    subscriptionLinkAllowed(db, userId),
  ]);
  return { enabled: !!panel?.accessWrites, linkAllowed, remaining: rotationLimit - user.panelRotationUses,
    version: user.updatedAt.toISOString(), actions };
}

// Callers hold the identity row lock through authentication and commit.
export async function enqueuePanelAccess(db: Prisma.TransactionClient, userId: string, key: string,
  input: z.infer<typeof panelAccessInput>, customerRequested: boolean, panel?: AssignmentPanel) {
  if (!panel?.accessWrites) throw new AppError(503, "PANEL_ACCESS_WRITES_DISABLED");
  const requestKey = digest(JSON.stringify([customerRequested, key]));
  const selector = "selector" in input ? input.selector : null;
  const previous = await db.panelAccessAction.findUnique({ where: { userId_requestKey: { userId, requestKey } } });
  if (previous) {
    if (previous.kind !== input.kind || previous.selector !== selector) throw new AppError(409, "IDEMPOTENCY_CONFLICT");
    const { id, kind, status, createdAt, updatedAt } = previous;
    return { id, kind, status, createdAt, updatedAt };
  }
  if (customerRequested) await requirePurchaseAdmission(db);
  if (await db.panelAccessAction.findFirst({ where: { userId, status: { in: active } }, select: { id: true } })) {
    throw new AppError(409, "PANEL_ACCESS_PENDING");
  }
  const useBudget = customerRequested && input.kind === "ROTATE";
  const target = await readAccessTarget(db, userId, panel, useBudget);
  if (useBudget) {
    const debit = await db.user.updateMany({ where: { id: userId, panelRotationUses: { lt: rotationLimit } },
      data: { panelRotationUses: { increment: 1 } } });
    if (!debit.count) throw new AppError(409, "PANEL_ROTATION_LIMIT");
  }
  const action = await db.panelAccessAction.create({ data: {
    userId, requestKey, selector, kind: input.kind, customerRequested, subscriptionId: target.binding.subscriptionId,
    revision: target.desired.revision, targetHash: bindingFingerprint(target.binding),
  }, select: actionSelect });
  await wakeWorker(db);
  return action;
}

export async function recheckPanelAccess(db: Prisma.TransactionClient, userId: string, id: string, now: Date) {
  const changed = await db.panelAccessAction.updateMany({ where: { userId, id, status: "REVIEW" },
    data: { status: "DISPATCHED", checkAt: now } });
  if (!changed.count) throw new AppError(409, "PANEL_ACCESS_NOT_IN_REVIEW");
  await wakeWorker(db);
}

// A committed claim permits exactly one dispatch attempt. A restarted process can only inspect it.
export async function processPanelAccess(panel: AssignmentPanel): Promise<number> {
  const writes = panel.accessWrites;
  if (!writes || !panel.getUserDevices) return 0;
  const now = await dbNow(prisma);
  const action = await prisma.panelAccessAction.findFirst({
    where: { status: { in: ["QUEUED", "DISPATCHED"] }, checkAt: { lte: now } },
    orderBy: [{ checkAt: "asc" }, { id: "asc" }],
  });
  if (!action) return 0;
  const replacement = action.status === "QUEUED" && action.kind === "ROTATE" ? randomBytes(24).toString("base64url") : undefined;
  const writeWindow = 4 * panel.timeoutMs + 5_000;
  const checkAt = new Date(+now + writeWindow);
  const claim = await prisma.panelAccessAction.updateMany({ where: { id: action.id, status: action.status, checkAt: action.checkAt },
    data: { status: "DISPATCHED", checkAt, ...(replacement && { replacementHash: digest(replacement) }) } });
  if (!claim.count) return 0;

  async function finish(status: PanelAccessStatus, nextCheck = checkAt) {
    await prisma.panelAccessAction.updateMany({ where: { id: action!.id, status: "DISPATCHED", checkAt },
      data: { status, checkAt: nextCheck } });
  }

  if (action.status === "DISPATCHED") {
    let verified = false;
    try {
      verified = await verifyPanelAccess(panel, action);
    } catch {
      // Failure to read is unknown, never authorization to repeat a mutation.
    }
    await finish(verified ? "CONFIRMED" : "REVIEW");
    return 1;
  }

  try {
    const dispatched = await prisma.$transaction(async db => {
      const binding = await db.panelBinding.findUnique({ where: { subscriptionId: action.subscriptionId },
        select: { legacyCreatedAt: true } });
      if (binding?.legacyCreatedAt) {
        const [owner] = await db.$queryRaw<{ eligible: boolean }[]>`SELECT mzt_lock_panel_profile_owner(${action.userId}) AS eligible`;
        if (!owner?.eligible) return false;
      }
      const subscription = await lockSubscription(db, action.userId);
      if (!subscription || subscription.id !== action.subscriptionId || subscription.revision !== action.revision) return false;
      const lease = await db.fulfillmentLease.findUnique({ where: { userId: action.userId } });
      if (lease?.jobId && lease.expiresAt && lease.expiresAt > await dbNow(db)) {
        // This worker has not issued the request. Drop its reservation and allow a fresh claim.
        const deferred = await db.panelAccessAction.updateMany({ where: { id: action.id, status: "DISPATCHED", checkAt },
          data: { status: "QUEUED", replacementHash: null, checkAt: new Date(+now + 5_000) } });
        return deferred.count > 0;
      }
      const target = await readAccessTarget(db, action.userId, panel, action.customerRequested && action.kind === "ROTATE")
        .catch(error => { if (error instanceof AppError) return null; throw error; });
      const user = await db.user.findUnique({ where: { id: action.userId }, select: { role: true, status: true } });
      if (!target || user?.role !== "USER" || user.status !== "ACTIVE" || bindingFingerprint(target.binding) !== action.targetHash) {
        return false;
      }
      await writes.assertSupported();
      const id = Number(target.binding.remoteUserId);
      const remote = await panel.readBack(id);
      if (!remote || !await bindingIdentityMatches(db, action.userId, panel, target.binding, remote) || remote.status !== "ACTIVE" ||
          !coversProfile(remote, absoluteProfile(target.desired, target.adopted ? remote.squads : undefined))) return false;
      let hwid: string | undefined;
      if (action.kind === "UNLINK_ONE") {
        const list = await panel.getUserDevices!(id);
        if (list.total !== list.devices.length || list.devices.some(device => !device.hwid)) return false;
        hwid = list.devices.find(device => deviceSelector(target.binding, device) === action.selector)?.hwid;
        if (!hwid) return true; // The registration is already absent.
      }
      if (+(await dbNow(db)) + panel.timeoutMs + 1_000 >= +checkAt) return false;
      if (replacement) await writes.rotate(id, replacement);
      else await writes.unlink(id, hwid);
      return true;
    }, { timeout: writeWindow });
    await finish(dispatched ? "DISPATCHED" : "CANCELED");
  } catch {
    // The panel may have received the write, including when our transaction or process stopped.
    // Reconcile exclusively by observing the target recorded before dispatch.
  }
  return 1;
}

async function verifyPanelAccess(panel: AssignmentPanel, action: PanelAccessAction) {
  const binding = await prisma.panelBinding.findUnique({ where: { subscriptionId: action.subscriptionId } });
  if (!binding?.remoteUserId || binding.panelInstance !== panel.instance || binding.origin !== panel.origin ||
      bindingFingerprint(binding) !== action.targetHash) return false;
  await panel.accessWrites!.assertSupported();
  const id = Number(binding.remoteUserId);
  if (action.kind === "ROTATE") {
    const result = await panel.accessWrites!.readRotation(id);
    return !!result && await bindingIdentityMatches(prisma, action.userId, panel, binding, result.user) && digest(result.shortUuid) === action.replacementHash;
  }
  const remote = await panel.readBack(id);
  if (!remote || !await bindingIdentityMatches(prisma, action.userId, panel, binding, remote)) return false;
  const result = await panel.getUserDevices!(id);
  return action.kind === "UNLINK_ALL" ? result.total === 0 : result.total === result.devices.length &&
    result.devices.every(device => device.hwid && deviceSelector(binding, device) !== action.selector);
}

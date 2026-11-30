import { randomUUID } from "node:crypto";
import type { PanelInventory } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { dbNow } from "../commerce/offers";
import { coversProfile, type AssignmentPanel, type PanelUser } from "../remnawave/remnawave.assignment";
import { absoluteProfile } from "./revision.processor";
import { bindingIdentityMatches } from "./revision.queue";

export const inventoryPageSize = 50;
const defaultIntervalMs = 10_000;
const active = ["QUEUED", "RUNNING"] as const;

export async function advancePanelInventory(panel: AssignmentPanel): Promise<number> {
  if (!panel.readUsersPage) return 0;
  const now = await dbNow(prisma);
  const inventory = await prisma.panelInventory.findFirst({ where: {
    panelInstance: panel.instance, panelOrigin: panel.origin, status: { in: [...active] }, dueAt: { lte: now },
    OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }],
  } });
  if (!inventory) return 0;
  const leaseId = randomUUID();
  const claim = await prisma.panelInventory.updateMany({ where: {
    id: inventory.id, status: inventory.status, leaseId: inventory.leaseId, offset: inventory.offset,
  }, data: { status: "RUNNING", leaseId, leaseUntil: new Date(+now + panel.timeoutMs + 30_000) } });
  if (!claim.count) return 0;
  const pace = panel.inventoryIntervalMs ?? defaultIntervalMs;
  let page;
  try {
    page = await panel.readUsersPage(inventory.offset, inventoryPageSize);
  } catch {
    const failed = inventory.failures + 1 >= 5;
    await prisma.panelInventory.updateMany({ where: { id: inventory.id, status: "RUNNING", leaseId }, data: {
      ...(failed && { status: "FAILED", finishedAt: await dbNow(prisma) }),
      errorCode: "PANEL_READ_FAILED", failures: { increment: 1 }, leaseId: null, leaseUntil: null,
      dueAt: new Date(+(await dbNow(prisma)) + Math.max(pace, 60_000)),
    } });
    return 1;
  }
  await prisma.$transaction(async db => {
    const finished = await dbNow(db);
    const valid = stablePage(inventory, page);
    if (!valid) {
      await db.panelInventory.updateMany({ where: { id: inventory.id, status: "RUNNING", leaseId }, data: {
        status: "FAILED", errorCode: "PANEL_INVENTORY_CHANGED", finishedAt: finished, leaseId: null, leaseUntil: null,
      } });
      return;
    }
    const bindings = await db.panelBinding.findMany({ where: { panelInstance: panel.instance, origin: panel.origin,
      remoteUserId: { in: page.users.map(item => BigInt(item.id)) } }, include: { subscription: { select: { userId: true, revision: true } } } });
    const revisions = bindings.length ? await db.desiredAssignment.findMany({ where: {
      OR: bindings.map(b => ({ subscriptionId: b.subscriptionId, revision: b.subscription.revision })),
    } }) : [];
    const byRemote = new Map(bindings.map(b => [b.remoteUserId, b]));
    const bySubscription = new Map(revisions.map(revision => [revision.subscriptionId, revision]));
    const findings = page.users.flatMap(remote => {
      const binding = byRemote.get(BigInt(remote.id));
      const desired = binding && bySubscription.get(binding.subscriptionId);
      const code = !binding ? "UNBOUND_PANEL_USER" : !bindingIdentityMatches(binding, remote) ? "PANEL_IDENTITY_CONFLICT" :
        !desired ? "LOCAL_ASSIGNMENT_MISSING" : desired.enabled
          ? remote.status !== "ACTIVE" || !coversProfile(remote, absoluteProfile(desired)) ? "PANEL_PROFILE_DRIFT" :
            desired.expiresAt && remote.expiresAt > desired.expiresAt ? "PANEL_EXTENSION_OBSERVED" : null
          : remote.status === "DISABLED" ? null : "PANEL_STATUS_DRIFT";
      return code ? [{ inventoryId: inventory.id, remoteUserId: BigInt(remote.id), code,
        userId: binding?.subscription.userId ?? null }] : [];
    });
    const unbound = findings.filter(row => row.code === "UNBOUND_PANEL_USER").length;
    const offset = inventory.offset + page.users.length;
    const completed = offset === page.total;
    const advanced = await db.panelInventory.updateMany({ where: { id: inventory.id, status: "RUNNING", leaseId }, data: {
      status: completed ? "COMPLETED" : "RUNNING", finishedAt: completed ? finished : null,
      expectedTotal: page.total, offset, lastRemoteId: page.users.length ? BigInt(page.users.at(-1)!.id) : inventory.lastRemoteId,
      matched: { increment: page.users.length - findings.length }, unbound: { increment: unbound },
      conflicts: { increment: findings.length - unbound }, leaseId: null, leaseUntil: null,
      dueAt: new Date(+finished + pace), errorCode: null, failures: 0,
    } });
    if (advanced.count && findings.length) await db.panelInventoryFinding.createMany({ data: findings });
  });
  return 1;
}

function stablePage(inventory: PanelInventory, page: { users: PanelUser[]; total: number }) {
  let lastId = Number(inventory.lastRemoteId ?? Number.POSITIVE_INFINITY);
  if ((inventory.expectedTotal !== null && page.total !== inventory.expectedTotal) ||
      page.total - inventory.offset < 0 || page.users.length !== Math.min(inventoryPageSize, page.total - inventory.offset)) return false;
  return page.users.every(user => {
    if (!Number.isSafeInteger(user.id) || user.id <= 0 || user.id >= lastId) return false;
    lastId = user.id;
    return true;
  });
}

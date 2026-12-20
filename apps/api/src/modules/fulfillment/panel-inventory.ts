import { inventoryContacts } from "./panel-contacts";
import { discover, searchBudget } from "./contact-discovery";
import { adoptionPolicy, contactPolicy, enabledFor } from "./adoption-policy";
import { legacySnapshot } from "./legacy-adoption";
import { bindingIdentityMatches } from "./legacy-binding";
import { randomUUID } from "node:crypto";
import type { PanelInventory } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { lockStaffWrites } from "../admin/auth/write-lock";
import { dbNow } from "../commerce/offers";
import { coversProfile, type AssignmentPanel, type PanelUser } from "../remnawave/remnawave.assignment";
import { identifyPanelCandidates } from "./panel-discovery";
import { absoluteProfile } from "./revision.processor";

export const inventoryPageSize = 50;
const defaultIntervalMs = 10_000;
const active = ["QUEUED", "RUNNING"] as const;

export async function advancePanelInventory(panel: AssignmentPanel): Promise<number> {
  if (!panel.readUsersPage) return 0;
  const now = await dbNow(prisma);
  const inventory = await prisma.panelInventory.findFirst({ where: {
    panelInstance: panel.instance, panelOrigin: panel.origin, status: { in: [...active] }, dueAt: { lte: now },
    OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }],
  }, orderBy: [{ dueAt: "asc" }, { id: "asc" }] });
  if (!inventory) return 0;
  const leaseId = randomUUID();
  const claim = await prisma.panelInventory.updateMany({ where: {
    id: inventory.id, status: inventory.status, leaseId: inventory.leaseId, offset: inventory.offset, dueAt: inventory.dueAt,
  }, data: { status: "RUNNING", leaseId, leaseUntil: new Date(+now + (inventory.discoveryUserId ? searchBudget(panel) : panel.timeoutMs + 30_000)) } });
  if (!claim.count) return 0;
  if (inventory.discoveryUserId) return discover(panel, inventory, leaseId);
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
    const policy = panel.openIdentitySearch && await adoptionPolicy(db, panel);
    const automatic = policy && inventory.createdAt >= new Date(policy.since) ? policy : null;
    const manual = inventory.discoveryTag && inventory.discoveryTag === panel.discoveryTag;
    const adaptive = inventory.discoveryPolicyId ? await contactPolicy(db) : null;
    const targeted = adaptive && enabledFor(adaptive, panel) && adaptive.commandId === inventory.discoveryPolicyId;
    const candidates = manual || automatic || targeted
      ? await identifyPanelCandidates(db, page.users.filter(row => !byRemote.has(BigInt(row.id))), manual ? inventory.discoveryTag : null, finished)
      : new Map<number, { userId: string | null; code: string }>();
    const possibleIds = [...new Set([...candidates.values()].flatMap(item => item.userId ? [item.userId] : []))];
    const localSubscriptions = possibleIds.length ? await db.subscription.findMany({
      where: { userId: { in: possibleIds } }, select: { userId: true },
    }) : [];
    const alreadySubscribed = new Set(localSubscriptions.map(row => row.userId));
    const earlier = possibleIds.length ? await db.panelInventoryFinding.findMany({
      where: { inventoryId: inventory.id, userId: { in: possibleIds } }, select: { id: true, userId: true },
    }) : [];
    const multiplicity = new Map<string, number>();
    for (const item of [...candidates.values(), ...earlier]) {
      if (item.userId) multiplicity.set(item.userId, (multiplicity.get(item.userId) ?? 0) + 1);
    }
    const owners = await inventoryContacts(db, bindings.filter(b => b.legacyCreatedAt).map(b => b.subscription.userId));
    const findings = (await Promise.all(page.users.map(async remote => {
      const binding = byRemote.get(BigInt(remote.id));
      const desired = binding && bySubscription.get(binding.subscriptionId);
      const candidate = candidates.get(remote.id);
      const unboundCode = candidate?.userId && (multiplicity.get(candidate.userId) ?? 0) > 1 ? "PANEL_CONTACT_AMBIGUOUS" :
        candidate?.userId && alreadySubscribed.has(candidate.userId) ? "PANEL_CONTACT_LOCAL_SUBSCRIPTION" : candidate?.code;
      const code = !binding ? unboundCode ?? "UNBOUND_PANEL_USER" : !await bindingIdentityMatches(db, binding.subscription.userId, panel, binding, remote, owners) ? "PANEL_IDENTITY_CONFLICT" :
        !desired ? "LOCAL_ASSIGNMENT_MISSING" : desired.enabled
          ? remote.status !== "ACTIVE" || !coversProfile(remote, absoluteProfile(desired, binding.confirmedRevision !== null ? remote.squads : undefined)) ? "PANEL_PROFILE_DRIFT" :
            desired.expiresAt && remote.expiresAt > desired.expiresAt ? "PANEL_EXTENSION_OBSERVED" : null
          : remote.status === "DISABLED" ? null : "PANEL_STATUS_DRIFT";
      const approval = automatic && candidate?.userId && remote.telegramId && !binding &&
        (code === "PANEL_CONTACT_UNTRUSTED" || code === "PANEL_CONTACT_CANDIDATE")
        ? legacySnapshot(automatic, candidate.userId, remote) : null;
      return code ? [{ adoptionApproval: approval, inventoryId: inventory.id, remoteUserId: BigInt(remote.id), code,
        userId: binding?.subscription.userId ?? candidate?.userId ?? null }] : [];
    }))).flat();
    const unbound = page.users.length - bindings.length;
    const offset = inventory.offset + page.users.length;
    const completed = offset === page.total;
    // Serialize publication with adoption's last freshness check. Match Command Protocol
    // lock order (staff before inventory row) so cancellation cannot invert the locks.
    if (completed && (automatic || targeted)) await lockStaffWrites(db);
    const advanced = await db.panelInventory.updateMany({ where: { id: inventory.id, status: "RUNNING", leaseId }, data: {
      status: completed ? "COMPLETED" : "RUNNING", finishedAt: completed ? finished : null,
      expectedTotal: page.total, offset, lastRemoteId: page.users.length ? BigInt(page.users.at(-1)!.id) : inventory.lastRemoteId,
      matched: { increment: page.users.length - findings.length }, unbound: { increment: unbound },
      conflicts: { increment: findings.length - unbound }, leaseId: null, leaseUntil: null,
      dueAt: new Date(+finished + pace), errorCode: null, failures: 0,
    } });
    if (advanced.count && findings.length) {
      await db.panelInventoryFinding.createMany({ data: findings });
      const ambiguous = earlier.filter(item => item.userId && (multiplicity.get(item.userId) ?? 0) > 1).map(row => row.id);
      if (ambiguous.length) await db.panelInventoryFinding.updateMany({ where: { id: { in: ambiguous } },
        data: { code: "PANEL_CONTACT_AMBIGUOUS" } });
    }
    if (advanced.count && completed && targeted && (await contactPolicy(db))?.commandId === adaptive.commandId) {
      // The scan can request a fresh lookup, never authorize a binding by itself.
      await db.$executeRaw`
        INSERT INTO "PanelInventory" (id,"panelInstance","panelOrigin","discoveryPolicyId","discoveryUserId")
        SELECT gen_random_uuid()::text, ${panel.instance}, ${panel.origin}, ${adaptive.commandId}, f."userId"
        FROM "PanelInventoryFinding" f WHERE f."inventoryId"=${inventory.id} AND f."userId" IS NOT NULL
          AND f.code IN ('PANEL_CONTACT_CANDIDATE','PANEL_CONTACT_UNTRUSTED','PANEL_CONTACT_LOCAL_SUBSCRIPTION')
          AND NOT EXISTS (SELECT FROM "Subscription" s JOIN "PanelBinding" b ON b."subscriptionId"=s.id
            WHERE s."userId"=f."userId" AND b."remoteUserId" IS NOT NULL)
        ON CONFLICT DO NOTHING`;
    }
    if (advanced.count && completed && automatic) {
      if ((await adoptionPolicy(db, panel))?.commandId !== automatic.commandId) return;
      // multiplicity has disqualified same-client matches across pages. A previous scan
      // may have imported a customer since their page was read. Exclude them in the same UPDATE.
      await db.$executeRaw`
        UPDATE "PanelInventoryFinding" f SET "adoptionState" = 'QUEUED'
        WHERE f."inventoryId" = ${inventory.id} AND f."userId" IS NOT NULL
          AND f."adoptionState" IS NULL AND f."adoptionActorId" IS NULL
          AND f.code IN ('PANEL_CONTACT_UNTRUSTED', 'PANEL_CONTACT_CANDIDATE')
          AND starts_with(f."adoptionApproval", ${"legacy:" + automatic.commandId + ":"})
          AND NOT EXISTS (SELECT 1 FROM "Subscription" s WHERE s."userId" = f."userId")`;
    }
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

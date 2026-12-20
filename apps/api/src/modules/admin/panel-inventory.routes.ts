import type { FastifyPluginAsync } from "fastify";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { AppError } from "../../lib/errors";
import { keysetPage, keysetQuery, keysetWhere, newestFirst } from "../../lib/keyset";
import { prisma } from "../../lib/prisma";
import { dbNow } from "../commerce/offers";
import { contactPolicy, enabledFor, supersededContact } from "../fulfillment/adoption-policy";
import { contactCandidate, rejectedContact, latestContactInventory } from "../fulfillment/contact-discovery";
import { lockPurchaseAdmission } from "../commerce/purchase-admission";
import { cancelInventoryAdoption, latestAdoptionInventory, queueInventoryAdoption, queuePanelAdoption, rejectContactCandidate, reopenContactCandidate } from "../fulfillment/panel-adoption";
import { inventoryPageSize } from "../fulfillment/panel-inventory";
import type { AssignmentPanel } from "../remnawave/remnawave.assignment";
import { requireAdmin } from "./admin.middleware";
import { command, expectVersion } from "./commands";

const empty = z.strictObject({});
const runParams = z.strictObject({ id: z.uuid() });

export function inventoryCommands(panel?: AssignmentPanel) {
  return {
    "inventory.start": command("jobs:write", z.strictObject({ userId: z.uuid().optional(), pauseNewPurchases: z.boolean().default(false) }), async (ctx, input) => {
      if (ctx.targetId !== "panel") throw new AppError(400, "INVALID_TARGET");
      expectVersion(ctx.expectedVersion, 0);
      if (!panel?.readUsersPage) throw new AppError(503, "PANEL_UNAVAILABLE");
      const policy = await contactPolicy(ctx.db);
      if (input.userId && (input.pauseNewPurchases || !enabledFor(policy, panel) ||
          !await ctx.db.user.findFirst({ where: { id: input.userId, role: "USER", status: "ACTIVE", activationRequired: false }, select: { id: true } }) ||
          await ctx.db.panelBinding.findFirst({ where: { subscription: { userId: input.userId }, remoteUserId: { not: null } } })))
        throw new AppError(409, "PANEL_CANDIDATE_STALE");
      if (input.pauseNewPurchases) await lockPurchaseAdmission(ctx.db);
      const purchasePauseUntil = input.pauseNewPurchases ? new Date(+(await dbNow(ctx.db)) + 15 * 60_000) : null;
      const run = await ctx.db.panelInventory.createMany({ data: { id: ctx.commandId, panelInstance: panel.instance,
        panelOrigin: panel.origin, discoveryTag: input.userId ? null : panel.discoveryTag, purchasePauseUntil,
        discoveryUserId: input.userId, discoveryPolicyId: enabledFor(policy, panel) ? policy.commandId : null }, skipDuplicates: true });
      if (!run.count) throw new AppError(409, "PANEL_INVENTORY_RUNNING");
      return { id: ctx.commandId, status: "QUEUED", purchasePauseUntil: purchasePauseUntil?.toISOString() ?? null };
    }),
    "inventory.adopt_candidate": command("bindings:write", z.strictObject({ approval: z.string().regex(/^[a-f0-9]{64}$/).optional() }), async (ctx, input) => {
      expectVersion(ctx.expectedVersion, 0);
      return queuePanelAdoption(ctx.db, panel, z.uuid().parse(ctx.targetId), ctx.actor.userId, input.approval);
    }),
    "inventory.reject_candidate": command("bindings:write", empty, async ctx => {
      expectVersion(ctx.expectedVersion, 0);
      return rejectContactCandidate(ctx.db, panel, z.uuid().parse(ctx.targetId), ctx.actor.userId);
    }),
    "inventory.reopen_candidate": command("bindings:write", empty, async ctx => {
      expectVersion(ctx.expectedVersion, 0);
      return reopenContactCandidate(ctx.db, panel, z.uuid().parse(ctx.targetId));
    }),
    "inventory.apply_candidates": command("bindings:write", empty, async ctx => {
      expectVersion(ctx.expectedVersion, 0);
      return queueInventoryAdoption(ctx.db, panel, z.uuid().parse(ctx.targetId), ctx.actor.userId);
    }),
    "inventory.cancel_adoption": command("bindings:write", empty, async ctx => {
      expectVersion(ctx.expectedVersion, 0);
      return cancelInventoryAdoption(ctx.db, z.uuid().parse(ctx.targetId));
    }),
    "inventory.cancel": command("jobs:write", empty, async ctx => {
      expectVersion(ctx.expectedVersion, 0);
      const result = await ctx.db.panelInventory.updateMany({
        where: { id: z.uuid().parse(ctx.targetId), status: { in: ["QUEUED", "RUNNING"] } },
        data: { status: "CANCELED", finishedAt: ctx.now, leaseId: null, leaseUntil: null },
      });
      if (!result.count) throw new AppError(409, "PANEL_INVENTORY_FINISHED");
      return { id: ctx.targetId, status: "CANCELED" };
    }),
  };
}

export const inventoryRoutes: FastifyPluginAsync<{ panel?: AssignmentPanel }> = async (app, { panel }) => {
  app.get("/operations/inventory", { preHandler: requireAdmin("jobs:write") }, async req => {
    const { cursor, limit } = keysetQuery.parse(req.query);
    const scope = "panel-inventory";
    const rows = await prisma.panelInventory.findMany({ where: keysetWhere(scope, cursor), orderBy: newestFirst, take: limit + 1,
      select: { id: true, discoveryUserId: true, status: true, offset: true, expectedTotal: true, matched: true, unbound: true, conflicts: true,
        createdAt: true, finishedAt: true, errorCode: true, failures: true, purchasePauseUntil: true },
    });
    const latest = await latestAdoptionInventory(prisma, panel);
    const discovery = !!panel && enabledFor(await contactPolicy(prisma), panel);
    const pending = await prisma.panelInventoryFinding.groupBy({
      by: ["inventoryId"], where: { inventoryId: { in: rows.map(row => row.id) }, adoptionState: "QUEUED" }, _count: true,
    });
    const queue = new Map(pending.map(row => [row.inventoryId, row._count]));
    return { ...keysetPage(scope, rows, limit, row => ({ ...row, adoptionAvailable: row.id === latest,
      adoptionQueued: queue.get(row.id) ?? 0 })), configured: !!panel?.readUsersPage, discovery,
      pageSize: inventoryPageSize, cadenceSeconds: (panel?.inventoryIntervalMs ?? 10_000) / 1000 };
  });
  app.get("/operations/adoption/:state", { preHandler: requireAdmin("jobs:write") }, async req => {
    const { state } = z.strictObject({ state: z.enum(["pending","conflicts","adopted","rejected"]) }).parse(req.params);
    const { cursor, limit } = keysetQuery.parse(req.query);
    if (!panel) return { items: [], nextCursor: null };
    const policy = await contactPolicy(prisma);
    const active = enabledFor(policy, panel);
    const scope = "panel-adoption:" + state + ":" + panel.instance + ":" + panel.origin;
    const lastFull = state === "conflicts" ? await prisma.panelInventory.findFirst({ where: {
      panelInstance: panel.instance, panelOrigin: panel.origin, discoveryUserId: null, status: "COMPLETED",
    }, orderBy: [{ finishedAt: "desc" }, { id: "desc" }], select: { id: true } }) : null;
    const current = { OR: [{ adoptionCode: null }, { adoptionCode: { not: supersededContact } }] };
    const targeted = { inventory: { discoveryUserId: { not: null } } };
    const filter: Prisma.PanelInventoryFindingWhereInput = state === "pending" ? {
      code: contactCandidate, AND: [targeted, current, { OR: [{ adoptionState: null }, { adoptionState: "QUEUED" }] }],
      inventory: { discoveryPolicyId: active ? policy.commandId : "", status: "COMPLETED" },
    } : state === "conflicts" ? { AND: [current, { OR: [
      { ...targeted, adoptionState: "REVIEW" }, ...(lastFull ? [{ inventoryId: lastFull.id, code: "PANEL_CONTACT_AMBIGUOUS" }] : []),
    ] }] } : state === "adopted" ? { adoptionState: "ADOPTED" } : {
      adoptionState: "REJECTED", adoptionCode: rejectedContact,
    };
    const rows = await prisma.panelInventoryFinding.findMany({ where: { AND: [
      { inventory: { panelInstance: panel.instance, panelOrigin: panel.origin } }, filter, keysetWhere(scope, cursor),
    ] }, orderBy: newestFirst, take: limit + 1,
      select: { id: true, inventoryId: true, userId: true, remoteUserId: true, code: true, adoptionState: true,
        adoptionCode: true, adoptionPreview: true, contactSummary: true, createdAt: true,
        inventory: { select: { discoveryPolicyId: true, discoveryUserId: true } } } });
    const ids = [...new Set(rows.flatMap(row => row.userId ? [row.userId] : []))];
    const names = ids.length ? await prisma.mztName.findMany({ where: { userId: { in: ids } },
      select: { userId: true, name: true } }) : [];
    const byUser = new Map(names.map(name => [name.userId, name.name]));
    const latest = new Map<string, string | null>();
    if (active && ids.length) {
      const runs = await prisma.$queryRaw<{ userId: string; id: string; status: string }[]>`
        SELECT DISTINCT ON ("discoveryUserId") "discoveryUserId" AS "userId",id,status
        FROM "PanelInventory" WHERE "panelInstance"=${panel.instance} AND "panelOrigin"=${panel.origin}
          AND "discoveryPolicyId"=${policy.commandId} AND "discoveryUserId"=ANY(${ids}::text[])
        ORDER BY "discoveryUserId","createdAt" DESC,id DESC`;
      for (const run of runs) latest.set(run.userId, run.status === "COMPLETED" ? run.id : null);
    }
    return keysetPage(scope, rows, limit, ({ inventory, ...row }) => {
      const available = !!active && row.userId !== null && latest.get(row.userId) === row.inventoryId &&
        inventory.discoveryPolicyId === policy.commandId && row.code === contactCandidate &&
        row.adoptionCode !== supersededContact && (row.adoptionState === null || row.adoptionState === "REVIEW");
      return { ...row, remoteUserId: row.remoteUserId.toString(), customerName: row.userId ? byUser.get(row.userId) ?? null : null,
        adoptionAvailable: available, rejectionAvailable: available, reopenAvailable: !!active && row.adoptionState === "REJECTED" };
    });
  });
  app.get("/operations/inventory/:id/findings", { preHandler: requireAdmin("jobs:write") }, async req => {
    const { id } = runParams.parse(req.params);
    const { cursor, limit } = keysetQuery.parse(req.query);
    const scope = "panel-inventory:" + id;
    const rows = await prisma.panelInventoryFinding.findMany({
      where: { inventoryId: id, ...keysetWhere(scope, cursor) }, orderBy: newestFirst, take: limit + 1,
      select: { id: true, userId: true, remoteUserId: true, code: true, adoptionState: true, adoptionCode: true, adoptionPreview: true, createdAt: true },
    });
    const latest = await latestAdoptionInventory(prisma, panel);
    const policy = await contactPolicy(prisma);
    const targetRun = panel && enabledFor(policy, panel) && await prisma.panelInventory.findFirst({ where: {
      id, discoveryPolicyId: policy.commandId, status: "COMPLETED", discoveryUserId: { not: null },
      panelInstance: panel.instance, panelOrigin: panel.origin,
    }, select: { discoveryUserId: true } });
    const targeted = panel && enabledFor(policy, panel) && targetRun && targetRun.discoveryUserId &&
      await latestContactInventory(prisma, panel, policy, targetRun.discoveryUserId) === id;
    return keysetPage(scope, rows, limit, row => ({ ...row, remoteUserId: row.remoteUserId.toString(),
      adoptionAvailable: ((!!targeted && row.code === contactCandidate && row.adoptionCode !== supersededContact) ||
        (id === latest && ["PANEL_CONTACT_CANDIDATE", "PANEL_CONTACT_LOCAL_SUBSCRIPTION"].includes(row.code))) &&
        (row.adoptionState === null || row.adoptionState === "REVIEW"),
    }));
  });
};

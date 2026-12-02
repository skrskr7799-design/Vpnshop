import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { AppError } from "../../lib/errors";
import { keysetPage, keysetQuery, keysetWhere, newestFirst } from "../../lib/keyset";
import { prisma } from "../../lib/prisma";
import { dbNow } from "../commerce/offers";
import { lockPurchaseAdmission } from "../commerce/purchase-admission";
import { cancelInventoryAdoption, latestAdoptionInventory, queueInventoryAdoption, queuePanelAdoption } from "../fulfillment/panel-adoption";
import { inventoryPageSize } from "../fulfillment/panel-inventory";
import type { AssignmentPanel } from "../remnawave/remnawave.assignment";
import { requireAdmin } from "./admin.middleware";
import { command, expectVersion } from "./commands";

const empty = z.strictObject({});
const runParams = z.strictObject({ id: z.uuid() });

export function inventoryCommands(panel?: AssignmentPanel) {
  return {
    "inventory.start": command("jobs:write", z.strictObject({ pauseNewPurchases: z.boolean().default(false) }), async (ctx, input) => {
      if (ctx.targetId !== "panel") throw new AppError(400, "INVALID_TARGET");
      expectVersion(ctx.expectedVersion, 0);
      if (!panel?.readUsersPage) throw new AppError(503, "PANEL_UNAVAILABLE");
      if (input.pauseNewPurchases) await lockPurchaseAdmission(ctx.db);
      const purchasePauseUntil = input.pauseNewPurchases ? new Date(+(await dbNow(ctx.db)) + 15 * 60_000) : null;
      const run = await ctx.db.panelInventory.createMany({ data: { id: ctx.commandId, panelInstance: panel.instance,
        panelOrigin: panel.origin, discoveryTag: panel.discoveryTag, purchasePauseUntil }, skipDuplicates: true });
      if (!run.count) throw new AppError(409, "PANEL_INVENTORY_RUNNING");
      return { id: ctx.commandId, status: "QUEUED", purchasePauseUntil: purchasePauseUntil?.toISOString() ?? null };
    }),
    "inventory.adopt_candidate": command("bindings:write", z.strictObject({ approval: z.string().regex(/^[a-f0-9]{64}$/).optional() }), async (ctx, input) => {
      expectVersion(ctx.expectedVersion, 0);
      return queuePanelAdoption(ctx.db, panel, z.uuid().parse(ctx.targetId), ctx.actor.userId, input.approval);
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
      select: { id: true, status: true, offset: true, expectedTotal: true, matched: true, unbound: true, conflicts: true,
        createdAt: true, finishedAt: true, errorCode: true, failures: true, purchasePauseUntil: true },
    });
    const latest = await latestAdoptionInventory(prisma, panel);
    const pending = await prisma.panelInventoryFinding.groupBy({
      by: ["inventoryId"], where: { inventoryId: { in: rows.map(row => row.id) }, adoptionState: "QUEUED" }, _count: true,
    });
    const queue = new Map(pending.map(row => [row.inventoryId, row._count]));
    return { ...keysetPage(scope, rows, limit, row => ({ ...row, adoptionAvailable: row.id === latest,
      adoptionQueued: queue.get(row.id) ?? 0 })), configured: !!panel?.readUsersPage,
      pageSize: inventoryPageSize, cadenceSeconds: (panel?.inventoryIntervalMs ?? 10_000) / 1000 };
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
    return keysetPage(scope, rows, limit, row => ({ ...row, remoteUserId: row.remoteUserId.toString(),
      adoptionAvailable: id === latest && ["PANEL_CONTACT_CANDIDATE", "PANEL_CONTACT_LOCAL_SUBSCRIPTION"].includes(row.code) &&
        (row.adoptionState === null || row.adoptionState === "REVIEW"),
    }));
  });
};

import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { AppError } from "../../lib/errors";
import { keysetPage, keysetQuery, keysetWhere, newestFirst } from "../../lib/keyset";
import { prisma } from "../../lib/prisma";
import { inventoryPageSize } from "../fulfillment/panel-inventory";
import type { AssignmentPanel } from "../remnawave/remnawave.assignment";
import { requireAdmin } from "./admin.middleware";
import { command, expectVersion } from "./commands";

const empty = z.strictObject({});
const runParams = z.strictObject({ id: z.uuid() });

export function inventoryCommands(panel?: AssignmentPanel) {
  return {
    "inventory.start": command("jobs:write", empty, async ctx => {
      if (ctx.targetId !== "panel") throw new AppError(400, "INVALID_TARGET");
      expectVersion(ctx.expectedVersion, 0);
      if (!panel?.readUsersPage) throw new AppError(503, "PANEL_UNAVAILABLE");
      if (await ctx.db.panelInventory.findFirst({ where: { panelInstance: panel.instance, status: { in: ["QUEUED", "RUNNING"] } } })) {
        throw new AppError(409, "PANEL_INVENTORY_RUNNING");
      }
      const run = await ctx.db.panelInventory.create({ data: { panelInstance: panel.instance, panelOrigin: panel.origin }, select: { id: true, status: true } });
      return run;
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
        createdAt: true, finishedAt: true, errorCode: true, failures: true },
    });
    return { ...keysetPage(scope, rows, limit, row => row), configured: !!panel?.readUsersPage,
      pageSize: inventoryPageSize, cadenceSeconds: (panel?.inventoryIntervalMs ?? 10_000) / 1000 };
  });
  app.get("/operations/inventory/:id/findings", { preHandler: requireAdmin("jobs:write") }, async req => {
    const { id } = runParams.parse(req.params);
    const { cursor, limit } = keysetQuery.parse(req.query);
    const scope = "panel-inventory:" + id;
    const rows = await prisma.panelInventoryFinding.findMany({
      where: { inventoryId: id, ...keysetWhere(scope, cursor) }, orderBy: newestFirst, take: limit + 1,
      select: { id: true, userId: true, remoteUserId: true, code: true, createdAt: true },
    });
    return keysetPage(scope, rows, limit, row => ({ ...row, remoteUserId: row.remoteUserId.toString() }));
  });
};

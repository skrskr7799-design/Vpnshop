import type { Prisma } from "@prisma/client";
import { z } from "zod";
import type { AssignmentPanel } from "../remnawave/remnawave.assignment";

export const adoptionScope = z.strictObject({
  instance: z.string().min(1), origin: z.url(), squads: z.array(z.uuid()).min(1),
});
const policy = adoptionScope.extend({
  commandId: z.uuid(), version: z.number().int().positive(), since: z.iso.datetime(),
});
export type AdoptionPolicy = z.infer<typeof policy>;

export async function adoptionPolicy(db: Prisma.TransactionClient, panel: AssignmentPanel) {
  const row = await db.adminOperationalSettings.findUnique({ where: { id: "default" }, select: { legacyAdoption: true } });
  const result = policy.safeParse(row?.legacyAdoption);
  if (!result.success || result.data.instance !== panel.instance || result.data.origin !== panel.origin ||
      !result.data.squads.every(id => panel.allowedSquads?.includes(id))) return null;
  return result.data;
}

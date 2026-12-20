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

export const supersededContact = "PANEL_CONTACT_SUPERSEDED";

// The owner accepts operational visibility limits for positive matches only.
// Old squad-scoped grants never parse as contact-based consent.
export const contactSettings = z.strictObject({
  mode: z.enum(["OFF", "MANUAL", "AUTO"]), interval: z.enum(["6","12","24","48","manual"]),
  instance: z.string().min(1), origin: z.url(), checked: z.boolean(),
}).refine(value => value.mode !== "AUTO" || value.checked);
const contact = contactSettings.safeExtend({
  commandId: z.uuid(), version: z.number().int().positive(), since: z.iso.datetime(),
});
export type ContactPolicy = z.infer<typeof contact>;

export async function contactPolicy(db: Prisma.TransactionClient) {
  const row = await db.adminOperationalSettings.findUnique({ where: { id: "default" }, select: { legacyAdoption: true } });
  return contact.safeParse(row?.legacyAdoption).data;
}

export function enabledFor(policy: ContactPolicy | undefined, panel: AssignmentPanel): policy is ContactPolicy {
  return !!policy && policy.mode !== "OFF" && policy.instance === panel.instance && policy.origin === panel.origin;
}

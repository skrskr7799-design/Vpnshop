import { z } from "zod";
import type { DesiredAssignment, Prisma } from "@prisma/client";
import { sha256 } from "../../lib/crypto";
import type { AssignmentPanel } from "../remnawave/remnawave.assignment";
import type { PanelContacts } from "../remnawave/remnawave.client";
import { knownPanelProfile } from "./panel-discovery";
import { RevisionReview } from "./fulfillment.queue";

const policy = z.strictObject({
  enabled: z.literal(true), accepted: z.literal(true), instance: z.string(), origin: z.url(),
  squad: z.uuid(), commandId: z.uuid(), version: z.number().int().positive(),
});

export const commercialReceipt = z.strictObject({
  assignmentId: z.string(), commandId: z.uuid(), fingerprint: z.string(),
});
export type CommercialReceipt = z.infer<typeof commercialReceipt>;

export function fingerprint(userId: string, contacts: PanelContacts) {
  return sha256(JSON.stringify([userId, contacts.email, contacts.telegramId]));
}

export async function requirePayment(db: Prisma.TransactionClient, assignmentId: string, userId: string) {
  const [row] = await db.$queryRaw<{ paid: boolean }[]>`SELECT mzt_paid_assignment(${assignmentId},${userId}) AS paid`;
  if (!row?.paid) throw new RevisionReview("COMMERCIAL_PAYMENT_REVIEW");
}

// Both the preflight and reservation use the live owner decision. Neither
// a previous negative discovery nor a historical approval can authorize a POST.
export async function commercialAuthority(db: Prisma.TransactionClient, panel: AssignmentPanel,
  userId: string, desired: DesiredAssignment, contacts: PanelContacts): Promise<CommercialReceipt> {
  const settings = await db.adminOperationalSettings.findUnique({ where: { id: "default" },
    select: { commercialCreation: true } });
  const scope = policy.safeParse(settings?.commercialCreation).data;
  if (!scope || scope.instance !== panel.instance || scope.origin !== panel.origin ||
      desired.internalSquads.length !== 1 || scope.squad !== desired.internalSquads[0] ||
      panel.allowedSquads?.length !== 1 || panel.allowedSquads[0] !== scope.squad ||
      !panel.contractCurrent?.() || (panel.searchVisibleContacts && (!panel.updateContacts || !panel.accessWrites)))
    throw new RevisionReview("COMMERCIAL_POLICY_REQUIRED");
  if (!contacts.email && !contacts.telegramId) throw new RevisionReview("PANEL_IDENTITY_UNVERIFIED");
  const grant = await db.periodGrant.findFirst({ where: { id: desired.grantId!, subscriptionId: desired.subscriptionId,
    allocationId: { not: null }, adminEndAt: null }, select: { deviceLimit: true, endAt: true } });
  if (!grant || !desired.expiresAt || +grant.endAt !== +desired.expiresAt)
    throw new RevisionReview("COMMERCIAL_PAYMENT_REVIEW");
  if (grant.deviceLimit !== desired.deviceLimit || !grant.deviceLimit) throw new RevisionReview("COMMERCIAL_DEVICE_CONFLICT");
  if (await knownPanelProfile(db, panel, userId, true)) throw new RevisionReview("PANEL_EXISTING_PROFILE_REVIEW");
  const [gate] = await db.$queryRaw<{ reason: string | null }[]>`
    SELECT mzt_creation_block(${userId},${panel.instance},${panel.origin},${scope.squad}) AS reason`;
  if (gate?.reason !== null) throw new RevisionReview("COMMERCIAL_DISCOVERY_PENDING");
  await requirePayment(db, desired.id, userId);
  return { commandId: scope.commandId, assignmentId: desired.id, fingerprint: fingerprint(userId, contacts) };
}

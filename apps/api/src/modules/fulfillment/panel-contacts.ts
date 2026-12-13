import type { Prisma } from "@prisma/client";
import { z } from "zod";
import type { PanelUser } from "../remnawave/remnawave.assignment";
import type { PanelContacts } from "../remnawave/remnawave.client";

export async function confirmedPanelContacts(db: Prisma.TransactionClient, userId: string, purpose: "sync" | "first-create" = "sync"): Promise<PanelContacts> {
  const owner = await db.user.findUnique({ where: { id: userId }, select: {
    role: true, status: true, activationRequired: true, email: true, emailVerifiedAt: true,
  } });
  if (!owner || owner.role !== "USER" || owner.status !== "ACTIVE" || owner.activationRequired) return {};
  const email = owner.emailVerifiedAt ? z.email().safeParse(owner.email) : undefined;
  // The worker can read verified provider references. Limit explicitly on a readable column.
  const telegram = await db.$queryRaw<{ providerId: string }[]>`
    SELECT "providerId" FROM "AuthIdentity" WHERE "userId" = ${userId}
      AND provider = 'TELEGRAM' AND "verifiedAt" IS NOT NULL ORDER BY "providerId" LIMIT 2`;
  const subject = telegram.length === 1 ? telegram[0]!.providerId : "";
  const telegramId = /^[1-9][0-9]{0,15}$/.test(subject) ? Number(subject) : NaN;
  // A sync may omit unusable fields. A negative identity search cannot omit a
  // verified identifier just because the panel cannot represent it safely.
  if (purpose === "first-create" && ((email && !email.success) ||
      (telegram.length > 0 && !Number.isSafeInteger(telegramId)))) return {};
  return { ...(email?.success && { email: email.data.toLowerCase() }),
    ...(Number.isSafeInteger(telegramId) && { telegramId }) };
}

export function contactChanges(user: PanelUser, contacts: PanelContacts) {
  const patch: PanelContacts = {
    ...(contacts.email && user.email === null && { email: contacts.email }),
    ...(contacts.telegramId && user.telegramId === null && { telegramId: contacts.telegramId }),
  };
  const conflict = Boolean((contacts.email && user.email != null && contacts.email !== user.email.toLowerCase()) ||
    (contacts.telegramId && user.telegramId != null && contacts.telegramId !== user.telegramId));
  return { patch, conflict };
}

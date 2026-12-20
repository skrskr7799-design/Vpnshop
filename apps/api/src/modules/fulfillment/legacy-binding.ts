import type { PanelContacts } from "../remnawave/remnawave.client";
import { createHash } from "node:crypto";
import type { PanelBinding, Prisma } from "@prisma/client";
import type { AssignmentPanel, PanelUser } from "../remnawave/remnawave.assignment";
import { confirmedPanelContacts } from "./panel-contacts";

// The immutable local marker column carries a digest for Legacy only. Neither
// mutable owner notes nor rotating credentials are part of the identity.
export function legacyMarker(userId: string, instance: string, origin: string, id: number,
  username: string, createdAt: Date, subject: number | string) {
  return (typeof subject === "string" ? "legacy:email:" : "legacy:v1:") + createHash("sha256").update(JSON.stringify([
    userId, instance, origin, id, username, createdAt.toISOString(), subject,
  ])).digest("hex");
}

export async function legacyOwnerMatches(db: Prisma.TransactionClient, userId: string, binding: PanelBinding,
  remote?: PanelUser, inventory?: ReadonlyMap<string, PanelContacts>) {
  if (!binding.legacyCreatedAt || !binding.remoteUserId) return false;
  const contacts = inventory ? inventory.get(userId) : await confirmedPanelContacts(db, userId, "first-create");
  if (binding.marker.startsWith("legacy:email:")) {
    if (!contacts?.email || (remote && (remote.email?.toLowerCase() !== contacts.email ||
        remote.telegramId === undefined || (remote.telegramId !== null && remote.telegramId !== contacts.telegramId)))) return false;
    return binding.marker === legacyMarker(userId, binding.panelInstance, binding.origin, Number(binding.remoteUserId),
      binding.username, binding.legacyCreatedAt, contacts.email);
  }
  if (!contacts?.telegramId || (remote && (remote.telegramId !== contacts.telegramId ||
      (remote.email !== null && (!remote.email || remote.email.toLowerCase() !== contacts.email))))) return false;
  return binding.marker === legacyMarker(userId, binding.panelInstance, binding.origin, Number(binding.remoteUserId),
    binding.username, binding.legacyCreatedAt, contacts.telegramId);
}

export async function bindingIdentityMatches(db: Prisma.TransactionClient, userId: string,
  panel: Pick<AssignmentPanel, "instance" | "origin">, binding: PanelBinding, user: PanelUser,
  inventory?: ReadonlyMap<string, PanelContacts>) {
  if (binding.panelInstance !== panel.instance || binding.origin !== panel.origin ||
      !Number.isSafeInteger(user.id) || user.id <= 0 || user.username !== binding.username ||
      (binding.remoteUserId !== null && BigInt(user.id) !== binding.remoteUserId)) return false;
  if (!binding.legacyCreatedAt) return user.marker === binding.marker;
  return !!user.createdAt && +user.createdAt === +binding.legacyCreatedAt &&
    legacyOwnerMatches(db, userId, binding, user, inventory);
}

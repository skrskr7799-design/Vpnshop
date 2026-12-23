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

export type Transition = { id: string; field: "email" | "telegramId"; oldHash: string | null; newHash: string;
  reviewSinceMs?: number; status: "PENDING" | "DISPATCHED" | "SYNCED" | "REVIEW"; successor: string | null;
  review?: { id: string; revision: number; epoch: number; expiresAt: string } | null };
export const transitionOf = (b: PanelBinding) => b.contactTransition as Transition | null;
export function digestContact(field: Transition["field"], value: string | number | null | undefined) {
  return value === null ? null : createHash("sha256").update(field + ":" + String(value).toLowerCase()).digest("hex");
}

export async function legacyOwnerMatches(db: Prisma.TransactionClient, userId: string, binding: PanelBinding,
  remote?: PanelUser, inventory?: ReadonlyMap<string, PanelContacts>) {
  if (!binding.legacyCreatedAt || !binding.remoteUserId) return false;
  const contacts = inventory ? inventory.get(userId) : await confirmedPanelContacts(db, userId, "first-create");
  const plan = transitionOf(binding);
  const anchor = plan?.successor ?? binding.marker;
  const byEmail = binding.marker.startsWith("legacy:email:");
  const subject = byEmail ? contacts?.email : contacts?.telegramId;
  if (!subject || !contacts || anchor !== legacyMarker(userId, binding.panelInstance, binding.origin,
      Number(binding.remoteUserId), binding.username, binding.legacyCreatedAt, subject)) return false;
  if (!remote) return true;
  // Accept only the old digest of this particular transition, never a different subject.
  for (const field of ["email", "telegramId"] as const) {
    const current = remote[field];
    if (current === undefined) return false;
    const expected = contacts[field];
    if (plan?.field === field && plan.status !== "SYNCED" &&
        digestContact(field, expected) === plan.newHash && digestContact(field, current) === plan.oldHash) continue;
    if (current === null && byEmail !== (field === "email")) continue;
    if (current === null || (typeof current === "string" ? current.toLowerCase() : current) !== expected) return false;
  }
  return true;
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

import type { Prisma } from "@prisma/client";
import { stagingPanelSettings } from "../../config/staging-panel";
import { AppError } from "../../lib/errors";
import { legacyMarker, legacyOwnerMatches, transitionOf } from "../fulfillment/legacy-binding";
import type { AuthClaims } from "./jwt";

// Called under the owner lock, before changing the locally verified value.
export async function stageContact(db: Prisma.TransactionClient, claims: AuthClaims,
  field: "email" | "telegramId", destination: string | null) {
  const userId = claims.userId;
  const subscription = await db.subscription.findUnique({ where: { userId }, select: { panelBinding: true } });
  const b = subscription?.panelBinding;
  if (!b || !b.remoteUserId && !b.createDispatched) return;
  const config = stagingPanelSettings();
  if (!destination || !b.remoteUserId || !config ||
      config.REMNAWAVE_STAGING_INSTANCE !== b.panelInstance ||
      (config.REMNAWAVE_BINDING_ORIGIN ?? config.REMNAWAVE_STAGING_ORIGIN) !== b.origin)
    throw new AppError(409, "LINK_CONFLICT");
  if (config.REMNAWAVE_CONTACT_WRITES_ENABLED !== "true") {
    // A first verified contact may be staged without a remote write. Replacements
    // remain fail-closed while the write gate is disabled, including detached subjects.
    const prior = field === "email"
      ? await db.user.findFirst({ where: { id: userId, emailVerifiedAt: { not: null }, email: { not: null } }, select: { id: true } })
      : await db.authIdentity.findFirst({ where: { userId, provider: "TELEGRAM", verifiedAt: { not: null } }, select: { id: true } });
    if (prior) throw new AppError(409, "LINK_CONFLICT");
  }
  let successor = transitionOf(b)?.successor ?? null;
  if (b.legacyCreatedAt) {
    if (!await legacyOwnerMatches(db, userId, b)) throw new AppError(409, "LINK_CONFLICT");
    if (b.marker.startsWith("legacy:email:") === (field === "email")) {
      if (field === "telegramId" && !Number.isSafeInteger(Number(destination))) throw new AppError(409, "LINK_CONFLICT");
      successor = legacyMarker(userId, b.panelInstance, b.origin, Number(b.remoteUserId), b.username,
        b.legacyCreatedAt, field === "email" ? destination : Number(destination));
    }
  }
  const [row] = await db.$queryRaw<{ ok: boolean }[]>`SELECT mzt_stage_contact(${userId},${claims.sid},
    ${b.subscriptionId},${field},${destination},${successor}) AS ok`;
  if (!row?.ok) throw new AppError(409, "LINK_CONFLICT");
}

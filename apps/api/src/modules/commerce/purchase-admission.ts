import type { Prisma } from "@prisma/client";
import { AppError } from "../../lib/errors";
import { stagingPanelSettings } from "../../config/staging-panel";

export async function lockPurchaseAdmission(db: Prisma.TransactionClient) {
  await db.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(394662, 2)`;
}

export async function requirePurchaseAdmission(db: Prisma.TransactionClient) {
  await db.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock_shared(394662, 2)`;
  const [state] = await db.$queryRaw<{ paused: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM "PanelInventory" WHERE status IN ('QUEUED', 'RUNNING')
      AND "purchasePauseUntil" > (clock_timestamp() AT TIME ZONE 'UTC')) AS paused`;
  if (state?.paused) throw new AppError(503, "PANEL_RECONCILIATION_ACTIVE");
}

// A disabled integration retains its existing purchase policy. A configured
// installation with ambiguous issuance groups must not take new payments for a new profile.
async function issuanceBlock(db: Prisma.TransactionClient, userId: string) {
  const panel = stagingPanelSettings();
  if (!panel) return null;
  const [state] = await db.$queryRaw<{ reason: string | null }[]>`
    SELECT mzt_creation_block(${userId},${panel.REMNAWAVE_STAGING_INSTANCE},
      ${panel.REMNAWAVE_BINDING_ORIGIN ?? panel.REMNAWAVE_STAGING_ORIGIN},
      ${panel.REMNAWAVE_STAGING_SQUADS.length === 1 ? panel.REMNAWAVE_STAGING_SQUADS[0]! : ""}) AS reason`;
  if (!state) return "DISABLED";
  if (state.reason === "UNSET" && process.env.REMNAWAVE_REVISION_MODE === "staging") return null;
  return state.reason;
}

export async function issuanceConfigurationBlocked(db: Prisma.TransactionClient, userId: string) {
  return !!await issuanceBlock(db, userId);
}

export async function requireIssuanceConfiguration(db: Prisma.TransactionClient, userId: string) {
  const reason = await issuanceBlock(db, userId);
  if (reason === "DISCOVERY") throw new AppError(503, "PANEL_RECONCILIATION_ACTIVE");
  if (reason) throw new AppError(503, "PANEL_UNAVAILABLE");
}

export async function requirePurchaseName(db: Prisma.TransactionClient, userId: string) {
  const user = await db.user.findUnique({ where: { id: userId }, select: {
    remnawaveUserId: true, mztName: { select: { key: true } },
    subscription: { select: { panelBinding: { select: { createDispatched: true, remoteUserId: true } } } },
  } });
  const binding = user?.subscription?.panelBinding;
  if (user && !user.mztName && !user.remnawaveUserId && !binding?.createDispatched && !binding?.remoteUserId) {
    throw new AppError(409, "MZT_PURCHASE_NAME_REQUIRED");
  }
}

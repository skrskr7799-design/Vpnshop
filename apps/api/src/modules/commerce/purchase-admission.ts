import type { Prisma } from "@prisma/client";
import { AppError } from "../../lib/errors";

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

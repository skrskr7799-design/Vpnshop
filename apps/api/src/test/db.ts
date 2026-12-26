import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";

export async function checkTestDatabase(db: Prisma.TransactionClient = prisma): Promise<void> {
  const token = process.env.VPNSHOP_TEST_MARKER;
  if (process.env.NODE_ENV !== "test" || !token || !/^[a-f0-9]{32}$/.test(token)) {
    throw new Error("Missing disposable database marker");
  }
  const [row] = await db.$queryRaw<{ safe: boolean }[]>`
    SELECT current_database() = 'vpnshop_suite' AND current_user = 'vpnshop_suite'
      AND EXISTS (SELECT 1 FROM test_guard.instance WHERE marker = ${token}) AS safe`;
  if (!row?.safe) throw new Error("Wrong database, role or disposable instance");
}

export async function resetDatabase(timeout?: number): Promise<void> {
  // Some suites pass this helper directly to a Vitest lifecycle hook.
  const options = typeof timeout === "number" ? { timeout } : undefined;
  await prisma.$transaction(async (tx) => {
    await checkTestDatabase(tx);
    // Explicit application tables, in foreign-key order. The role has DML grants only.
    await tx.adminOperationalSettings.deleteMany();
    await tx.$executeRaw`TRUNCATE "FulfillmentLease", "FulfillmentJob", "DesiredAssignment", "ServiceHold",
      "MerchantRevision", "RoutingPolicy", "WebhookEvent", "Payment", "CaseCause", "PaymentCase", "MovementProof", "Adjustment", "PeriodGrant", "OrderAllocation", "Subscription", "RefundPolicy", "RefundDecision", "ReversalWork", "DisputeEvidence", "RefundIntent", "PaymentTransaction", "PanelObservation", "PanelBinding"`;
    await tx.supportReadCursor.deleteMany();
    await tx.supportEvent.deleteMany();
    await tx.supportMessage.deleteMany();
    await tx.supportCase.deleteMany();
    await tx.order.deleteMany();
    await tx.offerPublication.deleteMany();
    await tx.offerVersion.deleteMany();
    await tx.planPrice.deleteMany();
    await tx.plan.deleteMany();
    await tx.merchantAccount.deleteMany();
    await tx.$executeRaw`TRUNCATE "AuditLog"`;
    await tx.adminConfirmation.deleteMany();
    await tx.adminCommand.deleteMany();
    await tx.passkeyChallenge.deleteMany();
    await tx.staffChallenge.deleteMany();
    await tx.staffCredential.deleteMany();
    await tx.staffReset.deleteMany();
    await tx.workerHeartbeat.deleteMany();
    await tx.notificationOutbox.deleteMany();
    await tx.staffInvite.deleteMany();
    await tx.pendingRegistration.deleteMany();
    await tx.oAuthFlow.deleteMany();
    await tx.authMailWindow.deleteMany();
    // AuthIdentity, Session, VerificationToken and staff credentials cascade from User.
    await tx.customerNotice.deleteMany();
    await tx.audienceCampaign.deleteMany();
    await tx.adminAudiencePreview.deleteMany();
    await tx.customerSegment.deleteMany();
    await tx.panelAccessAction.deleteMany();
    await tx.panelInventory.deleteMany();
    await tx.user.deleteMany();
  }, options);
}

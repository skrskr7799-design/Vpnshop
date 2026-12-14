import type { Prisma, StaffReset } from "@prisma/client";
import type { CommandContext } from "./commands";

export const issuer = { role: "OWNER", status: "ACTIVE",
  staffCredential: { is: { temporaryUntil: null, deactivatedAt: null } } } as const;

export async function revokeInvites(db: Prisma.TransactionClient, now: Date,
  where: Prisma.StaffInviteWhereInput, revocationReason: "REVOKED" | "REPLACED" | "ISSUER_INVALIDATED") {
  return db.staffInvite.updateMany({ where: { ...where, consumedAt: null, revokedAt: null, expiresAt: { gt: now } },
    data: { revokedAt: now, revocationReason, expiresAt: now } });
}

export async function closeAuthority({ db, now, targetId }: CommandContext, retire = false) {
  const invitations = await revokeInvites(db, now, { issuedBy: targetId }, "ISSUER_INVALIDATED");
  const resets = await db.staffReset.updateMany({ where: { OR: [{ actorId: targetId }, { userId: targetId }],
    approvedBy: null, canceledAt: null, expiresAt: { gt: now } },
    data: { canceledAt: now, cancellationReason: "LIFECYCLE", expiresAt: now } });
  const unassigned = retire ? await db.$executeRaw`
    WITH locked AS (
      SELECT id FROM "SupportCase" WHERE "assigneeId" = ${targetId}
      AND status IN ('OPEN','IN_PROGRESS','WAITING_CUSTOMER') ORDER BY id FOR UPDATE
    )
    UPDATE "SupportCase" c SET "assigneeId" = NULL,
      "updatedAt" = GREATEST(c."updatedAt" + interval '1 millisecond', ${now}::timestamp)
    FROM locked WHERE c.id = locked.id` : 0;
  return { unassigned, revokedInvites: invitations.count, canceledResets: resets.count };
}

export async function resetStates(db: Prisma.TransactionClient, rows: StaffReset[], now: Date, actorId: string) {
  const owners = await db.user.findMany({ where: { id: { in: rows.map(r => r.actorId) }, ...issuer },
    select: { id: true, staffCredential: { select: { version: true } } } });
  const versions = new Map(owners.map(o => [o.id, o.staffCredential?.version]));
  const target = rows[0] && await db.user.findFirst({ where: { id: rows[0].userId, role: { not: "USER" }, status: "ACTIVE",
    staffCredential: { is: { deactivatedAt: null } } }, select: { staffCredential: { select: { version: true } } } });
  return rows.map(row => {
    const status = row.approvedBy ? "APPROVED" : row.canceledAt ? "CANCELED" : row.expiresAt <= now ? "EXPIRED"
      : versions.get(row.actorId) !== row.requesterVersion || target?.staffCredential?.version !== row.version ? "STALE" : "PENDING";
    return { ...row, status, canApprove: status === "PENDING" && row.actorId !== actorId && row.userId !== actorId };
  });
}

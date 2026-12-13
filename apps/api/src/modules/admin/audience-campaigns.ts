import type { AudienceDelivery } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { dbNow } from "../commerce/offers";
import { can, isAdminRole } from "./admin.permissions";
import { lockStaffWrites } from "./auth/write-lock";
import { all, members } from "./audience-members";

export async function deliverCampaignBatch() {
  return prisma.$transaction(async db => {
    await lockStaffWrites(db);
    const [selected] = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM "AudienceCampaign" WHERE "completedAt" IS NULL
      ORDER BY "queuedAt", id LIMIT 1 FOR UPDATE SKIP LOCKED`;
    if (!selected) return 0;
    const campaign = await db.audienceCampaign.findUniqueOrThrow({ where: { id: selected.id } });
    if (campaign.title === null || campaign.body === null) throw new Error("Incomplete campaign");
    const actor = await db.staffCredential.findUnique({ where: { userId: campaign.actorId },
      select: { deactivatedAt: true, user: { select: { role: true, status: true } } } });
    const authorized = actor && !actor.deactivatedAt && actor.user.status === "ACTIVE" &&
      isAdminRole(actor.user.role) && can(actor.user.role, "users:write");
    const segment = campaign.segmentId === "all" ? all : await db.customerSegment.findUnique({ where: { id: campaign.segmentId } });
    const now = await dbNow(db);
    const batch = await db.audienceCampaignRecipient.findMany({
      where: { campaignId: campaign.id, status: "PENDING" }, orderBy: { userId: "asc" }, take: 25,
    });
    for (const row of batch) {
      let status: AudienceDelivery = authorized ? "CHANGED" : "AUTHORIZATION_REVOKED";
      if (authorized && segment && !segment.archived && segment.revision === campaign.segmentRevision) {
        const [user] = await db.$queryRaw<{ marketingNoticesOptIn: boolean; updatedAt: Date }[]>`
          SELECT * FROM mzt_lock_notice_recipient(${row.userId})`;
        if (user && campaign.marketing && !user.marketingNoticesOptIn) status = "NO_CONSENT";
        else if (user && +user.updatedAt === +row.version && await db.user.findFirst({
          where: { id: row.userId, ...await members(db, segment.kind, now, { userId: row.userId, limit: 1 }) }, select: { id: true },
        })) {
          await db.customerNotice.create({ data: {
            userId: row.userId, title: campaign.title, body: campaign.body, marketing: campaign.marketing,
          }, select: { id: true } });
          status = "SENT";
        }
      }
      await db.audienceCampaignRecipient.update({ where: { campaignId_userId: { campaignId: campaign.id, userId: row.userId } },
        data: { status } });
    }
    if (!await db.audienceCampaignRecipient.findFirst({
      where: { campaignId: campaign.id, status: "PENDING" }, select: { userId: true },
    })) await db.audienceCampaign.update({ where: { id: campaign.id }, data: { completedAt: now, title: null, body: null } });
    return batch.length;
  });
}

import type { Plan } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { lockStaffWrites } from "../admin/auth/write-lock";
import { writeAudit } from "../admin/admin.audit";
import { can, isAdminRole } from "../admin/admin.permissions";
import { dbNow, offerTerms, publishPlanTerms } from "./offers";

export async function publishDueOffers(limit = 10) {
  const candidates = await prisma.offerPublication.findMany({
    where: { status: "SCHEDULED", dueAt: { lte: await dbNow(prisma) } },
    orderBy: [{ dueAt: "asc" }, { id: "asc" }], take: limit,
    select: { id: true, planId: true },
  });
  return publishCandidates(candidates, () => false);
}

export async function publishCandidates(candidates: { id: string; planId: string }[], stopping: () => boolean) {
  let processed = 0;
  for (const candidate of candidates) {
    if (stopping()) break;
    const finished = await prisma.$transaction(async db => {
      await lockStaffWrites(db);
      const [plan] = await db.$queryRaw<Plan[]>`SELECT * FROM "Plan" WHERE id = ${candidate.planId} FOR UPDATE SKIP LOCKED`;
      if (!plan) return false;
      const schedule = await db.offerPublication.findUniqueOrThrow({ where: { id: candidate.id } });
      const now = await dbNow(db);
      if (schedule.planId !== plan.id || schedule.status !== "SCHEDULED" || schedule.dueAt > now) return false;
      const actor = await db.user.findUnique({ where: { id: schedule.actorId }, select: {
        role: true, status: true, staffCredential: { select: { deactivatedAt: true } },
      } });
      const authorized = actor?.status === "ACTIVE" && actor.staffCredential && !actor.staffCredential.deactivatedAt &&
        isAdminRole(actor.role) && can(actor.role, "plans:write");
      const terms = offerTerms.parse({ name: schedule.name, deviceLimit: schedule.deviceLimit,
        currency: schedule.currency, amountMinor: schedule.amountMinor, durationMonths: schedule.durationMonths });
      const version = authorized && plan.isActive && plan.revision === schedule.planRevision
        ? await publishPlanTerms(db, plan, terms, now) : null;
      const status = version ? "PUBLISHED" : "SUPERSEDED";
      await db.offerPublication.update({ where: { id: schedule.id },
        data: { status, finishedAt: now, offerVersionId: version?.id } });
      await writeAudit(db, { actorId: schedule.actorId, entity: "plan", entityId: plan.id,
        action: "plan.scheduled_publication", outcome: status,
        data: { publicationId: schedule.id, offerVersionId: version?.id ?? null,
          reasonCode: version ? null : !authorized ? "SCHEDULER_UNAUTHORIZED" : "PLAN_CHANGED" } });
      return true;
    });
    if (finished) processed++;
  }
  return processed;
}

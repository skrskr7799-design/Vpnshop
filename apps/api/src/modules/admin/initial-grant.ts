import { scheduleRevisionVerification } from "../fulfillment/revision.queue";
import { CALENDAR_VERSION } from "../subscriptions/allocation";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { stagingPanelSettings } from "../../config/staging-panel";
import { AppError } from "../../lib/errors";
import { lockIdentityOwner } from "../auth/session.service";
import { dbNow, offerTerms } from "../commerce/offers";
import { currentInitialAuthority, managedClear, managedPolicy, managedScope, initialIdentity, initialReason, initialScope } from "../fulfillment/initial-authority";
import { knownPanelProfile } from "../fulfillment/panel-discovery";
import type { AssignmentPanel } from "../remnawave/remnawave.assignment";
import { addMonths } from "../remnawave/remnawave.dates";
import { createSubscription, lockSubscription, projectAssignment, type Db } from "../subscriptions/store";
import { lockTerm, termType, unlimitedPreset } from "../subscriptions/term";
import { command, expectVersion } from "./commands";

export async function initialOffer(db: Db, userId: string, panel?: AssignmentPanel) {
  const config = stagingPanelSettings();
  if (!config || !panel || panel.origin !== (config.REMNAWAVE_BINDING_ORIGIN ?? config.REMNAWAVE_STAGING_ORIGIN) ||
      panel.instance !== config.REMNAWAVE_STAGING_INSTANCE) return null;
  const identity = await initialIdentity(db, userId, panel, config.REMNAWAVE_STAGING_SQUADS);
  if (!identity || await db.subscription.findUnique({ where: { userId }, select: { id: true } }) ||
      await db.order.findFirst({ where: { userId, status: { in: ["PENDING", "PAID", "FULFILLED", "REFUNDED"] } }, select: { id: true } }) ||
      await knownPanelProfile(db, panel, userId, true)) return null;
  return { ...identity, preset: unlimitedPreset(await dbNow(db)) };
}

const params = { deviceLimit: z.number().int().positive().max(2147483647), manual: z.boolean() };
const input = z.union([
  z.strictObject({ ...params, term: z.literal("FINITE"), durationMonths: offerTerms.shape.durationMonths }),
  z.strictObject({ ...params, term: z.enum(["FINITE", "UNLIMITED"]), expiresAt: z.iso.datetime() }),
]);

export function initialGrant(panel?: AssignmentPanel) {
  return command("subscription:initial", input, async (ctx, data) => {
    if (ctx.actor.role !== "OWNER") throw new AppError(403, "FORBIDDEN");
    if (new Set(ctx.reason.toLowerCase().match(/\p{L}/gu)).size < 3) throw new AppError(400, "VALIDATION_ERROR");
    const userId = z.uuid().parse(ctx.targetId);
    // Command protocol already holds the staff and actor locks. Same order as adoption.
    await lockTerm(ctx.db, userId);
    await lockIdentityOwner(ctx.db, userId);
    const offer = await initialOffer(ctx.db, userId, panel);
    if (!offer || offer.manual !== data.manual) throw new AppError(409, "INITIAL_GRANT_UNAVAILABLE");
    expectVersion(ctx.expectedVersion, offer.version);
    const sub = await createSubscription(ctx.db, userId, { requireNew: true });
    if (sub.legacyUnverified || sub.revision || await ctx.db.periodGrant.count({ where: { subscriptionId: sub.id } }))
      throw new AppError(409, "INITIAL_GRANT_UNAVAILABLE");
    const now = await dbNow(ctx.db);
    const endAt = "durationMonths" in data ? addMonths(now, data.durationMonths) : new Date(data.expiresAt);
    if (endAt <= now || termType(endAt) !== data.term) throw new AppError(409, "INVALID_SUBSCRIPTION_TERM");
    const grant = { id: randomUUID(), subscriptionId: sub.id, serial: 1, startAt: now, createdAt: now, endAt,
      adminCommandId: ctx.commandId, calendarVersion: CALENDAR_VERSION, deviceLimit: data.deviceLimit };
    const actorId = ctx.actor.userId;
    await ctx.db.periodGrant.create({ data: { ...grant,
      initialAuthority: { actorId, manual: data.manual, scope: initialScope(actorId, offer.version, grant) } } });
    const assignment = await projectAssignment(ctx.db, sub, now, initialReason);
    if (!assignment.enabled || assignment.revision !== 1 || assignment.grantId !== grant.id || !assignment.internalSquads.length)
      throw new AppError(409, "INITIAL_GRANT_UNAVAILABLE");
    return { status: "WAITING_EXTERNAL", grantId: grant.id, assignmentId: assignment.id,
      revision: assignment.revision, expiresAt: endAt.toISOString(), deviceLimit: data.deviceLimit, manual: data.manual };
  });
}

export async function managedOffer(db: Db, jobId: string, panel?: AssignmentPanel) {
  if (!panel?.accessWrites) return null;
  const job = await db.fulfillmentJob.findUnique({ where: { id: jobId }, include: {
    assignment: { include: { subscription: { include: { panelBinding: true } } } },
  } });
  const desired = job?.assignment;
  const sub = desired?.subscription;
  const binding = sub?.panelBinding;
  if (!job || job.status !== "NEEDS_REVIEW" || job.writes || !desired?.enabled || desired.reason !== initialReason ||
      !sub || sub.legacyUnverified || sub.revision !== desired.revision || !binding ||
      !await managedClear(db, sub.userId, binding, panel) || await knownPanelProfile(db, panel, sub.userId, true) ||
      await db.serviceHold.findFirst({ where: { subscriptionId: sub.id, releasedAt: null } })) return null;
  const now = await dbNow(db);
  const approval = await currentInitialAuthority(db, sub.userId, desired, now, panel);
  if (!approval || approval.validUntil <= now) return null;
  return { ...managedScope(job.id, job.verificationEpoch + 1, sub.userId, desired, binding, approval),
    epoch: job.verificationEpoch + 1, userId: sub.userId, revision: sub.revision, instance: panel.instance };
}

export function managedCreate(panel?: AssignmentPanel) {
  return command("subscription:initial", z.strictObject({ policy: managedPolicy }), async (ctx, data) => {
    if (ctx.actor.role !== "OWNER") throw new AppError(403, "FORBIDDEN");
    const jobId = z.uuid().parse(ctx.targetId);
    const job = await ctx.db.fulfillmentJob.findUnique({ where: { id: jobId },
      select: { assignment: { select: { subscription: { select: { userId: true } } } } } });
    const userId = job?.assignment?.subscription.userId;
    if (!userId) throw new AppError(409, "INITIAL_GRANT_UNAVAILABLE");
    await lockTerm(ctx.db, userId);
    await lockIdentityOwner(ctx.db, userId);
    await lockSubscription(ctx.db, userId);
    const offer = await managedOffer(ctx.db, jobId, panel);
    if (!offer || offer.policy !== data.policy) throw new AppError(409, "INITIAL_GRANT_UNAVAILABLE");
    expectVersion(ctx.expectedVersion, offer.version);
    const result = await scheduleRevisionVerification(ctx.db, userId, offer.revision);
    if (result.id !== jobId) throw new AppError(409, "VERSION_CONFLICT");
    return { ...result, epoch: offer.epoch, policy: offer.policy, version: offer.version };
  });
}

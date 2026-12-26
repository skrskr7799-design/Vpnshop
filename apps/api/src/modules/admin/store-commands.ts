import { available, decide, denied, lockedIntent, lockPolicy, lockSource } from "../payments/reservations";
import { initialGrant, managedCreate } from "./initial-grant";
import { lockTerm, termType } from "../subscriptions/term";
import { adoptionScope, contactSettings } from "../fulfillment/adoption-policy";
import { wakePublication } from "../../lib/wake";
import { activationRules, identityRules, initialActivation, initialIdentity, retireIntents } from "../auth/identity-policy";
import { activationPolicy, lockRegistrationPolicy, lockRegistrationPolicyChange, registrationSettings } from "../auth/registration-policy";
import { Prisma } from "@prisma/client";
import { customerPasswordSchema, createPlanSchema, emailField, supportText, updatePlanSchema } from "@vpn/shared";
import { z } from "zod";
import { emailAvailable, env } from "../../config/env";
import { isUniqueViolation } from "../../lib/db-errors";
import { AppError } from "../../lib/errors";
import { consumeMailBudget, createEmailAccount, emailInUse, invalidatePasswordResets, issuePasswordReset, lockRegistration } from "../auth/auth.service";
import { hashPassword } from "../auth/password";
import { sha256 } from "../../lib/crypto";
import { VERIFY_TTL_MS } from "../auth/auth.constants";
import { customerManagementRp } from "../passkeys/passkey-config";
import { revokeOwnedFamily, lockIdentityOwner, revokeAllUserSessions, revokeCustomerRecoveryAccess } from "../auth/session.service";
import { dbNow, lockPlanForEdit, offerTerms, publishPlanTerms, withdrawOffer } from "../commerce/offers";
import type { AssignmentPanel } from "../remnawave/remnawave.assignment";
import { enqueuePanelAccess, panelAccessInput, recheckPanelAccess } from "../fulfillment/panel-access-actions";
import { revisionWriteLimit, scheduleRevisionVerification } from "../fulfillment/revision.queue";
import { transitionOf } from "../fulfillment/legacy-binding";
import { stagingPanelSettings } from "../../config/staging-panel";
import { appendCompensation } from "../subscriptions/compensation";
import { releaseStoredHold, storeHold } from "../subscriptions/holds";
import { createSubscription, lockSubscription, periodEnd, periodTail, projectAssignment } from "../subscriptions/store";
import { lockOrder, noteCase } from "../payments/store";
import { command, expectVersion, type CommandContext } from "./commands";

const id = z.uuid();
const empty = z.strictObject({});
const currency = z.enum(["RUB", "USD", "XTR"]);
const amount = z.string().regex(/^[1-9][0-9]{0,17}$/);
const versionTarget = (ctx: CommandContext) => id.parse(ctx.targetId);
async function editable(ctx: CommandContext) {
  const plan = await lockPlanForEdit(ctx.db, versionTarget(ctx));
  expectVersion(ctx.expectedVersion, plan.revision);
  return plan;
}
async function bump(ctx: CommandContext) {
  return ctx.db.plan.update({ where: { id: ctx.targetId }, data: { revision: { increment: 1 } } });
}

async function refundTarget(ctx:CommandContext,id:string) {
  const pointer=await ctx.db.refundIntent.findUnique({where:{id},select:{captureId:true}});
  if (!pointer) throw new AppError(404,"NOT_FOUND");
  const source=await lockSource(ctx.db,pointer.captureId,versionTarget(ctx));
  expectVersion(ctx.expectedVersion,source.order.updatedAt);
  return {...await lockedIntent(ctx.db,id),source};
}
function refundDto(row: { id: string; amountMinor: bigint; currency: string; expiresAt: Date; approvedAt: Date | null }) {
  return { refundId: row.id, amountMinor: row.amountMinor.toString(), currency: row.currency, expiresAt: row.expiresAt.toISOString(),
    status: row.approvedAt ? "APPROVED_WAITING_PROVIDER" : "AWAITING_APPROVAL" };
}

async function revokeAccess(ctx: CommandContext, target: { sessionId: string } | { keyId: string } | "keys" | "sessions") {
  const user = await lockIdentityOwner(ctx.db, versionTarget(ctx));
  if (!user || user.role !== "USER") throw new AppError(404, "NOT_FOUND");
  expectVersion(ctx.expectedVersion, user.updatedAt);
  if (target === "keys") {
    await revokeCustomerRecoveryAccess(user.id, ctx.db);
  } else if (target === "sessions") {
    await revokeAllUserSessions(user.id, ctx.db);
  } else if ("sessionId" in target) {
    await revokeOwnedFamily(ctx.db, user.id, target.sessionId);
  } else {
    const rpId = customerManagementRp(env);
    if (!rpId) throw new AppError(404, "PASSKEY_DISABLED");
    const [result] = await ctx.db.$queryRaw<{ revoked: boolean }[]>
      `SELECT public.mzt_revoke_customer_passkey(${user.id}, ${target.keyId}, ${rpId}) AS revoked`;
    if (!result?.revoked) throw new AppError(404, "NOT_FOUND");
    await revokeAllUserSessions(user.id, ctx.db);
  }
  const { updatedAt } = await ctx.db.user.update({
    where: { id: user.id }, data: { updatedAt: new Date(Math.max(+ctx.now, +user.updatedAt + 1)) },
  });
  return { id: user.id, version: updatedAt.toISOString(), sessionsRevoked: true,
    ...(typeof target === "object" ? target : {}) };
}

async function customerPassword(ctx: CommandContext) {
  const owner = await lockIdentityOwner(ctx.db, versionTarget(ctx));
  if (!owner || owner.role !== "USER" || await ctx.db.staffCredential.findUnique({ where: { userId: owner.id } }))
    throw new AppError(404, "NOT_FOUND");
  expectVersion(ctx.expectedVersion, owner.updatedAt);
  const credential = await ctx.db.authIdentity.findUnique({
    where: { userId_provider: { userId: owner.id, provider: "EMAIL" } },
    select: { id: true, providerId: true, passwordHash: true, passwordRecoveryRequired: true },
  });
  if (!credential || (!credential.passwordHash && !credential.passwordRecoveryRequired)) throw new AppError(409, "PASSWORD_NOT_CONFIGURED");
  return { owner, credential };
}

// Free-text reasons go to audit. Keep pasted registration references and credential hashes out.
function checkActivationReason(reason: string) {
  if (/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|[0-9a-f]{64}|\$argon2/i.test(reason))
    throw new AppError(400, "VALIDATION_ERROR");
}

export const storeCommands = {
  "plan.create": command("plans:write", createPlanSchema.strict(), async (ctx, input) => {
    expectVersion(ctx.expectedVersion, 0);
    if (ctx.targetId !== input.code) throw new AppError(400, "INVALID_TARGET");
    try {
      const plan = await ctx.db.plan.create({ data: input });
      return { id: plan.id, version: plan.revision };
    } catch (error) { if (isUniqueViolation(error)) throw new AppError(409, "CODE_TAKEN"); throw error; }
  }),
  "plan.publish": command("plans:write", offerTerms, async (ctx, input) =>
    publishPlanTerms(ctx.db, await editable(ctx), input, await dbNow(ctx.db))),
  "plan.schedule": command("plans:write", offerTerms.extend({ dueAt: z.iso.datetime() }), async (ctx, input) => {
    const plan = await editable(ctx);
    if (!plan.isActive) throw new AppError(409, "PLAN_INACTIVE");
    const { dueAt, ...terms } = input;
    const time = new Date(dueAt);
    if (+time <= +ctx.now || +time - +ctx.now > 366 * 86_400_000) throw new AppError(400, "INVALID_SCHEDULE_TIME");
    const pending = await ctx.db.offerPublication.findFirst({ where: { planId: plan.id, status: "SCHEDULED" } });
    if (pending) throw new AppError(409, "OFFER_ALREADY_SCHEDULED");
    const row = await ctx.db.offerPublication.create({ data: {
      ...terms, dueAt: time, planId: plan.id, planRevision: plan.revision, actorId: ctx.actor.userId,
    } });
    await wakePublication(ctx.db);
    return { id: row.id, planRevision: row.planRevision, status: row.status, dueAt };
  }),
  "plan.cancel_schedule": command("plans:write", z.strictObject({ publicationId: id }), async (ctx, input) => {
    const plan = await editable(ctx);
    const changed = await ctx.db.offerPublication.updateMany({
      where: { id: input.publicationId, planId: plan.id, status: "SCHEDULED" },
      data: { status: "CANCELED", finishedAt: await dbNow(ctx.db) },
    });
    if (!changed.count) throw new AppError(409, "OFFER_SCHEDULE_CHANGED");
    await wakePublication(ctx.db);
    return { id: input.publicationId, status: "CANCELED" };
  }),
  "plan.update": command("plans:write", updatePlanSchema, async (ctx, input) => {
    const plan = await editable(ctx);
    const after = await ctx.db.plan.update({ where: { id: plan.id }, data: { ...input, revision: { increment: 1 } } });
    return { id: plan.id, version: after.revision, name: after.name, isActive: after.isActive, deviceLimit: after.deviceLimit };
  }),
  "plan.retire_offer": command("plans:write", z.strictObject({ offerId: id }), async (ctx, input) => {
    await editable(ctx);
    const offer = await ctx.db.offerVersion.findFirst({ where: { id: input.offerId, offer: { planId: ctx.targetId }, withdrawnAt: null } });
    if (!offer) throw new AppError(404, "OFFER_NOT_FOUND");
    await withdrawOffer(ctx.db, offer.planPriceId, await dbNow(ctx.db));
    await ctx.db.planPrice.update({ where: { id: offer.planPriceId }, data: { isActive: false } });
    return { id: offer.id, version: (await bump(ctx)).revision };
  }),
  "plan.retire": command("plans:write", empty, async ctx => {
    await editable(ctx);
    const now = await dbNow(ctx.db);
    await ctx.db.offerVersion.updateMany({ where: { offer: { planId: ctx.targetId }, withdrawnAt: null }, data: { withdrawnAt: now } });
    await ctx.db.planPrice.updateMany({ where: { planId: ctx.targetId }, data: { isActive: false } });
    const plan = await ctx.db.plan.update({ where: { id: ctx.targetId }, data: { isActive: false, revision: { increment: 1 } } });
    return { id: plan.id, version: plan.revision };
  }),

  "user.create": command("users:create", z.strictObject({ email: emailField }), async (ctx, input) => {
    expectVersion(ctx.expectedVersion, 0);
    if (ctx.targetId !== "new") throw new AppError(400, "INVALID_TARGET");
    await lockRegistration(ctx.db, input.email);
    if (await emailInUse(ctx.db, input.email)) throw new AppError(409, "USER_EMAIL_IN_USE");
    const existing = await ctx.db.pendingRegistration.findFirst({
      where: { email: input.email, passwordHash: null, expiresAt: { gt: ctx.now } }, select: { id: true },
    });
    const request = existing ?? await ctx.db.pendingRegistration.create({
      data: { email: input.email, expiresAt: new Date(+ctx.now + VERIFY_TTL_MS) }, select: { id: true },
    });
    return { id: request.id, active: false };
  }),
  "user.activate": command("users:write", empty, async ctx => {
    const owner = await lockIdentityOwner(ctx.db, versionTarget(ctx));
    if (!owner || owner.role !== "USER") throw new AppError(404, "NOT_FOUND");
    if (owner.status !== "ACTIVE") throw new AppError(409, "ACCOUNT_BLOCKED");
    if (!owner.activationRequired) return { id: owner.id, active: true, alreadyActive: true };
    expectVersion(ctx.expectedVersion, owner.updatedAt);
    await ctx.db.user.update({ where: { id: owner.id }, data: { activationRequired: false, manualActivatedAt: ctx.now } });
    return { id: owner.id, active: true, method: "MANUAL", activatedAt: ctx.now.toISOString() };
  }),
  "user.registration.activate": command("users:write", z.union([
    z.strictObject({ registrationReference: z.uuid() }),
    z.strictObject({ independentlyVerified: z.literal(true), activationPolicyVersion: z.number().int().nonnegative() }),
  ]), async (ctx, input) => {
    checkActivationReason(ctx.reason);
    // Same order as registration: policy, then email. Review is independent of new sign-ups.
    await lockRegistrationPolicy(ctx.db);
    const pending = await ctx.db.pendingRegistration.findFirst({ where: { id: versionTarget(ctx), expiresAt: { gt: ctx.now } },
      select: { id: true, email: true, createdAt: true } });
    if (!pending) throw new AppError(404, "NOT_FOUND");
    expectVersion(ctx.expectedVersion, pending.createdAt);
    await lockRegistration(ctx.db, pending.email);
    const policy = await activationPolicy(ctx.db);
    const now = await dbNow(ctx.db);
    const latest = await ctx.db.pendingRegistration.findFirst({
      where: { id: pending.id, email: pending.email, expiresAt: { gt: now } },
      select: { passwordHash: true, approvalHash: true, emailVerifiedAt: true, createdAt: true, mztName: { select: { name: true } } },
    });
    if (!latest) throw new AppError(409, "VERSION_CONFLICT");
    expectVersion(ctx.expectedVersion, latest.createdAt);
    if (!latest.passwordHash || !latest.approvalHash) throw new AppError(409, "REGISTRATION_REFERENCE_MISMATCH");
    if ("registrationReference" in input) {
      if (latest.approvalHash !== sha256(input.registrationReference.toLowerCase()))
        throw new AppError(409, "REGISTRATION_REFERENCE_MISMATCH");
    } else {
      expectVersion(String(input.activationPolicyVersion), policy.version);
      if (!policy.allowActivationWithoutReference || await ctx.db.pendingRegistration.findFirst({
        where: { email: pending.email, id: { not: pending.id }, passwordHash: { not: null }, expiresAt: { gt: now } },
        select: { id: true },
      })) throw new AppError(409, "REGISTRATION_REFERENCE_REQUIRED");
    }
    if (await emailInUse(ctx.db, pending.email)) throw new AppError(409, "USER_EMAIL_IN_USE");
    try {
      const user = await createEmailAccount(ctx.db, { email: pending.email, passwordHash: latest.passwordHash,
        emailVerifiedAt: latest.emailVerifiedAt ?? undefined, manualActivatedAt: now });
      if (latest.mztName) {
        const transferred = await ctx.db.mztName.updateMany({
          where: { pendingId: pending.id, expiresAt: { gt: await dbNow(ctx.db) } },
          data: { userId: user.id, pendingId: null, expiresAt: null },
        });
        if (transferred.count !== 1) throw new AppError(409, "MZT_NAME_TAKEN");
      }
      await ctx.db.pendingRegistration.deleteMany({ where: { email: pending.email } });
      return { id: user.id, active: true, method: "MANUAL", activatedAt: now.toISOString(),
        registrationId: pending.id, activationPolicyVersion: policy.version,
        allowActivationWithoutReference: policy.allowActivationWithoutReference,
        independentlyVerified: "independentlyVerified" in input };
    } catch (error) {
      if (isUniqueViolation(error)) throw new AppError(409, "USER_EMAIL_IN_USE");
      throw error;
    }
  }),
  "user.registration.cancel": command("users:write", empty, async ctx => {
    const pending = await ctx.db.pendingRegistration.findUnique({ where: { id: versionTarget(ctx) } });
    if (!pending) throw new AppError(404, "NOT_FOUND");
    expectVersion(ctx.expectedVersion, pending.createdAt);
    await lockRegistration(ctx.db, pending.email);
    const cancelled = await ctx.db.pendingRegistration.deleteMany({ where: { id: pending.id } });
    if (!cancelled.count) throw new AppError(409, "VERSION_CONFLICT");
    return { id: pending.id, cancelled: true };
  }),
  "user.password.set": command("users:write", z.strictObject({ password: customerPasswordSchema }), async (ctx, input) => {
    const { owner, credential } = await customerPassword(ctx);
    await ctx.db.authIdentity.update({ where: { id: credential.id },
      data: { passwordHash: await hashPassword(input.password), passwordRecoveryRequired: false }, select: { id: true } });
    await invalidatePasswordResets(ctx.db, owner.id, ctx.now);
    await ctx.db.identityProof.deleteMany({ where: { family: { userId: owner.id } } });
    await revokeCustomerRecoveryAccess(owner.id, ctx.db);
    const updated = await ctx.db.user.update({ where: { id: owner.id },
      data: { updatedAt: new Date(Math.max(+ctx.now, +owner.updatedAt + 1)) }, select: { updatedAt: true } });
    return { id: owner.id, passwordChanged: true, sessionsRevoked: true, version: updated.updatedAt.toISOString() };
  }),
  "user.password.send_reset": command("users:write", empty, async ctx => {
    const { owner, credential } = await customerPassword(ctx);
    if (!emailAvailable || !env.MAIL_QUEUE_KEY) throw new AppError(503, "EMAIL_UNAVAILABLE");
    if (!owner.email || credential.providerId !== owner.email || !owner.emailVerifiedAt || owner.emailLoginDisabled || owner.status !== "ACTIVE")
      throw new AppError(409, "PASSWORD_RESET_UNAVAILABLE");
    if (!await consumeMailBudget(owner.email, "reset", ctx.db)) throw new AppError(429, "RATE_LIMIT_EXCEEDED");
    await issuePasswordReset(ctx.db, owner.id, owner.email, await dbNow(ctx.db));
    return { id: owner.id, resetQueued: true };
  }),
  "user.account_status": command("users:write", z.strictObject({ status: z.enum(["ACTIVE", "BLOCKED"]) }), async (ctx, input) => {
    const owner = await lockIdentityOwner(ctx.db, versionTarget(ctx));
    if (!owner || owner.role !== "USER" || await ctx.db.staffCredential.findUnique({ where: { userId: owner.id } })) throw new AppError(404, "NOT_FOUND");
    expectVersion(ctx.expectedVersion, owner.updatedAt);
    const updated = await ctx.db.user.update({ where: { id: owner.id },
      data: { status: input.status, updatedAt: new Date(Math.max(+ctx.now, +owner.updatedAt + 1)) } });
    if (input.status === "BLOCKED") await revokeAllUserSessions(owner.id, ctx.db);
    return { id: owner.id, version: updated.updatedAt.toISOString(), from: owner.status, to: updated.status };
  }),
  "user.hold": command("access:write", z.strictObject({ kind: z.enum(["ADMIN", "FRAUD", "SERVICE_CONFLICT"]) }), async (ctx, input) => {
    const userId = versionTarget(ctx);
    const owner = await lockIdentityOwner(ctx.db, userId);
    if (!owner || owner.role !== "USER") throw new AppError(404, "NOT_FOUND");
    const subscription = await createSubscription(ctx.db, userId);
    expectVersion(ctx.expectedVersion, subscription.revision);
    const hold = await storeHold(ctx.db, subscription, await dbNow(ctx.db), {
      source: "staff:" + ctx.commandId, kind: input.kind, reason: ctx.reason, actorId: ctx.actor.userId,
    });
    const latest = await ctx.db.subscription.findUniqueOrThrow({ where: { id: subscription.id } });
    return { holdId: hold.id, version: latest.revision, kind: hold.kind };
  }),
  "user.release_hold": command("access:write", z.strictObject({ holdId: id }), async (ctx, input) => {
    const subscription = await lockSubscription(ctx.db, versionTarget(ctx));
    if (!subscription) throw new AppError(404, "NOT_FOUND");
    expectVersion(ctx.expectedVersion, subscription.revision);
    const hold = await ctx.db.serviceHold.findFirst({ where: { id: input.holdId, subscriptionId: subscription.id } });
    if (!hold || !hold.source.startsWith("staff:")) throw new AppError(409, "HOLD_NOT_MANAGED");
    if (hold.releasedAt) throw new AppError(409, "HOLD_ALREADY_RELEASED");
    const result = await releaseStoredHold(ctx.db, subscription, await dbNow(ctx.db), hold.source, { actorId: ctx.actor.userId, reason: ctx.reason });
    return { holdId: result.id, releasedAt: result.releasedAt!.toISOString() };
  }),
  "job.requeue": command("jobs:write", empty, async ctx => {
    const job = await ctx.db.fulfillmentJob.findUnique({ where: { id: versionTarget(ctx) }, include: {
      assignment: { include: { subscription: { select: { userId: true } } } },
    } });
    if (!job?.assignment) throw new AppError(409, "LEGACY_JOB_REVIEW_REQUIRED");
    expectVersion(ctx.expectedVersion, job.assignment.revision);
    return scheduleRevisionVerification(ctx.db, job.assignment.subscription.userId, job.assignment.revision);
  }),
  "user.reconcile_access": command("jobs:write", empty, async ctx =>
    scheduleRevisionVerification(ctx.db, versionTarget(ctx), Number(ctx.expectedVersion))),
  "user.contact_review": command("registration:policy", z.discriminatedUnion("decision", [
    z.strictObject({ decision: z.literal("RECHECK"), transitionId: id }),
    z.strictObject({ decision: z.literal("RETRY"), transitionId: id, reviewId: id }),
  ]), async (ctx, input) => {
    if (ctx.actor.role !== "OWNER") throw new AppError(403, "FORBIDDEN");
    const userId = versionTarget(ctx);
    const owner = await lockIdentityOwner(ctx.db, userId);
    if (!owner || owner.status !== "ACTIVE" || owner.activationRequired) throw new AppError(409, "LINK_CONFLICT");
    const subscription = await lockSubscription(ctx.db, userId);
    if (!subscription) throw new AppError(404, "NOT_FOUND");
    expectVersion(ctx.expectedVersion, subscription.revision);
    const binding = await ctx.db.panelBinding.findUnique({ where: { subscriptionId: subscription.id } });
    const plan = binding && transitionOf(binding);
    if (!binding || binding.blockedReason || !plan || plan.id !== input.transitionId ||
        !["REVIEW", "DISPATCHED"].includes(plan.status)) throw new AppError(409, "VERSION_CONFLICT");
    if (input.decision === "RETRY") {
      const config = stagingPanelSettings();
      if (!config || config.REMNAWAVE_CONTACT_WRITES_ENABLED !== "true" ||
          config.REMNAWAVE_STAGING_INSTANCE !== binding.panelInstance ||
          (config.REMNAWAVE_BINDING_ORIGIN ?? config.REMNAWAVE_STAGING_ORIGIN) !== binding.origin)
        throw new AppError(409, "LINK_CONFLICT");
      const target = await ctx.db.desiredAssignment.findUnique({ where: { subscriptionId_revision: {
        subscriptionId: subscription.id, revision: subscription.revision,
      } }, include: { job: true } });
      if (!target?.job || target.job.writes >= revisionWriteLimit) throw new AppError(409, "LINK_CONFLICT");
      const [result] = await ctx.db.$queryRaw<{ ok: boolean }[]>`SELECT mzt_rearm_contact(${userId},${ctx.actor.userId},
        ${ctx.actor.sessionId},${input.transitionId},${input.reviewId},${subscription.revision}::integer) AS ok`;
      if (!result?.ok) throw new AppError(409, "VERSION_CONFLICT");
    }
    const queued = await scheduleRevisionVerification(ctx.db, userId, subscription.revision);
    return { transitionId: input.transitionId, decision: input.decision, ...queued };
  }),
  "user.binding_review": command("bindings:write", z.strictObject({
    decision: z.enum(["KEEP_HOLD", "APPROVE_VERIFIED_BINDING", "RECHECK_UNCLAIMED_USERNAME"]), reviewId: z.string().regex(/^[A-Za-z0-9._-]{3,100}$/),
  }), async (ctx, input) => {
    const subscription = await lockSubscription(ctx.db, versionTarget(ctx));
    if (!subscription) throw new AppError(404, "NOT_FOUND");
    expectVersion(ctx.expectedVersion, subscription.revision);
    const binding = await ctx.db.panelBinding.findUnique({ where: { subscriptionId: subscription.id } });
    if (!binding?.blockedReason) throw new AppError(409, "BINDING_UNVERIFIED");
    if (input.decision === "RECHECK_UNCLAIMED_USERNAME") {
      if (binding.blockedReason !== "PANEL_IDENTITY_CONFLICT" || binding.remoteUserId !== null || binding.createDispatched) {
        throw new AppError(409, "BINDING_UNVERIFIED");
      }
      await ctx.db.panelBinding.update({ where: { subscriptionId: subscription.id }, data: { blockedReason: null }, select: { subscriptionId: true } });
      const queued = await scheduleRevisionVerification(ctx.db, subscription.userId, subscription.revision);
      return { reviewId: input.reviewId, subscriptionId: subscription.id, decision: input.decision, ...queued };
    }
    if (input.decision !== "KEEP_HOLD") throw new AppError(409, "BINDING_UNVERIFIED");
    return { reviewId: input.reviewId, subscriptionId: subscription.id, decision: input.decision };
  }),
  "order.reconcile": command("finance:reconcile", z.strictObject({ attemptId: id.optional() }), async (ctx, input) => {
    const order = await lockOrder(ctx.db, versionTarget(ctx));
    if (!order) throw new AppError(404, "NOT_FOUND");
    expectVersion(ctx.expectedVersion, order.updatedAt);
    const rows = await ctx.db.payment.findMany({ where: { orderId: order.id, id: input.attemptId, accountId: { not: null } },
      select: { id: true, accountId: true }, orderBy: { id: "asc" }, take: 101 });
    if (!rows.length) throw new AppError(409, "NO_VERIFIED_ATTEMPT");
    if (rows.length > 100) throw new AppError(409, "SPECIFY_ATTEMPT");
    for (const row of rows) {
      await noteCase(ctx.db, { id: row.accountId! }, "MANUAL_RECONCILIATION", `attempt:${row.id}`, "OPERATOR_REQUEST",
        { orderId: order.id, attemptId: row.id }, ctx.now, ctx.commandId);
      await ctx.db.payment.update({ where: { id: row.id }, data: { nextCheckAt: ctx.now } });
    }
    return { scheduledAttempts: rows.length, providerExecution: "GATED" };
  }),
  "payment.case_review": command("finance:reconcile", z.strictObject({
    disposition: z.enum(["INVESTIGATING", "RESOLVED"]),
  }), async (ctx, input) => {
    const root = await ctx.db.paymentCase.findUnique({where:{id:versionTarget(ctx)},select:{objectKey:true}});
    if (root?.objectKey.startsWith("order:")) await lockOrder(ctx.db, root.objectKey.slice(6));
    if (root?.objectKey.startsWith("attempt:")) {
      const attempt = await ctx.db.payment.findUnique({where:{id:root.objectKey.slice(8)}, select:{orderId:true}});
      if (attempt) await lockOrder(ctx.db, attempt.orderId);
    }
    const [row] = await ctx.db.$queryRaw<{ id: string; updatedAt: Date; kind: string }[]>`
      SELECT id, "updatedAt", kind FROM "PaymentCase" WHERE id = ${versionTarget(ctx)} FOR UPDATE`;
    if (!row) throw new AppError(404, "NOT_FOUND");
    expectVersion(ctx.expectedVersion, row.updatedAt);
    if (input.disposition === "RESOLVED" && row.kind !== "MANUAL_RECONCILIATION") throw new AppError(409, "PROVIDER_EVIDENCE_REQUIRED");
    const updatedAt = new Date(Math.max(+await dbNow(ctx.db), +row.updatedAt + 1));
    await ctx.db.$executeRaw`UPDATE "PaymentCase" SET status = ${input.disposition}::"PaymentCaseStatus", "updatedAt" = ${updatedAt},
      history = history || jsonb_build_array(jsonb_build_object('episode', episode, 'status', ${input.disposition}::text, 'at', ${updatedAt.toISOString()}::text,
        'reason', ${ctx.reason}::text, 'actorId', ${ctx.actor.userId}::text)) WHERE id = ${row.id}`;
    return { id: row.id, status: input.disposition, version: updatedAt.toISOString() };
  }),
  "refund.policy": command("finance:policy",z.strictObject({
    enabled:z.boolean(),requests:z.boolean(),full:z.boolean(),partial:z.boolean(),
  }),async (ctx,input)=>{
    if (ctx.actor.role!=="OWNER" || ctx.targetId!=="global") throw new AppError(403,"FORBIDDEN");
    const current=await lockPolicy(ctx.db);
    expectVersion(ctx.expectedVersion,current.version);
    const version=current.version+1;
    await ctx.db.refundPolicy.create({data:{...input,version,commandId:ctx.commandId}});
    return {...input,version};
  }),
  "refund.request": command("finance:refund", z.strictObject({ captureId: id, amountMinor: amount, currency }), async (ctx, input) => {
    const policy=await lockPolicy(ctx.db);
    if (!policy.requests) throw denied();
    const source=await lockSource(ctx.db,input.captureId,versionTarget(ctx));
    const {fact,now,order,payment}=source;
    expectVersion(ctx.expectedVersion,order.updatedAt);
    const remaining=await available(ctx.db,source);
    if (input.currency !== fact.currency || BigInt(input.amountMinor) > remaining) throw new AppError(409, "REFUND_LIMIT");
    const intent = await ctx.db.refundIntent.create({ data: { captureId: fact.id, commandId: ctx.commandId,
      initiatorId: ctx.actor.userId, amountMinor: BigInt(input.amountMinor), currency: input.currency, reason: ctx.reason,
      expiresAt: new Date(+now + 24 * 60 * 60_000), createdAt: now } });
    await ctx.db.refundDecision.create({data:{intentId:intent.id,version:1,state:"REQUESTED",
      policyVersion:policy.version,actor:ctx.actor.userId,commandId:ctx.commandId,
      accountId:fact.accountId,configVersion:payment.configVersion}});
    return {...refundDto(intent),version:1};
  }),
  "refund.approve": command("finance:refund", z.strictObject({ refundId: id }), async (ctx, input) => {
    const policy=await lockPolicy(ctx.db);
    const {row,prior,source}=await refundTarget(ctx,input.refundId);
    if (row.initiatorId===ctx.actor.userId) throw new AppError(409,"SAME_APPROVER");
    if (row.approvedAt || prior.state!=="REQUESTED" || row.expiresAt<=source.now) throw new AppError(409,"ALREADY_DECIDED");
    if (await available(ctx.db,source,row.id)<row.amountMinor) throw new AppError(409,"REFUND_LIMIT");
    const updated=await ctx.db.refundIntent.update({where:{id:row.id,approvedAt:null},
      data:{approvedBy:ctx.actor.userId,approvedAt:source.now}});
    const decision=await decide(ctx.db,prior,"APPROVED",ctx.actor.userId,{commandId:ctx.commandId,policyVersion:policy.version});
    return {...refundDto(updated),version:decision.version};
  }),
  "refund.control":command("finance:refund",z.strictObject({
    refundId:id,version:z.int().positive(),action:z.enum(["CANCEL","RESUME","PAUSE"]),
  }),async(ctx,input)=>{
    const policy=await lockPolicy(ctx.db);
    const {row,prior,source}=await refundTarget(ctx,input.refundId);
    expectVersion(String(input.version),prior.version);
    if (!["REQUESTED","APPROVED","PAUSED"].includes(prior.state)) throw denied();
    if (input.action==="RESUME" && (prior.state!=="PAUSED" || row.approvedBy!==ctx.actor.userId ||
        !policy.enabled || row.expiresAt<=source.now || await available(ctx.db,source,row.id)<row.amountMinor)) throw denied();
    if (input.action==="PAUSE" && prior.state!=="APPROVED") throw denied();
    const state=input.action==="CANCEL"?"CANCELLED":input.action==="PAUSE"?"PAUSED":"APPROVED";
    const decision=await decide(ctx.db,prior,state,ctx.actor.userId,{commandId:ctx.commandId,policyVersion:policy.version});
    return {refundId:row.id,state,version:decision.version};
  }),
  "subscription.compensate": command("subscription:adjust", z.strictObject({
    incidentId: z.string().regex(/^[A-Za-z0-9._-]{3,100}$/), affectedPeriodId: id,
    durationSeconds: z.number().int().min(60).max(86_400 * 30),
  }), async (ctx, input) => {
    return appendCompensation(ctx.db, versionTarget(ctx), ctx.expectedVersion, ctx.reason, input);
  }),
  "user.notice.send": command("users:write", z.strictObject({ title: supportText.max(120), body: supportText }), async (ctx, input) => {
    const user = await lockIdentityOwner(ctx.db, versionTarget(ctx));
    if (!user || user.role !== "USER") throw new AppError(404, "NOT_FOUND");
    expectVersion(ctx.expectedVersion, user.updatedAt);
    const notice = await ctx.db.customerNotice.create({ data: { userId: user.id, ...input }, select: { id: true } });
    return { id: notice.id, userId: user.id, kind: "SERVICE" };
  }),
  "user.sessions.revoke": command("users:write", empty, ctx => revokeAccess(ctx, "sessions")),
  "user.session.revoke": command("users:write", z.strictObject({ sessionId: id }), (ctx, input) => revokeAccess(ctx, input)),
  "user.passkeys.revoke": command("users:write", empty, ctx => revokeAccess(ctx, "keys")),
  "user.passkey.revoke": command("users:write", z.strictObject({ keyId: id }), (ctx, input) => revokeAccess(ctx, input)),
  "user.subscription_link_policy": command("access:write", z.strictObject({
    policy: z.enum(["INHERIT", "ALLOW", "DENY"]),
  }), async (ctx, input) => {
    const user = await lockIdentityOwner(ctx.db, versionTarget(ctx));
    if (!user || user.role !== "USER") throw new AppError(404, "NOT_FOUND");
    expectVersion(ctx.expectedVersion, user.updatedAt);
    const updated = await ctx.db.user.update({
      where: { id: user.id }, data: { subscriptionLinkPolicy: input.policy,
        updatedAt: new Date(Math.max(+ctx.now, +user.updatedAt + 1)) },
    });
    return { id: user.id, previous: user.subscriptionLinkPolicy, policy: updated.subscriptionLinkPolicy,
      version: updated.updatedAt.toISOString() };
  }),
  "settings.subscription_link_policy": command("settings:write", z.strictObject({ allowed: z.boolean() }), async (ctx, input) => {
    if (ctx.targetId !== "default") throw new AppError(400, "INVALID_TARGET");
    const id = "default";
    const old = await ctx.db.adminOperationalSettings.findUnique({ where: { id } });
    expectVersion(ctx.expectedVersion, old?.version ?? 0);
    const current = await ctx.db.adminOperationalSettings.upsert({ where: { id },
      create: { id, version: 1, subscriptionLinkAllowed: input.allowed },
      update: { version: { increment: 1 }, subscriptionLinkAllowed: input.allowed },
    });
    return { previous: old?.subscriptionLinkAllowed ?? true, allowed: current.subscriptionLinkAllowed, version: current.version };
  }),
  "settings.account_policy": command("registration:policy", z.strictObject({
    ...activationRules.shape, ...identityRules.shape,
  }), async (ctx, { mode, email, telegram, google, ...rules }) => {
    const input = { activationRules: { mode, email, telegram, google }, identityRules: rules };
    if (ctx.actor.role !== "OWNER") throw new AppError(403, "FORBIDDEN");
    if (ctx.targetId !== "default") throw new AppError(400, "INVALID_TARGET");
    await lockRegistrationPolicyChange(ctx.db);
    checkActivationReason(ctx.reason);
    const previous = await ctx.db.adminOperationalSettings.findUnique({ where: { id: "default" },
      select: { version: true, activationRules: true, identityRules: true } });
    expectVersion(ctx.expectedVersion, previous?.version ?? 0);
    const old = { activationRules: previous?.activationRules ?? initialActivation, identityRules: previous?.identityRules ?? initialIdentity };
    const current = await ctx.db.adminOperationalSettings.upsert({ where: { id: "default" },
      create: { id: "default", version: 1, ...input }, update: { version: { increment: 1 }, ...input },
      select: { version: true, activationRules: true, identityRules: true } });
    const prior = identityRules.parse(old.identityRules);
    if (identityRules.keyof().options.some(key => prior[key] && !input.identityRules[key])) await retireIntents(ctx.db);
    return { previous: old, ...current };
  }),
  "user.identity_limits": command("registration:policy", z.strictObject({
    ...identityRules.shape,
  }), async (ctx, input) => {
    if (ctx.actor.role !== "OWNER") throw new AppError(403, "FORBIDDEN");
    checkActivationReason(ctx.reason);
    const userId = versionTarget(ctx);
    await lockRegistrationPolicyChange(ctx.db);
    if (!await ctx.db.user.findFirst({ where: { id: userId, role: "USER" }, select: { id: true } }))
      throw new AppError(404, "NOT_FOUND");
    const previous = await ctx.db.customerIdentityLimit.findUnique({ where: { userId } });
    expectVersion(ctx.expectedVersion, previous?.version ?? 0);
    const denied = identityRules.keyof().options.filter(key => input[key]).sort();
    const current = await ctx.db.customerIdentityLimit.upsert({ where: { userId },
      create: { userId, version: 1, denied }, update: { denied, version: { increment: 1 } } });
    if (denied.some(key => !previous?.denied.includes(key))) await retireIntents(ctx.db, userId);
    return { previous: previous?.denied ?? [], ...current };
  }),
  "settings.registration_activation": command("registration:policy", z.strictObject({
    allowActivationWithoutReference: z.boolean(),
  }), async (ctx, input) => {
    if (ctx.actor.role !== "OWNER") throw new AppError(403, "FORBIDDEN");
    if (ctx.targetId !== "default") throw new AppError(400, "INVALID_TARGET");
    await lockRegistrationPolicyChange(ctx.db);
    checkActivationReason(ctx.reason);
    const previous = await activationPolicy(ctx.db);
    expectVersion(ctx.expectedVersion, previous.version);
    const current = await ctx.db.adminOperationalSettings.upsert({ where: { id: "default" },
      create: { id: "default", version: 1, ...input }, update: { version: { increment: 1 }, ...input },
      select: { version: true, allowActivationWithoutReference: true },
    });
    return { previous, ...current };
  }),
  "settings.registration": command("settings:write", z.strictObject({
    registrationEnabled: z.boolean(), emailRegistrationEnabled: z.boolean(),
    googleRegistrationEnabled: z.boolean(), telegramRegistrationEnabled: z.boolean(),
  }), async (ctx, input) => {
    if (ctx.targetId !== "default") throw new AppError(400, "INVALID_TARGET");
    await lockRegistrationPolicyChange(ctx.db);
    const id = "default";
    const previous = await ctx.db.adminOperationalSettings.findUnique({ where: { id } });
    expectVersion(ctx.expectedVersion, previous?.version ?? 0);
    const current = await ctx.db.adminOperationalSettings.upsert({ where: { id },
      create: { id, version: 1, ...input }, update: { version: { increment: 1 }, ...input } });
    return { previous: registrationSettings(previous), ...registrationSettings(current), version: current.version };
  }),
  "settings.update": command("settings:write", z.strictObject({
    fulfillmentLagWarnSeconds: z.number().int().min(30).max(86_400),
    paymentLagWarnSeconds: z.number().int().min(30).max(86_400),
  }), async (ctx, input) => {
    const old = await ctx.db.adminOperationalSettings.findUnique({ where: { id: "default" } });
    expectVersion(ctx.expectedVersion, old?.version ?? 0);
    if (ctx.targetId !== "default") throw new AppError(400, "INVALID_TARGET");
    return ctx.db.adminOperationalSettings.upsert({ where: { id: "default" }, omit: { legacyAdoption: true, activationRules: true, identityRules: true },
      create: { id: "default", version: 1, ...input }, update: { version: { increment: 1 }, ...input } }) as Promise<Prisma.InputJsonObject>;
  }),
};


export function panelAccessCommands(panel?: AssignmentPanel) {
  async function customer(ctx: CommandContext) {
    const user = await lockIdentityOwner(ctx.db, versionTarget(ctx));
    if (!user || user.role !== "USER") throw new AppError(404, "NOT_FOUND");
    expectVersion(ctx.expectedVersion, user.updatedAt);
    return user;
  }
  return {
    "settings.commercial_creation": command("commercial:write", z.union([
      z.strictObject({ enabled: z.literal(false) }),
      z.strictObject({ enabled: z.literal(true), instance: z.string().min(1), origin: z.url(), squad: z.uuid(), accepted: z.literal(true) }),
    ]), async (ctx, input) => {
      if (ctx.actor.role !== "OWNER") throw new AppError(403, "FORBIDDEN");
      const id = "default";
      if (ctx.targetId !== id) throw new AppError(400, "INVALID_TARGET");
      const old = await ctx.db.adminOperationalSettings.findUnique({ where: { id } });
      expectVersion(ctx.expectedVersion, old?.version ?? 0);
      if (input.enabled && (!panel?.searchVisibleContacts || !panel.accessWrites || !panel.updateContacts ||
          panel.origin !== input.origin || panel.instance !== input.instance ||
          panel.allowedSquads?.length !== 1 || panel.allowedSquads[0] !== input.squad))
        throw new AppError(409, "PANEL_UNAVAILABLE");
      const version = (old?.version ?? 0) + 1;
      const commercialCreation = { ...input, version, commandId: ctx.commandId };
      await ctx.db.adminOperationalSettings.upsert({ where: { id }, create: { id, version, commercialCreation },
        update: { version, commercialCreation } });
      return { version, previous: old?.commercialCreation ?? null, scope: input };
    }),
    "settings.legacy_adoption": command("adoption:write", z.union([
      contactSettings,
      z.strictObject({ enabled: z.literal(false) }),
      adoptionScope.extend({ enabled: z.literal(true), squads: z.string().min(1).max(4096) }),
    ]), async (ctx, input) => {
      if (ctx.actor.role !== "OWNER") throw new AppError(403, "FORBIDDEN");
      const id = "default";
      if (ctx.targetId !== id) throw new AppError(400, "INVALID_TARGET");
      const old = await ctx.db.adminOperationalSettings.findUnique({ where: { id } });
      expectVersion(ctx.expectedVersion, old?.version ?? 0);
      const version = (old?.version ?? 0) + 1;
      if ("mode" in input) {
        if (input.mode !== "OFF" && (!panel?.searchVisibleContacts || input.instance !== panel.instance || input.origin !== panel.origin))
          throw new AppError(409, "PANEL_UNAVAILABLE");
        const legacyAdoption = { ...input, version, since: ctx.now.toISOString(), commandId: ctx.commandId };
        await ctx.db.adminOperationalSettings.upsert({ where: { id },
          create: { id, version, legacyAdoption }, update: { version, legacyAdoption } });
        return { version, previous: old?.legacyAdoption ?? null, scope: input };
      }
      const squads = input.enabled ? adoptionScope.shape.squads.parse(input.squads.split(",").map(id => id.trim().toLowerCase())) : [];
      if (input.enabled && (!panel?.openIdentitySearch || panel.origin !== input.origin || panel.instance !== input.instance ||
          !squads.every(uuid => panel.allowedSquads?.includes(uuid)))) throw new AppError(409, "PANEL_UNAVAILABLE");
      const legacyAdoption = input.enabled ? { instance: input.instance, origin: input.origin,
        squads: [...new Set(squads)].sort(), version, since: ctx.now.toISOString(), commandId: ctx.commandId } : Prisma.DbNull;
      await ctx.db.adminOperationalSettings.upsert({ where: { id },
        create: { id, version, legacyAdoption }, update: { version, legacyAdoption } });
      return { version, enabled: input.enabled, previous: old?.legacyAdoption ?? null,
        scope: input.enabled ? input : null };
    }),
    "subscription.initial": initialGrant(panel),
    "job.managed_create": managedCreate(panel),
    "subscription.change": command("subscription:adjust", z.discriminatedUnion("kind", [
      z.strictObject({ kind: z.literal("EXTEND"), expiresAt: z.iso.datetime() }),
      z.strictObject({ kind: z.literal("SHORTEN"), expiresAt: z.iso.datetime() }),
      z.strictObject({ kind: z.literal("DEVICES"), deviceLimit: z.number().int().nonnegative().max(2147483647).nullable() }),
    ]), async (ctx, input) => {
      if (!panel?.accessWrites) throw new AppError(503, "PANEL_ACCESS_WRITES_DISABLED");
      await lockTerm(ctx.db, versionTarget(ctx));
      const subscription = await lockSubscription(ctx.db, versionTarget(ctx));
      if (!subscription || subscription.legacyUnverified) throw new AppError(409, "SUBSCRIPTION_NOT_EDITABLE");
      expectVersion(ctx.expectedVersion, subscription.revision);
      const now = await dbNow(ctx.db);
      const tail = await periodTail(ctx.db, subscription.id);
      const binding = await ctx.db.panelBinding.findUnique({ where: { subscriptionId: subscription.id }, select: { remoteUserId: true, panelInstance: true, origin: true } });
      if (!binding?.remoteUserId || binding.panelInstance !== panel.instance || binding.origin !== panel.origin) throw new AppError(409, "SUBSCRIPTION_NOT_EDITABLE");
      let appliedExpiry: Date | undefined;
      if (input.kind === "DEVICES") {
        await ctx.db.subscription.update({ where: { id: subscription.id }, data: { adminDeviceLimit: input.deviceLimit, adminDeviceLimitInherited: input.deviceLimit === null } });
        subscription.adminDeviceLimit = input.deviceLimit;
        subscription.adminDeviceLimitInherited = input.deviceLimit === null;
      } else {
        const expiresAt = new Date(Math.max(+now, +new Date(input.expiresAt)));
        appliedExpiry = expiresAt;
        const startAt = new Date(Math.max(+now, +(tail.endAt ?? now)));
        if (input.kind === "SHORTEN") {
          if (!tail.endAt || expiresAt >= tail.endAt) throw new AppError(409, "INVALID_SUBSCRIPTION_TERM");
          if (termType(tail.endAt) === "UNLIMITED") {
            const paid = await ctx.db.periodGrant.findMany({ where: { subscriptionId: subscription.id,
              orderId: { not: null }, endAt: { gt: expiresAt } }, include: { adjustment: true } });
            if (paid.some(grant => periodEnd(grant) > grant.startAt && periodEnd(grant) > expiresAt))
              throw new AppError(409, "PAID_TERM_PROTECTED");
          }
          subscription.adminShortenRevision = subscription.revision + 1;
          subscription.adminShortenAt = expiresAt;
          await ctx.db.subscription.update({ where: { id: subscription.id }, data: { adminShortenRevision: subscription.adminShortenRevision, adminShortenAt: expiresAt } });
          await ctx.db.periodGrant.updateMany({
            where: { subscriptionId: subscription.id, endAt: { gt: expiresAt }, OR: [{ adminEndAt: null }, { adminEndAt: { gt: expiresAt } }] },
            data: { adminEndAt: expiresAt },
          });
        } else {
          if (expiresAt <= startAt) throw new AppError(409, "INVALID_SUBSCRIPTION_TERM");
          const basis = await ctx.db.periodGrant.findFirst({ where: { subscriptionId: subscription.id }, orderBy: { serial: "desc" } });
          if (!basis) throw new AppError(409, "SUBSCRIPTION_NOT_EDITABLE");
          await ctx.db.periodGrant.create({ data: {
            subscriptionId: subscription.id, serial: tail.serial + 1, startAt, endAt: expiresAt,
            // Extend the underlying grant. Overrides remain independent of period provenance.
            deviceLimit: basis.deviceLimit, calendarVersion: 1, createdAt: now, adminCommandId: ctx.commandId,
          } });
        }
      }
      const assignment = await projectAssignment(ctx.db, subscription, now, "ADMIN_" + input.kind, true);
      return { revision: assignment.revision, kind: input.kind, previousEndAt: tail.endAt?.toISOString() ?? null,
        ...(input.kind === "DEVICES" ? { deviceLimit: input.deviceLimit } : { expiresAt: appliedExpiry!.toISOString() }) };
    }),
    "user.panel_access.request": command("access:write", panelAccessInput, async (ctx, input) => {
      const user = await customer(ctx);
      const action = await enqueuePanelAccess(ctx.db, user.id, ctx.commandId, input, false, panel);
      return { actionId: action.id, kind: action.kind, status: action.status };
    }),
    "user.panel_access.recheck": command("access:write", z.strictObject({ actionId: id }), async (ctx, input) => {
      if (!panel?.accessWrites) throw new AppError(503, "PANEL_ACCESS_WRITES_DISABLED");
      const user = await customer(ctx);
      await recheckPanelAccess(ctx.db, user.id, input.actionId, ctx.now);
      return { actionId: input.actionId, status: "DISPATCHED" };
    }),
    "user.panel_access.reset_budget": command("access:write", empty, async ctx => {
      const user = await customer(ctx);
      const { updatedAt } = await ctx.db.user.update({ where: { id: user.id }, data: {
        panelRotationUses: 0, updatedAt: new Date(Math.max(+ctx.now, +user.updatedAt + 1)),
      } });
      return { previous: user.panelRotationUses, remaining: 2, version: updatedAt.toISOString() };
    }),
  };
}

import { POLL_INTERVAL_MS } from "./fulfillment.constants";
import { commercialAuthority, requirePayment, type CommercialReceipt } from "./commercial-authority";
import { lockEntitlementAccount } from "../payments/store";
import { canUseAccount } from "../subscriptions/allocation";
import { effectiveLimit } from "../subscriptions/device-policy";
import { currentInitialAuthority, initialReason, managedConsent } from "./initial-authority";
import { lockStaffWrites } from "../admin/auth/write-lock";
import type { UsernameAbsence } from "../remnawave/remnawave.assignment";
import { lockTerm } from "../subscriptions/term";
import { bindingIdentityMatches, type Transition } from "./legacy-binding";
import { wakeWorker } from "../../lib/wake";
import { AppError } from "../../lib/errors";
import { type DesiredAssignment, type JobStatus, type PanelBinding, Prisma } from "@prisma/client";
import { dbNow } from "../commerce/offers";
import { confirmedPanelContacts } from "./panel-contacts";
import { knownPanelProfile } from "./panel-discovery";
import type { PanelContacts } from "../remnawave/remnawave.client";
import type { AssignmentPanel, PanelUser } from "../remnawave/remnawave.assignment";
import { auditDecision, periodEnd, periodTail, projectAssignment, lockSubscription, subscriptionTransaction, type Db } from "../subscriptions/store";
import { acquireLease, RevisionReview, LeaseLost, leaseOwnership, type OwnedLease } from "./fulfillment.queue";

export type RevisionJob = OwnedLease & {
  assignmentId: string; subscriptionId: string; revision: number; attempts: number; verificationEpoch: number;
};

export class Superseded extends Error {}
export { RevisionReview };
export class LeaseWindowTooShort extends Error {}

const markRevisionWriter = (db: Db) => db.$queryRaw`SELECT set_config('vpnshop.fulfillment_writer', 'revision-v3', true)`;
export const revisionWriteLimit = 6;
export const driftIntervalMs = 60_000;

export async function claimRevision(owner: string, leaseMs: number, waitForSquadProfile = false) {
  return subscriptionTransaction(async db => {
    const [row] = await db.$queryRaw<Omit<RevisionJob, "owner" | "generation">[]>`
      SELECT j.id, j."assignmentId", j.attempts, j."verificationEpoch", a.revision,
             s.id AS "subscriptionId", s."userId"
      FROM "FulfillmentJob" j JOIN "DesiredAssignment" a ON a.id = j."assignmentId"
      JOIN "Subscription" s ON s.id = a."subscriptionId" AND s.revision = a.revision
      LEFT JOIN "FulfillmentLease" l ON l."userId" = s."userId"
      WHERE NOT s."legacyUnverified"
        AND (NOT ${waitForSquadProfile} OR NOT a.enabled OR s."adoptedProfile" OR cardinality(a."internalSquads") > 0
          OR EXISTS (SELECT 1 FROM "PanelBinding" b WHERE b."subscriptionId" = s.id
            AND b."remoteUserId" IS NOT NULL AND b."confirmedRevision" IS NOT NULL))
        AND (l."jobId" IS NULL OR l."expiresAt" <= clock_timestamp())
        AND (j.status = 'RUNNING' OR (j.status IN ('PENDING','CONFIRMED','VERIFY_PENDING','RETRY_WAIT')
          AND j."nextAttemptAt" <= (statement_timestamp() AT TIME ZONE 'UTC')
          AND j."nextAttemptAt" <= (clock_timestamp() AT TIME ZONE 'UTC')))
      ORDER BY j."nextAttemptAt", j.id LIMIT 1 FOR UPDATE OF s, j SKIP LOCKED`;
    if (!row) return null;
    const lease = await acquireLease(db, row.userId, row.id, owner, leaseMs, true);
    if (!lease) return null;
    await markRevisionWriter(db);
    await db.$executeRaw`UPDATE "FulfillmentJob" j SET status = 'SUPERSEDED', "lockedAt" = NULL
      FROM "DesiredAssignment" a WHERE a.id = j."assignmentId" AND a."subscriptionId" = ${row.subscriptionId}
        AND a.revision < ${row.revision} AND j.status <> 'SUPERSEDED'`;
    const now = await dbNow(db);
    await db.fulfillmentJob.update({ where: { id: row.id }, data: {
      status: "RUNNING", attempts: { increment: 1 }, lockedAt: now,
    } });
    return { ...row, attempts: row.attempts + 1, owner, generation: lease.generation };
  });
}

export function guardedRevision<T>(job: RevisionJob, budgetMs: number,
  operation: (db: Db, desired: DesiredAssignment, now: Date, importedExtension: boolean, inactiveCutoff: Date | null, adopted: boolean, paid: boolean) => Promise<T>,
  lockProfileOwner = false, initial = false, dispatch = false) {
  return subscriptionTransaction(async db => {
    // Same order and restricted-role owner lock as panel adoption, before subscription/lease.
    if (initial) await lockStaffWrites(db);
    if (dispatch) {
      // Same payment-account -> term -> subscription order as allocation and reversal.
      const [account] = await db.$queryRaw<{ accountId: string }[]>`
        SELECT t."accountId" FROM "DesiredAssignment" d JOIN "PeriodGrant" g ON g.id=d."grantId"
        JOIN "OrderAllocation" a ON a.id=g."allocationId" JOIN "PaymentTransaction" t ON t.id=a."captureId"
        WHERE d.id=${job.assignmentId}`;
      if (account) await lockEntitlementAccount(db, account.accountId);
    }
    if (initial) {
      await lockTerm(db, job.userId);
    }
    if (lockProfileOwner) {
      const [owner] = await db.$queryRaw<{ eligible: boolean }[]>`SELECT mzt_lock_panel_profile_owner(${job.userId}) AS eligible`;
      if (!owner?.eligible) throw new RevisionReview("PANEL_IDENTITY_UNVERIFIED");
    }
    const subscription = await lockSubscription(db, job.userId);
    const [lease] = await db.$queryRaw<{ enough: boolean }[]>`
      SELECT "expiresAt" > clock_timestamp() + ${budgetMs} * interval '1 millisecond' AS enough
      FROM "FulfillmentLease" WHERE ${leaseOwnership(job)} FOR UPDATE`;
    if (!lease) throw new LeaseLost();
    if (!lease.enough) throw new LeaseWindowTooShort();
    if (subscription?.id !== job.subscriptionId || subscription.revision !== job.revision ||
        subscription.legacyUnverified) throw new Superseded();
    const allocation = { include: { capture: { include: { account: true } } } } as const;
    const desired = await db.desiredAssignment.findUniqueOrThrow({ where: { id: job.assignmentId },
      include: { grant: { include: { adjustment: true, allocation, basis: { include: { allocation } } } } },
    });
    const now = await dbNow(db);
    if (subscription.nextBoundaryAt && subscription.nextBoundaryAt <= now) throw new Superseded();
    const importedExtension = !!desired.grant?.panelObservationId;
    if (desired.enabled) {
      if (!desired.expiresAt || desired.expiresAt.getTime() <= now.getTime() + budgetMs ||
          await db.serviceHold.findFirst({ where: { subscriptionId: subscription.id, releasedAt: null } })) {
        throw new Superseded();
      }
      const grant = desired.grant;
      const emptyVerifiedScope = desired.internalSquads.length === 0 && !subscription.adoptedProfile &&
        !!await db.panelBinding.findFirst({ where: { subscriptionId: subscription.id, remoteUserId: { not: null }, confirmedRevision: { not: null } }, select: { subscriptionId: true } });
      const source = grant?.allocation ?? (grant?.incidentId && grant.basis?.subscriptionId === subscription.id
        ? grant.basis.allocation : null);
      if (!grant || (!importedExtension && !grant.adminCommandId && (!source || !canUseAccount(source.capture.account))) ||
          grant.subscriptionId !== subscription.id || effectiveLimit(subscription, grant.deviceLimit) !== desired.deviceLimit ||
          grant.startAt > now ||
          (periodEnd(grant).getTime() !== desired.expiresAt.getTime() &&
            (!["ADMIN_EXTEND", "ADMIN_SHORTEN", "PANEL_PROFILE_RESOLVED"].includes(desired.reason) ||
             +periodEnd(grant) !== +(desired.nextBoundaryAt ?? 0) || +desired.expiresAt < +periodEnd(grant))) ||
          (!subscription.adoptedProfile && desired.internalSquads.length === 0 && !emptyVerifiedScope)) {
        throw new RevisionReview("STAGING_TARGET_UNAPPROVED");
      }
    }
    const inactiveCutoff = !desired.enabled && desired.reason === "ADMIN_SHORTEN" ? subscription.adminShortenAt : null;
    const paid = !!desired.grant?.allocation;
    if (dispatch && paid && desired.enabled) await requirePayment(db, desired.id, job.userId);
    return operation(db, desired, now, importedExtension, inactiveCutoff, subscription.adoptedProfile, paid);
  });
}

export function markDispatch(job: RevisionJob, budgetMs: number, changes?:
  { contact: Transition | null } | { disabledByShop: false } | { firstCreate: PanelBinding; contacts: PanelContacts; panel: AssignmentPanel; initial?: boolean; managed?: boolean; commercial?: CommercialReceipt; absence?: UsernameAbsence },
  legacy?: { binding: PanelBinding; panel: AssignmentPanel; observed: PanelUser | null | undefined }) {
  const initial = !!(changes && "firstCreate" in changes && changes.initial);
  const commercial = changes && "firstCreate" in changes ? changes.commercial : undefined;
  return guardedRevision(job, budgetMs, async (db, desired, now, _extension, _cutoff, _adopted, paid) => {
    if (legacy && (!legacy.observed || !await bindingIdentityMatches(db, job.userId, legacy.panel, legacy.binding, legacy.observed)))
      throw new RevisionReview("PANEL_IDENTITY_CONFLICT");
    await markRevisionWriter(db);
    const reserved = await db.fulfillmentJob.updateMany({
      where: { id: job.id, status: "RUNNING", writes: { lt: revisionWriteLimit },
        ...(changes && "firstCreate" in changes && (initial || commercial || changes.managed) && { verificationEpoch: job.verificationEpoch, writes: 0 }) }, data: { writes: { increment: 1 } },
    });
    if (reserved.count !== 1) throw new RevisionReview("WRITE_BUDGET_EXHAUSTED");
    if (changes && "firstCreate" in changes) {
      const { firstCreate: binding, contacts, panel } = changes;
      const current = await confirmedPanelContacts(db, job.userId, "first-create");
      if (paid !== !!commercial) throw new RevisionReview("COMMERCIAL_POLICY_REQUIRED");
      if (commercial) {
        const fresh = await commercialAuthority(db, panel, job.userId, desired, current);
        if (fresh.commandId !== commercial.commandId || fresh.assignmentId !== commercial.assignmentId ||
            fresh.fingerprint !== commercial.fingerprint) throw new RevisionReview("COMMERCIAL_POLICY_REQUIRED");
      }
      const missing = !current.email && !current.telegramId;
      let validUntil: Date | undefined;
      if (desired.reason === initialReason) {
        const approval = initial && await currentInitialAuthority(db, job.userId, desired, now, panel);
        if (!approval || !panel.contractCurrent?.() || missing !== approval.manual ||
            (job.verificationEpoch > 0) !== !!changes.managed) throw new RevisionReview("PANEL_IDENTITY_UNVERIFIED");
        validUntil = approval.validUntil;
        const proof = changes.absence;
        if (changes.managed) {
          const until = await managedConsent(db, job.id, job.verificationEpoch, job.userId, desired, binding, panel, now, approval);
          if (!until || !panel.openIdentitySearch)
            throw new RevisionReview("PANEL_IDENTITY_UNVERIFIED");
          validUntil = until;
        } else if (missing && (proof?.scope !== "exact-username" || proof.username !== binding.username ||
            proof.instance !== panel.instance || proof.origin !== panel.origin))
          throw new RevisionReview("PANEL_LOOKUP_INCOMPLETE");
      } else if (changes.managed || missing || initial || (desired.revision > 1 && await db.periodGrant.findFirst({
        where: { subscriptionId: job.subscriptionId, serial: 1, initialAuthority: { not: Prisma.DbNull } }, select: { id: true },
      }))) throw new RevisionReview("PANEL_IDENTITY_UNVERIFIED");
      if (current.email !== contacts.email || current.telegramId !== contacts.telegramId)
        throw new RevisionReview("PANEL_IDENTITY_UNVERIFIED");
      if (await knownPanelProfile(db, panel, job.userId, initial)) throw new RevisionReview("PANEL_EXISTING_PROFILE_REVIEW");
      if (validUntil || commercial) {
        const [fresh] = await db.$queryRaw<{ ok: boolean; authorized: boolean }[]>`
          SELECT "expiresAt" > clock_timestamp() + ${budgetMs} * interval '1 millisecond' AS ok,
            (${validUntil ?? null}::timestamp IS NULL OR ${validUntil ?? null}::timestamp > (clock_timestamp() AT TIME ZONE 'UTC') + ${budgetMs} * interval '1 millisecond') AS authorized
          FROM "FulfillmentLease" WHERE ${leaseOwnership(job)}`;
        if (!fresh?.ok) throw new LeaseWindowTooShort();
        if (!fresh.authorized) throw new RevisionReview("PANEL_IDENTITY_UNVERIFIED");
        if (!panel.contractCurrent?.()) throw new RevisionReview("PANEL_LOOKUP_INCOMPLETE");
      }
      const claimed = await db.panelBinding.updateMany({ where: {
        subscriptionId: job.subscriptionId, panelInstance: panel.instance, origin: panel.origin,
        username: binding.username, marker: binding.marker, remoteUserId: null, blockedReason: null, createDispatched: false,
      }, data: { createDispatched: true, ...(commercial && { commercialReservation: commercial }) } });
      if (claimed.count !== 1) throw new RevisionReview("PANEL_BINDING_CHANGED");
    } else if (changes && "contact" in changes) {
      const plan = changes.contact;
      const current = await db.panelBinding.findUniqueOrThrow({ where: { subscriptionId: job.subscriptionId } });
      if (JSON.stringify(current.contactTransition ?? null) !== JSON.stringify(plan)) throw new RevisionReview("PANEL_CONTACT_CONFLICT");
      if (plan) {
        if (plan.status !== "PENDING") throw new RevisionReview("PANEL_CONTACT_CONFLICT");
        await db.panelBinding.update({ where: { subscriptionId: job.subscriptionId },
          data: { contactTransition: { ...plan, status: "DISPATCHED" } } });
      }
    } else if (changes) {
      await db.panelBinding.update({ where: { subscriptionId: job.subscriptionId }, data: changes });
    }
  }, !!legacy || (!!changes && ("firstCreate" in changes || "contact" in changes)), initial || !!commercial, true);
}

type Outcome = { readOnlyMatch?: boolean; legacyBinding?: PanelBinding; status: JobStatus; code: string; delayMs: number; observed?: PanelUser | null;
  observedAt?: Date; importExtension?: boolean; importExpired?: boolean; bindingPatch?: Prisma.PanelBindingUpdateInput };

export async function settleRevision(job: RevisionJob, panelInstance: string, result: Outcome) {
  return subscriptionTransaction(async db => {
    if (result.importExtension || result.importExpired) await lockTerm(db, job.userId);
    if (result.legacyBinding && (result.importExtension || result.importExpired)) {
      const [owner] = await db.$queryRaw<{ eligible: boolean }[]>`SELECT mzt_lock_panel_profile_owner(${job.userId}) AS eligible`;
      if (!owner?.eligible || !result.observed || !await bindingIdentityMatches(db, job.userId,
        { instance: panelInstance, origin: result.legacyBinding.origin }, result.legacyBinding, result.observed))
        throw new RevisionReview("PANEL_IDENTITY_CONFLICT");
    }
    const subscription = await lockSubscription(db, job.userId);
    const released = await db.$executeRaw`UPDATE "FulfillmentLease" SET "jobId" = NULL, owner = NULL, "expiresAt" = NULL
      WHERE ${leaseOwnership(job)}`;
    if (!released) return false;
    const now = await dbNow(db);
    const stale = subscription?.revision !== job.revision || subscription.id !== job.subscriptionId;
    const row = await db.fulfillmentJob.findUniqueOrThrow({ where: { id: job.id } });
    const requested = row.verificationEpoch !== job.verificationEpoch;
    const refreshed = requested && result.status !== "NEEDS_REVIEW";
    const superseded = stale || result.status === "SUPERSEDED" ||
      (subscription?.nextBoundaryAt && subscription.nextBoundaryAt <= now);
    // If the boundary passed without projection, retry this revision only after refresh.
    const status = stale ? "SUPERSEDED" : superseded || refreshed ? "VERIFY_PENDING" : result.status;
    await markRevisionWriter(db);
    await db.fulfillmentJob.update({ where: { id: job.id }, data: {
      status, nextAttemptAt: new Date(now.getTime() + (refreshed ? 0 : result.delayMs)),
      lastError: status === "CONFIRMED" ? null : superseded ? "REVISION_CHANGED" : refreshed ? "LATE_WRITE_RECHECK" : result.code,
      lockedAt: null, ...(status === "CONFIRMED" && { attempts: 0, completedAt: now }),
    } });
    // A distant drift check cannot become due before the next fallback scan.
    // New projections below publish their own transactional hints.
    const drift = row.completedAt !== null && row.lastError === null && job.attempts === 1 &&
      status === "CONFIRMED" && result.readOnlyMatch &&
      result.delayMs > POLL_INTERVAL_MS;
    if (!drift) await wakeWorker(db);
    if (superseded) return false;
    if (result.observed !== undefined) {
      const user = result.observed;
      const evidence = await db.panelObservation.create({ data: {
        assignmentId: job.assignmentId, panelInstance, revision: job.revision, owner: job.owner, generation: job.generation,
        remoteUserId: user ? BigInt(user.id) : null, status: user?.status, expiresAt: user?.expiresAt,
        deviceLimit: user?.deviceLimit, squads: user?.squads ?? [], comparison: result.code,
        observedAt: result.observedAt ?? now, receivedAt: now,
      } });
      if (status === "CONFIRMED" && subscription && user?.status === "ACTIVE") {
        const current = await db.desiredAssignment.findUniqueOrThrow({ where: { id: job.assignmentId },
          select: { enabled: true, internalSquads: true } });
        if (current.enabled && [...current.internalSquads].sort().join() !== [...user.squads].sort().join()) {
          if (subscription.adoptedProfile) {
            await db.subscription.update({ where: { id: subscription.id }, data: { adoptedSquads: user.squads } });
            subscription.adoptedSquads = user.squads;
          }
          // Finish confirmation of the read revision (including enable provenance), then
          // project the observed groups. The new revision must be independently verified.
          await db.panelBinding.updateMany({ where: { subscriptionId: job.subscriptionId, panelInstance },
            data: { ...result.bindingPatch, confirmedRevision: job.revision, confirmedAt: now } });
          await projectAssignment(db, subscription, now, "PANEL_SQUADS_OBSERVED", false, user.squads);
          return true;
        }
      }
      if (status === "CONFIRMED" && (result.importExtension || result.importExpired) && user?.status === "ACTIVE") {
        const tail = await periodTail(db, job.subscriptionId);
        const startAt = new Date(Math.max(+now, +(tail.endAt ?? now)));
        if (user.expiresAt > startAt && (!result.importExpired || (tail.endAt && tail.endAt <= now))) {
          const period = await db.periodGrant.create({ data: {
            subscriptionId: job.subscriptionId, serial: tail.serial + 1, startAt,
            endAt: user.expiresAt, createdAt: now, deviceLimit: user.deviceLimit, calendarVersion: 1, panelObservationId: evidence.id,
          } });
          await auditDecision(db, job.subscriptionId, "subscription.panel_extension_imported", { periodId: period.id, observationId: evidence.id });
          if (result.importExpired) {
            await projectAssignment(db, subscription!, now, "PANEL_EXPIRED_EXTENSION_IMPORTED", true);
            return true;
          }
        }
      }
    }
    const patch = { ...(refreshed ? {} : result.bindingPatch), ...(status === "CONFIRMED" &&
      { confirmedRevision: job.revision, confirmedAt: now }) };
    if (Object.keys(patch).length) {
      await db.panelBinding.updateMany({ where: { subscriptionId: job.subscriptionId, panelInstance }, data: patch as Prisma.PanelBindingUpdateManyMutationInput });
    }
    return true;
  });
}

// An old HTTP response is only a signal to reread the latest target. It cannot confirm it.
export async function requestRevisionCheck(job: RevisionJob) {
  await subscriptionTransaction(async db => {
    const subscription = await lockSubscription(db, job.userId);
    if (!subscription || subscription.id !== job.subscriptionId) return;
    const desired = await db.desiredAssignment.findUnique({ where: { subscriptionId_revision: {
      subscriptionId: subscription.id, revision: subscription.revision,
    } }, select: { id: true } });
    if (!desired) return;
    await markRevisionWriter(db);
    await db.fulfillmentJob.updateMany({ where: { assignmentId: desired.id }, data: {
      verificationEpoch: { increment: 1 }, nextAttemptAt: await dbNow(db),
    } });
    await db.fulfillmentJob.updateMany({ where: { assignmentId: desired.id, status: "CONFIRMED" },
      data: { status: "VERIFY_PENDING", lastError: "LATE_WRITE_RECHECK" } });
    await wakeWorker(db);
  });
}



// Intent only. The worker retains the lease protocol and rereads before a panel write.
export async function scheduleRevisionVerification(db: Db, userId: string, expectedRevision: number) {
  const subscription = await lockSubscription(db, userId);
  if (!subscription) throw new AppError(404, "SUBSCRIPTION_NOT_FOUND");
  if (subscription.revision !== expectedRevision) throw new AppError(409, "STALE_REVISION");
  const binding = await db.panelBinding.findUnique({ where: { subscriptionId: subscription.id } });
  if (binding?.blockedReason) throw new AppError(409, "BINDING_UNVERIFIED");
  const target = await db.desiredAssignment.findUnique({ where: { subscriptionId_revision: {
    subscriptionId: subscription.id, revision: subscription.revision,
  } }, include: { job: true } });
  if (!target?.job) throw new AppError(404, "NOT_FOUND");
  const now = await dbNow(db);
  // claimRevision also locks this subscription before acquiring a lease.
  // mzt_admin has read-only access to leases. It may schedule, never own or replace one.
  const lease = await db.fulfillmentLease.findUnique({ where: { userId }, select: { expiresAt: true } });
  if (lease?.expiresAt && lease.expiresAt > now) throw new AppError(409, "LEASED");
  await markRevisionWriter(db);
  await db.fulfillmentJob.update({ where: { id: target.job.id }, data: {
    status: "VERIFY_PENDING", verificationEpoch: { increment: 1 }, nextAttemptAt: now, lastError: "OPERATOR_VERIFY",
  } });
  await wakeWorker(db);
  return { id: target.job.id, revision: subscription.revision, status: "VERIFY_PENDING" };
}

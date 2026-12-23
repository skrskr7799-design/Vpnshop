import { commercialAuthority, commercialReceipt, fingerprint } from "./commercial-authority";
import { initialReason, managedReceipt } from "./initial-authority";
import type { PanelContacts } from "../remnawave/remnawave.client";
import type { UsernameAbsence } from "../remnawave/remnawave.assignment";
import { bindingIdentityMatches, digestContact, transitionOf, type Transition } from "./legacy-binding";
import { mztPanelUsername } from "@vpn/shared";
import { periodTail } from "../subscriptions/store";
import { prisma } from "../../lib/prisma";
import { dbNow } from "../commerce/offers";
import { isUniqueViolation } from "../../lib/db-errors";
import { randomUUID } from "node:crypto";
import type { DesiredAssignment, PanelBinding } from "@prisma/client";
import { coversProfile, matchesProfile, type AbsoluteProfile, type AssignmentPanel, type PanelUser } from "../remnawave/remnawave.assignment";
import { RemnawaveError } from "../remnawave/remnawave.errors";
import { remnawaveUsernameFor } from "../remnawave/remnawave.username";
import { knownPanelProfile, lookupFirstProfile } from "./panel-discovery";
import { confirmedPanelContacts, contactChanges } from "./panel-contacts";
import { backoffMs } from "./fulfillment.backoff";
import { LeaseLost } from "./fulfillment.queue";
import {
  driftIntervalMs, guardedRevision, markDispatch, requestRevisionCheck, revisionWriteLimit,
  LeaseWindowTooShort, RevisionReview, settleRevision, Superseded, type RevisionJob,
} from "./revision.queue";

const maxAttempts = 8;

// Only an OWNER-approved initial create can use visible rows as a veto.
// This result is deliberately not ContactSearch evidence or Legacy provenance.
async function checkVisible(panel: AssignmentPanel, contacts: PanelContacts, guard: () => Promise<void>, own?: PanelUser) {
  const search = await panel.openIdentitySearch?.(guard);
  if (!search) throw new RevisionReview("PANEL_CONTRACT_MISMATCH");
  for (const field of ["telegramId", "email"] as const) {
    const value = contacts[field];
    if (value === undefined) continue;
    const { users, total } = await search(field, String(value));
    await guard();
    if (users.length !== total) throw new RevisionReview("PANEL_LOOKUP_INCOMPLETE");
    if (users.length > 1 || users.some(u => !own || u.id !== own.id || u.username !== own.username || u.marker !== own.marker))
      throw new RevisionReview("PANEL_CONTACT_CONFLICT");
    if (own?.[field] != null && !users.length) throw new RevisionReview("PANEL_LOOKUP_INCOMPLETE");
  }
}

async function checkCommercialContacts(panel: AssignmentPanel, contacts: PanelContacts,
  guard: () => Promise<void>, own?: PanelUser) {
  if (!panel.searchVisibleContacts) throw new RevisionReview("PANEL_LOOKUP_INCOMPLETE");
  for (const field of ["telegramId", "email"] as const) {
    const value = contacts[field];
    if (value === undefined) continue;
    const matches = await panel.searchVisibleContacts(field, String(value), guard);
    await guard();
    if (!own && matches.length) throw new RevisionReview("PANEL_EXISTING_PROFILE_REVIEW");
    if (own && (matches.length !== 1 || matches[0]!.id !== own.id ||
        matches[0]!.username !== own.username || matches[0]!.marker !== own.marker))
      throw new RevisionReview("PANEL_CONTACT_CONFLICT");
  }
}

export function absoluteProfile(desired: DesiredAssignment, observedSquads?: string[]): AbsoluteProfile {
  if (!desired.enabled || !desired.expiresAt) throw new RevisionReview("INVALID_TARGET_PROFILE");
  return { expiresAt: desired.expiresAt, deviceLimit: desired.deviceLimit, squads: observedSquads ?? desired.internalSquads };
}

export async function processRevision(job: RevisionJob, panel: AssignmentPanel) {
  let absence: UsernameAbsence | undefined;
  let observed: PanelUser | null | undefined;
  let observedAt: Date | undefined;
  let managed = false;
  let sentWrite = false;
  let verifyingCreate = false;
  let disableConfirmed = false;
  let writeAmbiguous = false;
  let contactConflict = false;
  let legacyBinding: PanelBinding | undefined;
  let readOnly = false;
  const budget = panel.timeoutMs + 250;
  const guard = () => guardedRevision(job, budget, async () => {});
  const contacts = () => guardedRevision(job, budget, db => confirmedPanelContacts(db, job.userId));
  const read = async (binding: PanelBinding, initialRead = false) => {
    await guard();
    observed = binding.remoteUserId === null ? await (initialRead
      ? panel.findUser(binding.username, proof => { absence = proof; })
      : panel.findUser(binding.username)) :
      await panel.readBack(Number(binding.remoteUserId));
    observedAt = new Date();
    if (observed && (!await bindingIdentityMatches(prisma, job.userId, panel, binding, observed) ||
        (binding.remoteUserId === null && !binding.createDispatched))) {
      throw new RevisionReview("PANEL_IDENTITY_CONFLICT");
    }
    if (!observed && binding.remoteUserId !== null) throw new RevisionReview("BOUND_USER_MISSING");
    return observed;
  };
  const write = async (action: () => Promise<void>, changes?: Parameters<typeof markDispatch>[2]) => {
    if (panel.contractCurrent && !panel.contractCurrent())
      throw new RemnawaveError("unavailable", null, "Panel check expired before dispatch");
    if (readOnly && !(changes && "contact" in changes && changes.contact)) throw new RevisionReview("PANEL_PROFILE_DRIFT");
    await markDispatch(job, budget, changes, legacyBinding && { binding: legacyBinding, panel, observed });
    sentWrite = true;
    writeAmbiguous = true;
    await action();
    // A verified read after the call decides whether the command converged.
  };

  async function ensureBound(binding: PanelBinding, user: PanelUser) {
    if (binding.remoteUserId !== null) return binding;
    return guardedRevision(job, 0, async db => {
      if (binding.commercialReservation) {
        const current = await confirmedPanelContacts(db, job.userId, "first-create");
        if (!panel.contractCurrent?.() || commercialReceipt.parse(binding.commercialReservation).fingerprint !== fingerprint(job.userId, current))
          throw new RevisionReview("PANEL_IDENTITY_UNVERIFIED");
      }
      const changed = await db.panelBinding.updateMany({
        where: { subscriptionId: job.subscriptionId, remoteUserId: null, createDispatched: true },
        data: { remoteUserId: BigInt(user.id) },
      });
      if (!changed.count) throw new RevisionReview("PANEL_BINDING_CHANGED");
      return db.panelBinding.findUniqueOrThrow({ where: { subscriptionId: job.subscriptionId } });
    });
  }

  try {
    if (job.attempts > maxAttempts) throw new RevisionReview("ATTEMPT_BUDGET_EXHAUSTED");
    const target = await guardedRevision(job, budget, async (db, desired, _now, importedExtension, inactiveCutoff, adopted, paid) => {
      const [mzt] = await db.$queryRaw<{ name: string }[]>`
        SELECT name
        FROM "MztName"
        WHERE "userId" = ${job.userId}
      `;
      const username = mzt ? mztPanelUsername(mzt.name) : `stg_${remnawaveUsernameFor(job.userId).slice(3)}`;
      await db.panelBinding.createMany({ data: [{
        subscriptionId: job.subscriptionId, panelInstance: panel.instance, origin: panel.origin, username,
        marker: `vpnshop:${panel.instance}:${randomUUID()}`,
      }], skipDuplicates: true });
      const binding = await db.panelBinding.findUnique({ where: { subscriptionId: job.subscriptionId } });
      if (binding && mzt && binding.panelInstance === panel.instance && binding.origin === panel.origin &&
          !binding.createDispatched && binding.remoteUserId === null && binding.username !== username) {
        binding.username = (await db.panelBinding.update({ where: { subscriptionId: binding.subscriptionId }, data: { username } })).username;
      }
      if (!binding || binding.panelInstance !== panel.instance || binding.origin !== panel.origin) {
        throw new RevisionReview("PANEL_INSTALLATION_CONFLICT");
      }
      if (adopted && !binding.remoteUserId) throw new RevisionReview("PANEL_IDENTITY_CONFLICT");
      if (desired.enabled && !binding.remoteUserId && !binding.createDispatched && (desired.internalSquads.length !== 1 ||
          (panel.allowedSquads && !panel.allowedSquads.includes(desired.internalSquads[0]!)))) {
        throw new RevisionReview("STAGING_SQUAD_UNAPPROVED");
      }
      const previous = binding.confirmedRevision === null ? null : await db.desiredAssignment.findUnique({
        where: { subscriptionId_revision: { subscriptionId: job.subscriptionId, revision: binding.confirmedRevision } },
      });
      const held = !desired.enabled && !!await db.serviceHold.findFirst({
        where: { subscriptionId: job.subscriptionId, releasedAt: null }, select: { id: true },
      });
      // A natural boundary after an imported grant is still observation-only.
      const importedBoundary = binding.legacyCreatedAt && !desired.enabled && desired.reason === "PERIOD_BOUNDARY" && !held &&
        (await db.periodGrant.findFirst({ where: { subscriptionId: job.subscriptionId },
          orderBy: { serial: "desc" }, select: { panelObservationId: true } }))?.panelObservationId;
      return { paid, adopted, desired, binding, previous, held, importedExtension, inactiveCutoff, importedBoundary };
    });
    if (target.desired.reason.startsWith("ADMIN_") && !panel.accessWrites) {
      // A reserved create may still be verified, never repeated or patched under a closed gate.
      if (target.desired.reason !== initialReason || !target.binding.createDispatched)
        throw new RevisionReview("PANEL_ACCESS_WRITES_DISABLED");
      readOnly = true;
    }
    let { binding } = target;
    const panelOwnedSquads = binding.remoteUserId !== null && binding.confirmedRevision !== null;
    if (binding.legacyCreatedAt) legacyBinding = binding;
    const observeImport = (target.adopted || binding.legacyCreatedAt) && target.importedExtension &&
      !target.desired.reason.startsWith("ADMIN_") && target.desired.reason !== "SERVICE_HOLD_RELEASED" &&
      target.desired.reason !== "PANEL_PROFILE_RESOLVED";
    if (target.importedBoundary || observeImport) readOnly = true;
    if (binding.blockedReason && (target.desired.enabled || target.desired.reason === "PERIOD_BOUNDARY" || target.desired.reason.startsWith("ADMIN_"))) throw new RevisionReview(binding.blockedReason);
    if (target.desired.reason === initialReason && !binding.legacyCreatedAt && binding.confirmedRevision === null) {
      // An operator recheck is never a fallback to the original first-create path.
      // For already reserved operations, historical commands are only a reason to
      // use stricter read-only recovery; they cannot authorize another dispatch.
      managed = job.verificationEpoch > 0 ||
        (binding.createDispatched && !!await managedReceipt(prisma, job.id));
    }
    verifyingCreate = binding.createDispatched && binding.remoteUserId === null;
    let user = await read(binding, !binding.createDispatched && (target.desired.reason === initialReason || target.paid));
    // A lost response (or crash after reservation) is not proof that creation failed.
    // Keep verifying the original name + marker even if identity lookup is unavailable.
    if (!user && binding.createDispatched) {
      throw new RemnawaveError("unavailable", null, "Dispatched create requires read-back");
    }
    if (!user && target.desired.enabled) {
      if (target.importedExtension) throw new RevisionReview("PANEL_IDENTITY_CONFLICT");
      if (await guardedRevision(job, budget, db => knownPanelProfile(db, panel, job.userId, target.desired.reason === initialReason))) {
        throw new RevisionReview("PANEL_EXISTING_PROFILE_REVIEW");
      }
      const profile = absoluteProfile(target.desired);
      const verified = await guardedRevision(job, budget, db => confirmedPanelContacts(db, job.userId, "first-create"));
      const checkLookup = () => guardedRevision(job, budget, async db => {
        const current = await confirmedPanelContacts(db, job.userId, "first-create");
        if (current.email !== verified.email || current.telegramId !== verified.telegramId)
          throw new RevisionReview("PANEL_IDENTITY_UNVERIFIED");
      });
      const initial = target.desired.reason === initialReason;
      if (initial) {
        await guard();
        await panel.accessWrites!.assertSupported();
      }
      const commercial = target.paid ? await guardedRevision(job, budget, (db, desired) =>
        commercialAuthority(db, panel, job.userId, desired, verified)) : undefined;
      if (commercial && panel.searchVisibleContacts) {
        await guard();
        await panel.accessWrites!.assertSupported();
        await checkCommercialContacts(panel, verified, checkLookup);
      } else if (managed) {
        await checkVisible(panel, verified, checkLookup);
      } else if (initial && !verified.email && !verified.telegramId) {
        // No contact to search. Neither a missing response nor metadata attests name visibility.
        if (!absence) throw new RevisionReview("PANEL_LOOKUP_INCOMPLETE");
      } else {
        const lookup = await lookupFirstProfile(panel, verified, checkLookup);
        if (lookup !== "ABSENT") throw new RevisionReview(lookup);
      }
      await write(() => panel.createUser(binding.username, binding.marker, profile, panel.updateContacts ? verified : undefined),
        { firstCreate: binding, contacts: verified, panel, initial, absence, managed, commercial });
      binding = { ...binding, createDispatched: true, ...(commercial && { commercialReservation: commercial }) };
      user = await read(binding);
      if (!user) throw new RemnawaveError("unavailable", null, "Create requires read-back");
    }
    if (user) {
      // Once verified, membership is panel-owned for both Managed and Adopted profiles.
      // A reserved first create still requires the exact original issuance profile.
      if (panelOwnedSquads && target.desired.enabled) {
        target.desired.internalSquads = user.squads;
        if (target.previous) target.previous.internalSquads = user.squads;
      }
      if (binding.commercialReservation && binding.confirmedRevision === null && panel.searchVisibleContacts) {
        // A lost response may outlive the original desired revision or owner policy.
        // Verify the reserved profile before binding. Never repair a partial create.
        const reservation = commercialReceipt.parse(binding.commercialReservation);
        const original = await prisma.desiredAssignment.findUnique({ where: {
          id: reservation.assignmentId, subscriptionId: job.subscriptionId } });
        const verified = await guardedRevision(job, budget, db => confirmedPanelContacts(db, job.userId, "first-create"));
        if (!original || user.status !== "ACTIVE" || !matchesProfile(user, absoluteProfile(original)))
          throw new RevisionReview("PANEL_PROFILE_DRIFT");
        if (fingerprint(job.userId, verified) !== reservation.fingerprint || user.email === undefined ||
            user.telegramId === undefined || user.email?.toLowerCase() !== verified.email ||
            (user.telegramId ?? undefined) !== verified.telegramId) throw new RevisionReview("PANEL_CONTACT_CONFLICT");
        await checkCommercialContacts(panel, verified, guard, user);
        await guard();
        const byId = await panel.readBack(user.id);
        if (!byId || byId.id !== user.id || byId.username !== binding.username || byId.marker !== binding.marker ||
            byId.status !== "ACTIVE" || !matchesProfile(byId, absoluteProfile(original)) ||
            byId.email !== user.email || byId.telegramId !== user.telegramId)
          throw new RevisionReview("PANEL_PROFILE_DRIFT");
        await guard();
      }
      if (managed) {
        // On recovery, never patch a conflicting or partially created profile.
        readOnly = true;
        const verified = await guardedRevision(job, budget, db => confirmedPanelContacts(db, job.userId, "first-create"));
        if (user.status !== "ACTIVE" || !matchesProfile(user, absoluteProfile(target.desired, panelOwnedSquads ? user.squads : undefined)))
          throw new RevisionReview("PANEL_PROFILE_DRIFT");
        if ((user.email != null && user.email.toLowerCase() !== verified.email) ||
            (user.telegramId != null && user.telegramId !== verified.telegramId) ||
            (panel.updateContacts && (verified.email !== (user.email?.toLowerCase() ?? undefined) ||
             verified.telegramId !== (user.telegramId ?? undefined)))) throw new RevisionReview("PANEL_CONTACT_CONFLICT");
        await checkVisible(panel, verified, guard, user);
      }
      binding = await ensureBound(binding, user);
      if (!target.desired.enabled) {
        const cutoff = target.inactiveCutoff;
        if (cutoff && binding.confirmedRevision === job.revision &&
            (user.status !== "DISABLED" || +user.expiresAt !== +cutoff)) throw new RevisionReview("PANEL_PROFILE_DRIFT");
        if (target.desired.reason === "PERIOD_BOUNDARY" && !target.held && user.status === "ACTIVE" &&
            user.expiresAt > await guardedRevision(job, budget, db => dbNow(db))) {
          const eligible = panel.importExtensions && await guardedRevision(job, 0, async (db, _, now) => {
            const owner = await db.user.findUnique({ where: { id: job.userId }, select: { status: true, activationRequired: true } });
            if (owner?.status !== "ACTIVE" || owner.activationRequired) return false;
            const prior = await db.desiredAssignment.findFirst({ where: {
              subscriptionId: job.subscriptionId, enabled: true, revision: { lte: binding.confirmedRevision ?? 0 },
              observations: { some: { status: "ACTIVE", remoteUserId: binding.remoteUserId,
                comparison: { in: ["MATCHED", "PANEL_EXTENSION_OBSERVED"] } } },
            }, orderBy: { revision: "desc" } });
            const tail = await periodTail(db, job.subscriptionId);
            return !!prior && !!tail.endAt && tail.endAt <= now &&
              matchesProfile(user!, { ...absoluteProfile(prior), expiresAt: user!.expiresAt });
          });
          if (!eligible) throw new RevisionReview("PANEL_EXTENSION_RETAINED");
          await settleRevision(job, panel.instance, { status: "CONFIRMED", code: "PANEL_EXPIRED_EXTENSION_OBSERVED",
            delayMs: driftIntervalMs, observed, observedAt, importExpired: true, legacyBinding });
          return;
        }
        if (user.status !== "DISABLED") {
          const id = user.id;
          // Clear provenance ahead of dispatch. An ambiguous disable cannot authorize a future enable.
          await write(() => panel.disableUser(id), { disabledByShop: false });
          user = await read(binding);
          disableConfirmed = user?.status === "DISABLED";
        }
        if (user?.status === "DISABLED" && cutoff && +user.expiresAt !== +cutoff) {
          if (binding.confirmedRevision === job.revision) throw new RevisionReview("PANEL_PROFILE_DRIFT");
          const profile = { expiresAt: cutoff, deviceLimit: user.deviceLimit, squads: user.squads };
          const id = user.id;
          await write(() => panel.updateAbsoluteProfile(id, profile));
          user = await read(binding);
        }
      } else {
        const profile = absoluteProfile(target.desired);
        if (user.status === "LIMITED") throw new RevisionReview("PANEL_LIMITED");
        if (user.status === "DISABLED" && !binding.disabledByShop) throw new RevisionReview("MANUAL_DISABLE_REVIEW");
        const changeLimit = user.deviceLimit !== profile.deviceLimit;
        if (target.adopted && changeLimit && target.desired.reason !== "ADMIN_DEVICES")
          throw new RevisionReview("PANEL_PROFILE_DRIFT");
        const exactTerm = target.desired.reason === "ADMIN_SHORTEN";
        const explicit = target.desired.reason.startsWith("ADMIN_");
        const adopt = target.desired.reason === "PANEL_PROFILE_RESOLVED";
        if (exactTerm ? !matchesProfile(user, profile) : !coversProfile(user, profile)) {
          const previous = target.previous?.enabled ? absoluteProfile(target.previous) : undefined;
          const externalSettingsChanged = previous &&
            !matchesProfile(user, { ...previous, expiresAt: user.expiresAt }) &&
            !matchesProfile(user, { ...profile, expiresAt: user.expiresAt });
          if ((target.importedExtension && !explicit && !adopt) || binding.confirmedRevision === target.desired.revision || externalSettingsChanged) {
            throw new RevisionReview("PANEL_PROFILE_DRIFT");
          }
          if (adopt && !panel.accessWrites) throw new RevisionReview("PANEL_ACCESS_WRITES_DISABLED");
          const id = user.id;
          const expiresAt = !exactTerm && user.expiresAt > profile.expiresAt ? user.expiresAt : profile.expiresAt;
          await write(() => panel.updateAbsoluteProfile(id, { ...profile, expiresAt }, changeLimit));
          user = await read(binding);
        }
        if (user?.status === "DISABLED" && binding.disabledByShop) {
          if (!coversProfile(user, panelOwnedSquads ? { ...profile, squads: user.squads } : profile)) throw new RevisionReview("PROFILE_MISMATCH_BEFORE_ENABLE");
          const id = user.id;
          // Consume the permit before sending enable.
          await write(() => panel.enableUser(id), { disabledByShop: false });
          user = await read(binding);
        } else if (user?.status === "DISABLED") {
          throw new RevisionReview("MANUAL_DISABLE_REVIEW");
        }
      }
    }
    const plan = transitionOf(binding);
    if (plan && plan.status !== "SYNCED" && user && target.desired.enabled && user.status === "ACTIVE") {
      const field = plan.field;
      const trusted = await contacts();
      const value = trusted[field];
      const finish = (status: "SYNCED" | "REVIEW", retryable = false) => guardedRevision(job, budget, async (db, _desired, now) => {
        let review: Transition["review"] = null;
        if (retryable) {
          const latest = await db.fulfillmentJob.findUniqueOrThrow({ where: { id: job.id }, select: { writes: true, verificationEpoch: true } });
          if (latest.writes < revisionWriteLimit && latest.verificationEpoch === job.verificationEpoch) {
            const prior = plan.review;
            review = prior && prior.revision === job.revision && prior.epoch === job.verificationEpoch && Date.parse(prior.expiresAt) > +now
              ? prior : { id: randomUUID(), revision: job.revision, epoch: job.verificationEpoch, expiresAt: new Date(+now + 300_000).toISOString() };
          }
        }
        // The guard above holds owner + subscription + lease. Only reuse the
        // exact persisted JSON after the fresh lookup, read-back and epoch check.
        const where = { subscriptionId: job.subscriptionId, contactTransition: { equals: plan } };
        if (status === "REVIEW" && plan.status === status && plan.review === review) {
          if (!await db.panelBinding.findFirst({ where, select: { subscriptionId: true } }))
            throw new RevisionReview("PANEL_BINDING_CHANGED");
          return;
        }
        const changed = await db.panelBinding.updateMany({
          where: { subscriptionId: job.subscriptionId, contactTransition: { path: ["id"], equals: plan.id } },
          data: { contactTransition: { ...plan, status, review, ...(status === "REVIEW" && plan.status !== status ? { reviewSinceMs: +now } : {}) } },
        });
        if (!changed.count) throw new RevisionReview("PANEL_BINDING_CHANGED");
      }, true);
      const other = field === "email" ? "telegramId" : "email";
      const id = user.id;
      const sameOther = (row: PanelUser) => row[other] !== undefined && (row[other] === null ||
        digestContact(other, row[other]) === digestContact(other, trusted[other]));
      const lookup = async () => {
        if (!panel.searchVisibleContacts) throw new RevisionReview("PANEL_LOOKUP_INCOMPLETE");
        const hits = await panel.searchVisibleContacts(field, String(value), guard);
        await guard();
        if (hits.some(hit => hit.id !== id || hit.username !== binding.username) || hits.length > 1)
          throw new RevisionReview("PANEL_CONTACT_CONFLICT");
        return hits.length;
      };
      try {
        const current = digestContact(field, user[field]);
        if (!value || digestContact(field, value) !== plan.newHash || !sameOther(user))
          throw new RevisionReview("PANEL_CONTACT_CONFLICT");
        if (current !== plan.newHash) {
          if (current !== plan.oldHash) throw new RevisionReview("PANEL_CONTACT_CONFLICT");
          if (plan.status !== "PENDING") {
            // A reserved write is never automatically repeated. Produce short-lived
            // review evidence only after complete lookup and a second identity read.
            if (panel.updateContacts && (!readOnly || observeImport) && (!panel.contractCurrent || panel.contractCurrent())) {
              if (await lookup()) throw new RevisionReview("PANEL_CONTACT_CONFLICT");
              user = await read(binding);
              if (!user || user.status !== "ACTIVE" || !sameOther(user) || digestContact(field, user[field]) !== plan.oldHash)
                throw new RevisionReview("PANEL_CONTACT_CONFLICT");
              await finish("REVIEW", true);
            } else if (plan.status !== "REVIEW" || plan.review) await finish("REVIEW");
            contactConflict = true;
          } else if (!panel.updateContacts || readOnly && !observeImport) {
            // Keep the verified assignment usable. A closed write gate does not consume consent.
            contactConflict = true;
          } else {
            if (await lookup()) throw new RevisionReview("PANEL_CONTACT_CONFLICT");
            user = await read(binding);
            if (!user || user.status !== "ACTIVE" || !sameOther(user) || digestContact(field, user[field]) !== plan.oldHash)
              throw new RevisionReview("PANEL_CONTACT_CONFLICT");
            await write(() => panel.updateContacts!(id, { [field]: value }), { contact: plan });
            user = await read(binding);
          }
        }
        if (!contactConflict) {
          if (!user || !sameOther(user) || digestContact(field, user[field]) !== plan.newHash || !await lookup())
            throw new RevisionReview("PANEL_CONTACT_CONFLICT");
          await finish("SYNCED");
        }
      } catch (error) {
        if (!(error instanceof RevisionReview && ["PANEL_CONTACT_CONFLICT", "PANEL_LOOKUP_INCOMPLETE"].includes(error.message)))
          throw error;
        // Only contact conflicts are isolated. Ownership, lease and route failures still stop the revision.
        if (plan.status !== "REVIEW" || plan.review) await finish("REVIEW");
        contactConflict = true;
      }
    } else if (!plan && !readOnly && user?.status === "ACTIVE" && target.desired.enabled && panel.updateContacts &&
        coversProfile(user, absoluteProfile(target.desired, panelOwnedSquads ? user.squads : undefined))) {
      const trusted = await contacts();
      const { patch, conflict } = contactChanges(user, trusted);
      if (conflict && target.desired.reason === initialReason && job.verificationEpoch > 0 &&
          await managedReceipt(prisma, job.id)) {
        managed = true;
        throw new RevisionReview("PANEL_CONTACT_CONFLICT");
      }
      contactConflict = conflict;
      if (patch.email || patch.telegramId) {
        const id = user.id;
        await write(() => panel.updateContacts!(id, patch), { contact: null });
        user = await read(binding);
        if (!user || (patch.email && user.email?.toLowerCase() !== patch.email) ||
            (patch.telegramId && user.telegramId !== patch.telegramId)) {
          throw new RemnawaveError("unavailable", null, "Panel contact write requires read-back");
        }
      }
    }
    const matched = target.desired.enabled
      ? user?.status === "ACTIVE" && (target.desired.reason === "ADMIN_SHORTEN" ? matchesProfile : coversProfile)(user, absoluteProfile(target.desired))
      : !user || (user.status === "DISABLED" &&
        (!target.inactiveCutoff || +user.expiresAt === +target.inactiveCutoff));
    if (!matched) throw new RemnawaveError("unavailable", null, "Read-back differs from assignment");
    writeAmbiguous = false;
    const extension = user && target.desired.expiresAt && user.expiresAt > target.desired.expiresAt;
    const settled = await settleRevision(job, panel.instance, {
      readOnlyMatch: !sentWrite && !contactConflict && !extension,
      legacyBinding, importExtension: !!(panel.importExtensions && extension && !sentWrite && !contactConflict && binding.confirmedRevision === job.revision),
      status: "CONFIRMED", code: contactConflict ? "PANEL_CONTACT_CONFLICT" : extension ? "PANEL_EXTENSION_OBSERVED" : "MATCHED", delayMs: panel.syncIntervalMs ?? driftIntervalMs, observed, observedAt,
      bindingPatch: disableConfirmed ? { disabledByShop: true } : target.desired.enabled ? { disabledByShop: false } : undefined,
    });
    if (!settled && sentWrite) await requestRevisionCheck(job);
  } catch (error) {
    if (error instanceof LeaseLost) {
      if (sentWrite) await requestRevisionCheck(job);
      return;
    }
    const stale = error instanceof Superseded;
    const identityConflict = isUniqueViolation(error);
    const review = (error instanceof RevisionReview && error.message !== "COMMERCIAL_DISCOVERY_PENDING") || identityConflict ||
      (error instanceof RemnawaveError && (error.kind === "unauthorized" || (!error.retryable && !sentWrite)));
    const code = managed && error instanceof RemnawaveError && error.kind === "invalid_response" && !sentWrite
      ? "PANEL_LOOKUP_INCOMPLETE" : stale ? "REVISION_CHANGED" : error instanceof LeaseWindowTooShort ? "LEASE_DEADLINE"
      : error instanceof RevisionReview ? error.message
      : identityConflict ? "PANEL_IDENTITY_CONFLICT"
      : error instanceof RemnawaveError ? `PANEL_${error.kind.toUpperCase()}` : "SYNC_INTERRUPTED";
    const manualBlock = (managed && code === "PANEL_CONTACT_CONFLICT" && (sentWrite || verifyingCreate || observed != null)) || ["MANUAL_DISABLE_REVIEW", "PANEL_IDENTITY_CONFLICT", "BOUND_USER_MISSING"].includes(code);
    const status = stale ? "SUPERSEDED" : review || job.attempts >= maxAttempts ? "NEEDS_REVIEW"
      : writeAmbiguous || sentWrite || verifyingCreate ? "VERIFY_PENDING" : "RETRY_WAIT";
    const settled = await settleRevision(job, panel.instance, {
      status, code, observed, observedAt, delayMs: stale ? 1000 : backoffMs(job.attempts),
      bindingPatch: manualBlock ? { blockedReason: code } : undefined,
    });
    if (!settled && sentWrite) await requestRevisionCheck(job);
  }
}

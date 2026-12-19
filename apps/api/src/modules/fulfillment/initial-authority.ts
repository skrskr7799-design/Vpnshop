import { z } from "zod";
import { sha256 } from "../../lib/crypto";
import type { DesiredAssignment, PanelBinding, PeriodGrant, Prisma } from "@prisma/client";
import type { AssignmentPanel } from "../remnawave/remnawave.assignment";
import { confirmedPanelContacts } from "./panel-contacts";

type Db = Prisma.TransactionClient;
export const initialReason = "ADMIN_INITIAL";
const manualWindowMs = 30 * 60_000;
const authority = z.strictObject({ actorId: z.string().min(1), manual: z.boolean(), scope: z.string().length(64) });

// Both processes can read these fields. Never put contact values or secrets in a receipt.
export async function initialIdentity(db: Db, userId: string, panel: AssignmentPanel, squads: readonly string[]) {
  if (!panel.accessWrites || squads.length !== 1 || squads.some(id => !panel.allowedSquads?.includes(id))) return null;
  const user = await db.user.findUnique({ where: { id: userId }, select: {
    role: true, status: true, activationRequired: true, mztNameRequired: true, remnawaveUserId: true,
    email: true, emailVerifiedAt: true, updatedAt: true,
  } });
  if (!user || user.role !== "USER" || user.status !== "ACTIVE" || user.activationRequired ||
      user.mztNameRequired || user.remnawaveUserId !== null) return null;
  const contacts = await confirmedPanelContacts(db, userId, "first-create");
  const manual = !contacts.email && !contacts.telegramId;
  const telegram = await db.$queryRaw<{ providerId: string; verifiedAt: Date }[]>`
    SELECT "providerId", "verifiedAt" FROM "AuthIdentity" WHERE "userId" = ${userId}
    AND provider = 'TELEGRAM' AND "verifiedAt" IS NOT NULL ORDER BY "providerId" LIMIT 2`;
  // A malformed or ambiguous verified identifier must never qualify as missing.
  if (manual && (user.emailVerifiedAt || telegram.length)) return null;
  const [mzt] = await db.$queryRaw<{ name: string }[]>`SELECT name FROM "MztName" WHERE "userId" = ${userId}`;
  const version = sha256(JSON.stringify([userId, user.updatedAt, user.email, user.emailVerifiedAt,
    telegram.map(t => [t.providerId, t.verifiedAt]), mzt?.name, panel.instance, panel.origin, squads, manual]));
  return { version, manual };
}

// (subscriptionId, revision) uniquely identifies the assignment. The grant is immutable.
export function initialScope(actorId: string, version: string,
  grant: Pick<PeriodGrant, "id" | "subscriptionId" | "adminCommandId" | "startAt" | "endAt" | "deviceLimit">) {
  return sha256(JSON.stringify(["subscription.initial", actorId, version, grant.adminCommandId,
    grant.id, grant.subscriptionId, 1, grant.startAt, grant.endAt, grant.deviceLimit]));
}

export async function currentInitialAuthority(db: Db, userId: string, desired: DesiredAssignment, now: Date,
  panel: AssignmentPanel) {
  const grant = await db.periodGrant.findUnique({ where: { id: desired.grantId! } });
  const parsed = authority.safeParse(grant?.initialAuthority);
  if (!grant || !parsed.success || !grant.adminCommandId || grant.adminEndAt || grant.serial !== 1 ||
      desired.revision !== 1 || desired.subscriptionId !== grant.subscriptionId ||
      desired.deviceLimit !== grant.deviceLimit || +grant.endAt !== Number(desired.expiresAt) ||
      +now < +grant.startAt) return null;
  const { actorId, manual, scope } = parsed.data;
  const staff = await db.staffCredential.findUnique({ where: { userId: actorId },
    select: { deactivatedAt: true, user: { select: { role: true, status: true } } } });
  if (!staff || staff.deactivatedAt || staff.user.role !== "OWNER" || staff.user.status !== "ACTIVE") return null;
  const identity = await initialIdentity(db, userId, panel, desired.internalSquads);
  if (!identity || identity.manual !== manual || initialScope(actorId, identity.version, grant) !== scope) return null;
  return { scope, manual, validUntil: manual ? new Date(Math.min(+grant.endAt, +grant.startAt + manualWindowMs)) : grant.endAt };
}

// Supplemental consent only. It cannot substitute for the immutable initial grant.
export const managedOperation = "job.managed_create";
export const managedPolicy = z.enum(["VISIBLE_CONTACTS_V1", "NO_CONTACTS_V1"]);

export function managedScope(jobId: string, epoch: number, userId: string, desired: DesiredAssignment,
  binding: PanelBinding, approval: { scope: string; manual: boolean }) {
  const policy = approval.manual ? "NO_CONTACTS_V1" : "VISIBLE_CONTACTS_V1";
  const version = sha256(JSON.stringify([managedOperation, policy, jobId, epoch, userId, desired.subscriptionId,
    desired.id, desired.revision, approval.scope, binding.panelInstance, binding.origin, binding.username, binding.marker]));
  return { policy, version };
}

export async function managedClear(db: Db, userId: string, binding: PanelBinding, panel: AssignmentPanel) {
  return binding.panelInstance === panel.instance && binding.origin === panel.origin &&
    !binding.legacyCreatedAt && !binding.blockedReason && !binding.createDispatched &&
    binding.remoteUserId === null && binding.confirmedAt === null && binding.confirmedRevision === null && !!binding.marker &&
    !await db.panelAccessAction.findFirst({ where: { userId, status: { in: ["QUEUED", "DISPATCHED", "REVIEW"] } }, select: { id: true } }) &&
    !await db.order.findFirst({ where: { userId, status: { in: ["PENDING", "PAID", "FULFILLED", "REFUNDED"] } }, select: { id: true } });
}

export async function managedReceipt(db: Db, id: string) {
  // SECURITY DEFINER exposes only this operation's narrow receipt, never the
  // command table, credentials, session hashes or other administrative results.
  const [receipt] = await db.$queryRaw<{
    commandId: string; actorId: string; createdAt: Date; data: unknown;
    authorized: boolean; sessionUntil: Date | null;
  }[]>`SELECT * FROM public.mzt_managed_create_receipt(${id})`;
  return receipt ?? null;
}

export async function managedConsent(db: Db, id: string, epoch: number, userId: string,
  desired: DesiredAssignment, binding: PanelBinding, panel: AssignmentPanel, now: Date,
  approval: NonNullable<Awaited<ReturnType<typeof currentInitialAuthority>>>) {
  const receipt = await managedReceipt(db, id);
  const expected = managedScope(id, epoch, userId, desired, binding, approval);
  const data = z.object({ epoch: z.number().int(), policy: managedPolicy, version: z.string() }).safeParse(receipt?.data);
  if (!receipt?.authorized || !receipt.sessionUntil || !data.success || data.data.epoch !== epoch || data.data.policy !== expected.policy || data.data.version !== expected.version ||
      !await managedClear(db, userId, binding, panel)) return null;
  const actor = await db.staffCredential.findUnique({ where: { userId: receipt.actorId },
    select: { deactivatedAt: true, user: { select: { role: true, status: true } } } });
  if (!actor || actor.deactivatedAt || actor.user.role !== "OWNER" || actor.user.status !== "ACTIVE") return null;
  const until = new Date(Math.min(+approval.validUntil, +receipt.createdAt + manualWindowMs, +receipt.sessionUntil));
  return now < until ? until : null;
}

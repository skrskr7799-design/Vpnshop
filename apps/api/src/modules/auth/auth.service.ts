import { securityNotice } from "./security-notice";
import { stageContact } from "./contact-transition";
import { claimName, nameAvailability } from "./mzt-names";
import type { AssignmentPanel } from "../remnawave/remnawave.assignment";
import { randomUUID } from "node:crypto";
import { authorizeChange, automatic, retireSecurityIntents } from "./identity-policy";
import { lockRegistrationPolicy, registrationStatus, requireRegistration } from "./registration-policy";
import { emailAvailable, env } from "../../config/env";
import { enqueueMail } from "../mail/outbox";
import type { FastifyBaseLogger } from "fastify";
import type {
  ForgotPasswordInput,
  LoginInput,
  PublicUser,
  RegisterInput,
  ResetPasswordInput,
} from "@vpn/shared";
import type { Prisma, User } from "@prisma/client";
import { generateToken, sha256 } from "../../lib/crypto";
import { isUniqueViolation } from "../../lib/db-errors";
import { AppError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { sendMail } from "../mail/mail.service";
import { accountExistsMail, resetPasswordMail, verifyEmailMail } from "../mail/mail.templates";
import { MAX_MAILS_PER_EMAIL_PER_HOUR, RESET_TTL_MS, VERIFY_TTL_MS } from "./auth.constants";
import { hashPassword, verifyAgainstDummy, verifyPassword } from "./password";
import { createSession, lockIdentityOwner, requireLiveFamily, revokeOtherDevices, revokeAllUserSessions, revokeCustomerRecoveryAccess, type IssuedTokens } from "./session.service";

import { consumeProof } from "../oauth/oauth.service";
import type { AuthClaims } from "./jwt";

export type AuthContext = { log: FastifyBaseLogger; ip?: string; userAgent?: string };

const HOUR_MS = 60 * 60 * 1000;

export async function consumeMailBudget(email: string, purpose: string, db: Prisma.TransactionClient = prisma) {
  const key = sha256(`${purpose}:${email}`);
  const now = new Date();
  const expired = new Date(+now - HOUR_MS);
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "AuthMailWindow" (key, "startedAt", count) VALUES (${key}, ${now}, 1)
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN "AuthMailWindow"."startedAt" <= ${expired} THEN 1 ELSE "AuthMailWindow".count + 1 END,
      "startedAt" = CASE WHEN "AuthMailWindow"."startedAt" <= ${expired} THEN ${now} ELSE "AuthMailWindow"."startedAt" END
    WHERE "AuthMailWindow"."startedAt" <= ${expired} OR "AuthMailWindow".count < ${MAX_MAILS_PER_EMAIL_PER_HOUR}
    RETURNING count`;
  return rows.length > 0;
}

export const toPublicUser = (user: Pick<User, "id" | "email" | "role" | "emailVerifiedAt">): PublicUser => ({
  id: user.id,
  email: user.email,
  role: user.role,
  emailVerified: !!user.emailVerifiedAt,
});

// ───────────── Регистрация ─────────────
// Всегда отвечает одинаково (наружу ничего не утекает): есть такой аккаунт или нет,
// узнать можно только из письма на этот адрес.
export async function register({ email, password, name }: RegisterInput, ctx: AuthContext,
  panel?: AssignmentPanel): Promise<string> {
  if (env.MAINTENANCE_MODE) throw new AppError(503, "MAINTENANCE_MODE");
  if (!(await registrationStatus(prisma)).email) throw new AppError(403, "REGISTRATION_CLOSED");
  const reference = randomUUID();
  if (!await consumeMailBudget(email, "register")) return reference;
  if (!(await nameAvailability(prisma, name, panel)).available) throw new AppError(409, "MZT_NAME_TAKEN");
  const passwordHash = await hashPassword(password);
  const now = new Date();
  await prisma.pendingRegistration.deleteMany({ where: { expiresAt: { lt: now } } });

  const mail = await prisma.$transaction(async db => {
    await requireRegistration(db, "email");
    await lockRegistration(db, email);
    if (await emailInUse(db, email)) {
      if (!emailAvailable) return undefined;
      const mail = accountExistsMail(email);
      if (env.MAIL_QUEUE_KEY) await enqueueMail(db, mail, new Date(+now + VERIFY_TTL_MS));
      else return mail;
      return undefined;
    }
    const reservation = await db.pendingRegistration.findFirst({
      where: { email, passwordHash: null, expiresAt: { gt: now } }, select: { id: true },
    });
    const token = emailAvailable && !reservation ? generateToken() : undefined;
    const expiresAt = new Date(+now + VERIFY_TTL_MS);
    const autoEligible = !!token && await automatic(db, "email");
    const request = await db.pendingRegistration.create({ data: {
      email, passwordHash, autoEligible, approvalHash: autoEligible ? null : sha256(reference), expiresAt, ...(token && { tokenHash: sha256(token) }),
    } });
    await claimName(db, name, { pendingId: request.id, expiresAt });
    if (!token) return undefined;
    const mail = verifyEmailMail(email, token);
    if (env.MAIL_QUEUE_KEY) await enqueueMail(db, mail, expiresAt);
    else return mail;
    return undefined;
  });
  if (mail) void sendMail(ctx.log, mail);
  return reference;
}

export function emailInUse(db: Prisma.TransactionClient, email: string) {
  return db.user.findFirst({
    where: { OR: [{ email }, { identities: { some: { provider: "EMAIL", providerId: email } } }] },
    select: { id: true },
  });
}

// Serialize creation by email before consuming one of several pending requests.
export async function lockRegistration(db: Prisma.TransactionClient, email: string) {
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"registration:" + email}, 0))`;
}

export async function verifyEmail(token: string, claims?: AuthClaims, password?: string, log?: FastifyBaseLogger) {
  let notify: (() => void) | undefined;
  const tokenHash = sha256(token);
  const passwordHash = password ? await hashPassword(password) : undefined;
  try {
    const result = await prisma.$transaction(async db => {
      await lockRegistrationPolicy(db);
      const now = new Date();
      const pending = await db.pendingRegistration.findUnique({ where: { tokenHash }, include: { mztName: true } });
      if (pending?.passwordHash) {
        await lockRegistration(db, pending.email);
        if (await db.pendingRegistration.findFirst({
          where: { email: pending.email, passwordHash: null, expiresAt: { gt: now } }, select: { id: true },
        })) throw new AppError(400, "INVALID_TOKEN");
        if (pending.autoEligible) {
          await requireRegistration(db, "email");
          const auto = await automatic(db, "email");
          if (pending.expiresAt <= now || !pending.mztName || await emailInUse(db, pending.email))
            throw new AppError(400, "INVALID_TOKEN");
          if (!passwordHash) return { passwordRequired: true, activated: false };
          if (!auto) {
            // The mailbox owner chooses the credential even after AUTO becomes MANUAL.
            // Never approve the original claimant's password or registration reference.
            const registrationReference = randomUUID();
            const converted = await db.pendingRegistration.updateMany({
              where: { id: pending.id, tokenHash, autoEligible: true, expiresAt: { gt: new Date() } },
              data: { autoEligible: false, passwordHash, approvalHash: sha256(registrationReference),
                emailVerifiedAt: now, tokenHash: null },
            });
            if (converted.count !== 1) throw new AppError(400, "INVALID_TOKEN");
            await db.pendingRegistration.updateMany({
              where: { email: pending.email, id: { not: pending.id }, tokenHash: { not: null } },
              data: { tokenHash: null },
            });
            return { activated: false, passwordRequired: false, registrationReference };
          }
          const consumed = await db.pendingRegistration.deleteMany({ where: { id: pending.id, tokenHash, expiresAt: { gt: new Date() } } });
          if (consumed.count !== 1) throw new AppError(400, "INVALID_TOKEN");
          const user = await createEmailAccount(db, { email: pending.email, passwordHash, emailVerifiedAt: now });
          await claimName(db, pending.mztName.name, { userId: user.id });
          await db.pendingRegistration.deleteMany({ where: { email: pending.email } });
          return { activated: true, passwordRequired: false };
        }
        const recorded = await db.pendingRegistration.updateMany({ where: {
          id: pending.id, tokenHash, expiresAt: { gt: now },
        }, data: { tokenHash: null, emailVerifiedAt: now } });
        if (recorded.count !== 1) throw new AppError(400, "INVALID_TOKEN");
        // Keep the claimant's application and password for the independent approval.
        await db.pendingRegistration.updateMany({
          where: { email: pending.email, id: { not: pending.id }, tokenHash: { not: null } }, data: { tokenHash: null },
        });
        return;
      }
      const record = await db.verificationToken.findUnique({ where: { tokenHash } });
      if (!record?.email || record.type !== "VERIFY_EMAIL" || record.usedAt || record.expiresAt <= now)
        throw new AppError(400, "INVALID_TOKEN");
      await lockRegistration(db, record.email);
      const owner = await lockIdentityOwner(db, record.userId);
      const changing = !!owner?.emailVerifiedAt && owner.email !== record.email;
      if (!owner || owner.role !== "USER" || owner.status !== "ACTIVE" ||
          (changing ? !record.familyId : !!owner.emailVerifiedAt || !!owner.email && owner.email !== record.email)) throw new AppError(400, "INVALID_TOKEN");
      if (record.familyId) {
        if (!claims) throw new AppError(401, "UNAUTHENTICATED");
        if (claims.sid !== record.familyId || claims.userId !== owner.id) throw new AppError(401, "VERIFICATION_SESSION_REQUIRED");
        await requireLiveFamily(claims, db);
        await authorizeChange(db, claims, changing ? "CHANGE_EMAIL" : "VERIFY_EMAIL", "EMAIL");
        if (owner.email !== record.email && (await emailInUse(db, record.email) ||
            await db.pendingRegistration.findFirst({ where: { email: record.email, expiresAt: { gt: now } } })))
          throw new AppError(400, "INVALID_TOKEN");
        await stageContact(db, claims, "email", record.email);
      }
      const used = await db.verificationToken.updateMany({
        where: { id: record.id, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now },
      });
      if (used.count !== 1) throw new AppError(400, "INVALID_TOKEN");
      await db.user.update({ where: { id: owner.id }, data: {
        email: record.email, emailVerifiedAt: now,
      } });
      await db.authIdentity.updateMany({
        where: { userId: owner.id, provider: "EMAIL" }, data: { providerId: record.email, verifiedAt: now },
      });
      if (record.familyId && claims) {
        await retireSecurityIntents(db, owner.id);
        await revokeOtherDevices(claims, db);
        if (changing) notify = await securityNotice(db, owner, log);
      }
    });
    notify?.();
    return result;
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError(400, "INVALID_TOKEN");
    throw err;
  }
}

export async function requestEmailVerification(email: string, ctx: AuthContext, confirmation?: { claims: AuthClaims; id: string }) {
  if (!emailAvailable) {
    if (confirmation) throw new AppError(503, "EMAIL_UNAVAILABLE");
    return;
  }
  if (!await consumeMailBudget(email, "verify")) {
    if (confirmation) throw new AppError(429, "RATE_LIMIT_EXCEEDED");
    return;
  }
  const candidate = confirmation ? { id: confirmation.claims.userId } : await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (!candidate) return;
  const token = generateToken();
  const mail = verifyEmailMail(email, token);
  const issued = await prisma.$transaction(async db => {
    await lockRegistrationPolicy(db);
    const owner = await lockIdentityOwner(db, candidate.id);
    const changing = !!owner?.emailVerifiedAt && owner.email !== email;
    if (!owner || owner.role !== "USER" || owner.status !== "ACTIVE" ||
        (changing ? !confirmation : !!owner.emailVerifiedAt || (confirmation ? !!owner.email && owner.email !== email : owner.email !== email))) return false;
    if (confirmation) {
      await requireLiveFamily(confirmation.claims, db);
      const purpose = changing ? "CHANGE_EMAIL:" + sha256(email) : "VERIFY_EMAIL";
      await authorizeChange(db, confirmation.claims, purpose, "EMAIL");
      if (!(await consumeProof(db, confirmation.claims, confirmation.id, "EMAIL", purpose)).count)
        throw new AppError(403, "REAUTH_REQUIRED");
    }
    const now = new Date();
    const expiresAt = new Date(+now + VERIFY_TTL_MS);
    const familyId = confirmation?.claims.sid ?? null;
    await db.verificationToken.updateMany({
      where: { userId: owner.id, type: "VERIFY_EMAIL", familyId, usedAt: null }, data: { usedAt: now },
    });
    await db.verificationToken.create({ data: { userId: owner.id, type: "VERIFY_EMAIL", familyId, email, tokenHash: sha256(token), expiresAt } });
    await enqueueMail(db, mail, expiresAt);
    return true;
  });
  if (!issued && confirmation) throw new AppError(409, "EMAIL_UPDATE_UNAVAILABLE");
  if (issued && !env.MAIL_QUEUE_KEY) void sendMail(ctx.log, mail);
}

export async function setEmailPassword(claims: AuthClaims, confirmationId: string, password: string, log?: FastifyBaseLogger) {
  const passwordHash = await hashPassword(password);
  const notify = await prisma.$transaction(async db => {
    const owner = await lockIdentityOwner(db, claims.userId);
    await requireLiveFamily(claims, db);
    if (!owner?.email || !owner.emailVerifiedAt) throw new AppError(409, "EMAIL_NOT_VERIFIED");
    if (!(await consumeProof(db, claims, confirmationId, "EMAIL", "SET_PASSWORD")).count)
      throw new AppError(403, "REAUTH_REQUIRED");
    await db.authIdentity.upsert({
      where: { userId_provider: { userId: owner.id, provider: "EMAIL" } },
      create: { userId: owner.id, provider: "EMAIL", providerId: owner.email, passwordHash, verifiedAt: owner.emailVerifiedAt },
      update: { passwordHash, passwordRecoveryRequired: false },
    });
    await db.user.update({ where: { id: owner.id }, data: { emailLoginDisabled: false } });
    await db.verificationToken.updateMany({ where: { userId: owner.id, usedAt: null }, data: { usedAt: new Date() } });
    await revokeAllUserSessions(owner.id, db);
    return securityNotice(db, owner, log);
  });
  notify?.();
}

export function createEmailAccount(db: Prisma.TransactionClient, input: {
  email: string; passwordHash: string; emailVerifiedAt?: Date; displayName?: string;
  activationRequired?: boolean; manualActivatedAt?: Date;
}) {
  const { passwordHash, ...user } = input;
  return db.user.create({ data: { ...user, identities: { create: {
    provider: "EMAIL", providerId: user.email, passwordHash, verifiedAt: user.emailVerifiedAt,
  } } }, select: { id: true } });
}

// ───────────── Вход ─────────────
export async function login(
  { email, password }: LoginInput,
  ctx: AuthContext,
): Promise<{ user: PublicUser } & IssuedTokens> {
  const identity = await prisma.authIdentity.findUnique({
    where: { provider_providerId: { provider: "EMAIL", providerId: email } },
    include: { user: true },
  });

  let valid = false;
  if (identity?.passwordHash) {
    valid = await verifyPassword(identity.passwordHash, password);
  } else {
    await verifyAgainstDummy(password);
  }
  // одна и та же ошибка для «нет аккаунта» и «неверный пароль»
  if (!identity || !valid) throw new AppError(401, "INVALID_CREDENTIALS");

  return prisma.$transaction(async db => {
    const owner = await lockIdentityOwner(db, identity.userId);
    if (owner?.status !== "ACTIVE" || owner.role !== "USER" || owner.emailLoginDisabled) throw new AppError(403, "ACCOUNT_BLOCKED");
    const current = await db.authIdentity.findUnique({ where: { id: identity.id } });
    if (!current || current.providerId !== email || current.passwordHash !== identity.passwordHash) throw new AppError(401, "INVALID_CREDENTIALS");
    if (owner.activationRequired) throw new AppError(403, "ACTIVATION_PENDING");
    const tokens = await createSession(owner, { ip: ctx.ip, userAgent: ctx.userAgent, loginMethod: "EMAIL" }, db);
    return { user: toPublicUser(owner), ...tokens };
  });
}

// ───────────── Сброс пароля ─────────────
export async function invalidatePasswordResets(db: Prisma.TransactionClient, userId: string, now: Date) {
  await db.verificationToken.updateMany({ where: { userId, type: "PASSWORD_RESET", usedAt: null }, data: { usedAt: now } });
}

// Both callers hold the customer row lock and use the same one-time recovery flow.
export async function issuePasswordReset(db: Prisma.TransactionClient, userId: string, email: string, now: Date) {
  const token = generateToken();
  const expiresAt = new Date(+now + RESET_TTL_MS);
  await invalidatePasswordResets(db, userId, now);
  await db.verificationToken.create({
    data: { userId, type: "PASSWORD_RESET", email, tokenHash: sha256(token), expiresAt }, select: { id: true },
  });
  const mail = resetPasswordMail(email, token);
  await enqueueMail(db, mail, expiresAt);
  return mail;
}

export async function forgotPassword({ email }: ForgotPasswordInput, ctx: AuthContext): Promise<void> {
  if (!emailAvailable || !await consumeMailBudget(email, "reset")) return;
  const candidate = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (!candidate) return;
  const mail = await prisma.$transaction(async db => {
    const user = await lockIdentityOwner(db, candidate.id);
    if (!user || user.role !== "USER" || user.status !== "ACTIVE" || user.email !== email ||
        !user.emailVerifiedAt || user.emailLoginDisabled) return;
    return issuePasswordReset(db, user.id, email, new Date());
  });
  if (mail && !env.MAIL_QUEUE_KEY) void sendMail(ctx.log, mail);
}

export async function resetPassword({ token, password }: ResetPasswordInput): Promise<void> {
  const passwordHash = await hashPassword(password);
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    const record = await tx.verificationToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!record || record.type !== "PASSWORD_RESET" || record.usedAt || record.expiresAt <= now) {
      throw new AppError(400, "INVALID_TOKEN");
    }
    const user = await lockIdentityOwner(tx, record.userId);
    if (!user?.email || !user.emailVerifiedAt || user.role !== "USER" || user.status !== "ACTIVE" ||
        user.emailLoginDisabled || record.email && record.email !== user.email) throw new AppError(400, "INVALID_TOKEN");
    const consumed = await tx.verificationToken.updateMany({
      where: { id: record.id, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: now },
    });
    if (consumed.count !== 1) throw new AppError(400, "INVALID_TOKEN");

    // upsert: пользователь, пришедший через Google/Telegram, получает вход по паролю
    await tx.authIdentity.upsert({
      where: { userId_provider: { userId: user.id, provider: "EMAIL" } },
      create: { userId: user.id, provider: "EMAIL", providerId: user.email, passwordHash, verifiedAt: now },
      update: { passwordHash, passwordRecoveryRequired: false },
    });
    await revokeCustomerRecoveryAccess(user.id, tx);
  });
}

// ───────────── Текущий пользователь ─────────────
export async function getCurrentUser(userId: string): Promise<PublicUser> {
  const [user] = await prisma.$queryRaw<Array<Pick<User, "id" | "email" | "emailVerifiedAt" | "role" | "status" | "mztNameRequired"> &
    { name: string | null }>>`
    SELECT u.id, u.email, u."emailVerifiedAt", u.role::text, u.status::text, u."mztNameRequired", n.name
    FROM "User" u LEFT JOIN "MztName" n ON n."userId" = u.id WHERE u.id = ${userId}`;
  if (!user) throw new AppError(401, "UNAUTHENTICATED");
  if (user.status !== "ACTIVE") throw new AppError(403, "ACCOUNT_BLOCKED");
  return { ...toPublicUser(user), mztName: user.name, mztNameRequired: user.mztNameRequired && user.name === null };
}

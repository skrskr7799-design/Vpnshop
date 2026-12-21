import type { FastifyBaseLogger } from "fastify";
import { securityNotice } from "../auth/security-notice";
import { stageContact } from "../auth/contact-transition";
import { automatic, authorizeChange, permissions, retireSecurityIntents } from "../auth/identity-policy";
import { requireRegistration } from "../auth/registration-policy";
import type { AuthProvider, Prisma, User } from "@prisma/client";
import { isUniqueViolation } from "../../lib/db-errors";
import { AppError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { lockIdentityOwner, requireLiveFamily, revokeOtherDevices } from "../auth/session.service";
import type { AuthClaims } from "../auth/jwt";
import type { ProviderProfile } from "./oauth.types";

const findIdentity = (provider: AuthProvider, providerId: string) =>
  prisma.authIdentity.findUnique({
    where: { provider_providerId: { provider, providerId } },
    include: { user: true },
  });

export async function loginWithProfile(provider: AuthProvider, profile: ProviderProfile): Promise<User> {
  const existing = await findIdentity(provider, profile.providerId);
  if (existing?.loginDetached) throw new AppError(403, "ACCOUNT_BLOCKED");
  if (existing) return assertActive(existing.user);

  // The signed subject authenticates the account. Only authoritative proof can
  // claim an address. Other addresses can be added through email verification.
  const email = profile.emailVerified ? profile.email : null;
  const now = new Date();

  try {
    const user = await prisma.$transaction(async (tx) => {
      if (provider !== "GOOGLE" && provider !== "TELEGRAM") throw new AppError(400, "INVALID_PROVIDER");
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${"oauth-subject:" + provider + ":" + profile.providerId}, 0))`;
      const current = await tx.authIdentity.findUnique({ where: { provider_providerId: { provider, providerId: profile.providerId } },
        include: { user: true } });
      if (current?.loginDetached) throw new AppError(403, "ACCOUNT_BLOCKED");
      if (current) return current.user;
      await requireRegistration(tx, provider === "GOOGLE" ? "google" : "telegram");
      const byEmail = email ? await tx.user.findUnique({ where: { email } }) : null;
      if (byEmail) throw new AppError(409, "EXPLICIT_LINK_REQUIRED");
      return tx.user.create({
        data: {
          email,
          activationRequired: !await automatic(tx, provider === "GOOGLE" ? "google" : "telegram"),
          mztNameRequired: true,
          emailVerifiedAt: email ? now : null,
          identities: { create: { provider, providerId: profile.providerId, verifiedAt: now } },
        },
      });
    });
    return assertActive(user);
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // Параллельный вход мог уже создать эту привязку
    const raced = await findIdentity(provider, profile.providerId);
    if (raced?.loginDetached) throw new AppError(403, "ACCOUNT_BLOCKED");
    if (raced) return assertActive(raced.user);
    // У пользователя с этим email уже подключён другой аккаунт этого сервиса
    throw new AppError(409, "EXPLICIT_LINK_REQUIRED");
  }
}

// Привязка внешнего аккаунта к уже вошедшему пользователю.
export async function linkProfile(claims: AuthClaims, provider: AuthProvider, profile: ProviderProfile, state?: string, replace = false, log?: FastifyBaseLogger): Promise<void> {
  try {
    const notify = await prisma.$transaction(async db => {
      await authorizeChange(db, claims, replace ? "REPLACE" : "LINK", provider);
      const user = await lockIdentityOwner(db, claims.userId);
      await requireLiveFamily(claims, db);
      const flow = state ? await requireConsumedFlow(db, claims, state, "link") : undefined;
      if (replace && (provider !== "TELEGRAM" || flow?.purpose !== "REPLACE" || flow.provider !== "telegram"))
        throw new AppError(403, "OAUTH_STATE");
      if (!user) throw new AppError(401, "UNAUTHENTICATED");
      const existing = await db.authIdentity.findUnique({
        where: { provider_providerId: { provider, providerId: profile.providerId } },
      });
      if (existing && existing.userId !== user.id) throw new AppError(409, "IDENTITY_TAKEN");
      // REPLACE must introduce a different subject. Re-enabling a detached
      // subject is LINK, even if the caller independently has REPLACE permission.
      if (replace && existing) throw new AppError(409, "PROVIDER_ALREADY_LINKED");
      if (existing && !existing.loginDetached) return;
      const previous = await db.authIdentity.findUnique({ where: { userId_provider: { userId: user.id, provider } } });
      if (!existing?.loginDetached && !!previous !== replace) {
        throw new AppError(409, "PROVIDER_ALREADY_LINKED");
      }
      const now = new Date();
      if (provider === "TELEGRAM" && !existing) await stageContact(db, claims, "telegramId", profile.providerId);
      if (previous) await db.authIdentity.update({ where: { id: previous.id }, data: { loginDetached: false, providerId: profile.providerId, verifiedAt: now } });
      else await db.authIdentity.create({ data: { userId: user.id, provider, providerId: profile.providerId, verifiedAt: now } });
      if (profile.email && profile.emailVerified && !user.emailVerifiedAt && (await permissions(db, claims)).addEmail && (user.email === profile.email || !user.email &&
          !await db.user.findUnique({ where: { email: profile.email } }))) {
        await stageContact(db, claims, "email", profile.email);
        await db.user.update({ where: { id: user.id }, data: { email: profile.email, emailVerifiedAt: now } });
      }
      await retireSecurityIntents(db, user.id);
      await revokeOtherDevices(claims, db);
      return securityNotice(db, user, log);
    });
    notify?.();
  } catch (err) {
    if (isUniqueViolation(err)) throw new AppError(409, "LINK_CONFLICT");
    throw err;
  }
}

export function consumeProof(db: Prisma.TransactionClient, claims: AuthClaims, id: string, target: AuthProvider, purpose: string) {
  const now = new Date();
  return db.identityProof.updateMany({
    where: { id, familyId: claims.sid, target, purpose, usedAt: null, expiresAt: { gt: now } }, data: { usedAt: now },
  });
}

export async function listLinkedProviders(userId: string): Promise<AuthProvider[]> {
  const identities = await prisma.authIdentity.findMany({ where: { userId, loginDetached: false }, select: { provider: true } });
  return identities.map((i) => i.provider);
}

function assertActive(user: User): User {
  if (user.status !== "ACTIVE" || user.role !== "USER") throw new AppError(403, "ACCOUNT_BLOCKED");
  if (user.activationRequired) throw new AppError(403, "ACTIVATION_PENDING");
  return user;
}

export async function requireConsumedFlow(db: Prisma.TransactionClient, claims: AuthClaims, state: string, mode: "link" | "reauth") {
  const flow = await db.oAuthFlow.findFirst({
    where: { state, familyId: claims.sid, mode, expiresAt: { gt: new Date() }, consumedAt: { not: null } },
    select: { state: true, provider: true, purpose: true },
  });
  if (!flow) throw new AppError(403, "OAUTH_STATE");
  return flow;
}

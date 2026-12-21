import type { AuthProvider, OAuthFlow, Prisma } from "@prisma/client";
import { emailField, AUTH_PROVIDERS, checkoutKeySchema, type OAuthProviderId } from "@vpn/shared";
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { emailAvailable, env } from "../../config/env";
import { generateToken, sha256 } from "../../lib/crypto";
import { AppError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { observeOAuthCallback } from "../../lib/telemetry";
import { authenticate } from "../auth/authenticate";
import { ACCESS_COOKIE, REFRESH_COOKIE } from "../auth/auth.constants";
import { verifyAccessToken } from "../auth/jwt";
import { setAuthCookies } from "../auth/cookies";
import { verifyAgainstDummy, verifyPassword } from "../auth/password";
import { createSession, lockIdentityOwner, requireLiveFamily, revokeOtherDevices } from "../auth/session.service";
import { checkFlowCookieCapacity, clearFlowCookie, FLOW_TTL_MS, readFlowCookie, setFlowCookie } from "./flow-cookie";
import { buildAuthorizationUrl, exchangeCode, verifyIdToken } from "./oidc";
import { securityNotice } from "../auth/security-notice";
import { authorizeChange, permissions, retireSecurityIntents } from "../auth/identity-policy";
import { consumeProof, linkProfile, loginWithProfile, requireConsumedFlow } from "./oauth.service";
import type { OAuthProvider, ProviderMap } from "./oauth.types";
import { codeChallengeFromVerifier, generateCodeVerifier } from "./pkce";
import { realmConfig } from "../passkeys/passkey.service";
import { sanitizeReturnTo } from "./return-to";

const limit = (max: number, timeWindow: string) => ({ config: { rateLimit: { max, timeWindow } } });
const callbackQuery = z.object({
  code: z.string().max(2048).optional(), state: z.string().max(128).optional(), error: z.string().max(200).optional(),
});
const proofCommand = z.strictObject({ confirmationId: z.uuid() });
const linkCommand = proofCommand.extend({ replace: z.boolean().optional(), returnTo: z.string().max(512).optional() });
const reauthCommand = z.strictObject({
  destination: emailField.optional(), target: z.enum(AUTH_PROVIDERS), purpose: z.enum(["REPLACE", "CHANGE_EMAIL", "LINK", "UNLINK", "VERIFY_EMAIL", "SET_PASSWORD", "PASSKEY_ENROLL", "PASSKEY_REMOVE"]), keyId: z.uuid().optional(), method: z.enum(AUTH_PROVIDERS), password: z.string().max(128).optional(),
}).refine(value => (value.method === "EMAIL") === !!value.password && (value.purpose === "PASSKEY_REMOVE") === !!value.keyId);

const redirectUriFor = (provider: OAuthProvider) => new URL(`/api/auth/oauth/${provider.id}/callback`, env.WEB_ORIGIN).toString();
const toWeb = (reply: FastifyReply, path: string, query: Record<string, string> = {}) => {
  const url = new URL(path, env.WEB_ORIGIN);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  return reply.redirect(url.toString());
};
const newBrowser = (req: FastifyRequest) => {
  checkFlowCookieCapacity(req);
  return generateToken();
};
// A login redirect may create a new identity only in a browser without a live session.
export async function requireGuest(req: FastifyRequest) {
  const access = req.cookies[ACCESS_COOKIE];
  const claims = access ? await verifyAccessToken(access) : null;
  const refresh = req.cookies[REFRESH_COOKIE];
  const now = new Date();
  const current = await prisma.sessionFamily.findFirst({
    where: {
      revokedAt: null, expiresAt: { gt: now }, user: { status: "ACTIVE", role: "USER" },
      OR: [
        ...(claims ? [{ id: claims.sid, userId: claims.userId }] : []),
        ...(refresh ? [{ refreshTokens: { some: { tokenHash: sha256(refresh), revokedAt: null, expiresAt: { gt: now } } } }] : []),
      ],
    },
    select: { id: true },
  });
  if (current) throw new AppError(409, "ALREADY_SIGNED_IN");
}
const proofExpiry = () => new Date(Date.now() + 5 * 60_000);

function begin(db: Prisma.TransactionClient, provider: OAuthProvider, browser: string,
  extras: Pick<Prisma.OAuthFlowUncheckedCreateInput, "mode" | "returnTo" | "familyId" | "target" | "purpose" | "requestKeyHash" | "fingerprint" | "proofId">,
) {
  return db.oAuthFlow.create({ data: {
    ...extras, state: generateToken(), verifier: generateCodeVerifier(), browserHash: sha256(browser), provider: provider.id,
    nonce: provider.useNonce ? generateToken() : null, expiresAt: new Date(Date.now() + FLOW_TTL_MS),
  } });
}
function authorize(provider: OAuthProvider, flow: OAuthFlow) {
  const url = new URL(buildAuthorizationUrl(provider, {
    redirectUri: redirectUriFor(provider), state: flow.state,
    codeChallenge: codeChallengeFromVerifier(flow.verifier), nonce: flow.nonce ?? undefined,
  }));
  if (flow.mode === "reauth" || flow.purpose === "REPLACE") url.searchParams.set("max_age", "0");
  return { authorizeUrl: url.href, expiresAt: flow.expiresAt };
}

const validIdentity = (identity: { provider: AuthProvider; verifiedAt: Date | null; passwordHash: string | null; passwordRecoveryRequired: boolean }, providers: ProviderMap) =>
  identity.provider === "EMAIL" ? !!identity.passwordHash && !identity.passwordRecoveryRequired :
    !!identity.verifiedAt && providers.has(identity.provider.toLowerCase() as OAuthProviderId);

export const oauthRoutes: FastifyPluginAsync<{ providers: ProviderMap }> = async (app, { providers }) => {
  app.addHook("onRequest", async (_req, reply) => {
    reply.header("Cache-Control", "private, no-store").header("Referrer-Policy", "no-referrer");
  });
  const resolveProvider = (id: string) => {
    const provider = providers.get(id as OAuthProviderId);
    if (!provider) throw new AppError(404, "PROVIDER_DISABLED");
    return provider;
  };
  const providerParam = (req: FastifyRequest) => (req.params as { provider: string }).provider;

  app.get("/providers", async () => ({
    providers: { google: providers.has("google"), telegram: providers.has("telegram") }, emailAvailable,
  }));

  app.get("/identities", { preHandler: authenticate }, async req => {
    const all = await prisma.authIdentity.findMany({ where: { userId: req.auth!.userId } });
    const rows = all.filter(row => !row.loginDetached);
    const telegramDetached = all.some(row => row.provider === "TELEGRAM" && row.loginDetached);
    const usable = rows.filter(row => validIdentity(row, providers)).length;
    const subscription = await prisma.subscription.findUnique({ where: { userId: req.auth!.userId },
      select: { panelBinding: { select: { contactTransition: true } } } });
    const transition = subscription?.panelBinding?.contactTransition as { status?: string } | null;
    const allowed = await permissions(prisma, req.auth!);
    allowed.linkGoogle &&= providers.has("google");
    allowed.linkTelegram &&= providers.has("telegram");
    allowed.replaceTelegram &&= providers.has("telegram");
    allowed.addEmail &&= emailAvailable;
    allowed.changeEmail &&= emailAvailable;
    return { permissions: allowed, contactState: transition?.status, ...(telegramDetached && { telegramDetached }), providers: rows.map(row => row.provider), identities: rows.map(row => ({
      provider: row.provider, verified: !!row.verifiedAt, usable: validIdentity(row, providers),
      canUnlink: allowed.unlink && usable - Number(validIdentity(row, providers)) > 0, addedAt: row.createdAt,
    })) };
  });

  app.get("/:provider/start", limit(30, "1 minute"), async (req, reply) => {
    const provider = resolveProvider(providerParam(req));
    await requireGuest(req);
    const browser = newBrowser(req);
    const flow = await begin(prisma, provider, browser, {
      mode: "login", returnTo: sanitizeReturnTo((req.query as { returnTo?: unknown }).returnTo),
    });
    setFlowCookie(reply, provider.id, flow.state, browser);
    return reply.redirect(authorize(provider, flow).authorizeUrl);
  });

  app.get("/reauth", { preHandler: authenticate }, async req => ({
    confirmations: (await prisma.identityProof.findMany({
      where: { familyId: req.auth!.sid, usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { expiresAt: "desc" }, take: 10, select: { id: true, target: true, purpose: true, expiresAt: true },
    })).map(row => row.purpose.startsWith("CHANGE_EMAIL:") ? { ...row, purpose: "CHANGE_EMAIL" } : row),
  }));

  app.post("/reauth", { ...limit(8, "1 minute"), preHandler: authenticate }, async (req, reply) => {
    const input = reauthCommand.parse(req.body);
    if (input.purpose === "REPLACE" && input.target !== "TELEGRAM") throw new AppError(403, "REAUTH_REQUIRED");
    if (["CHANGE_EMAIL", "VERIFY_EMAIL", "SET_PASSWORD"].includes(input.purpose) && input.target !== "EMAIL") throw new AppError(403, "REAUTH_REQUIRED");
    if (input.purpose === "PASSKEY_ENROLL" || input.purpose === "PASSKEY_REMOVE") {
      realmConfig("CUSTOMER");
      if (input.target !== "EMAIL") throw new AppError(403, "REAUTH_REQUIRED");
    }
    if ((input.purpose === "CHANGE_EMAIL") !== !!input.destination) throw new AppError(403, "REAUTH_REQUIRED");
    const purpose = input.destination ? "CHANGE_EMAIL:" + sha256(input.destination.toLowerCase()) :
      input.purpose === "PASSKEY_REMOVE" ? `PASSKEY_REMOVE:${input.keyId}` : input.purpose;
    if (input.purpose === "UNLINK" && input.target === input.method) throw new AppError(403, "REAUTH_REQUIRED");
    if ((input.purpose === "REPLACE" || input.purpose === "LINK") && input.target !== "EMAIL")
      resolveProvider(input.target.toLowerCase());
    if ((input.purpose === "CHANGE_EMAIL" || input.purpose === "VERIFY_EMAIL") && !emailAvailable)
      throw new AppError(503, "EMAIL_UNAVAILABLE");
    const claims = req.auth!;
    const before = await prisma.authIdentity.findUnique({
      where: { userId_provider: { userId: claims.userId, provider: input.method } },
    });
    if (input.method === "EMAIL") {
      const matches = before?.passwordHash ? await verifyPassword(before.passwordHash, input.password!) :
        (await verifyAgainstDummy(input.password!), false);
      if (!matches || !before) throw new AppError(403, "REAUTH_FAILED");
      return prisma.$transaction(async db => {
        await authorizeChange(db, claims, purpose, input.target);
        await lockIdentityOwner(db, claims.userId);
        const { user } = await requireLiveFamily(claims, db);
        if (user.emailLoginDisabled || before.passwordRecoveryRequired) throw new AppError(403, "REAUTH_FAILED");
        const identity = await db.authIdentity.findUnique({ where: { id: before.id } });
        if (!identity || identity.passwordHash !== before.passwordHash) throw new AppError(403, "REAUTH_FAILED");
        const proof = await db.identityProof.create({
          data: { familyId: claims.sid, target: input.target, purpose, expiresAt: proofExpiry() },
        });
        return { confirmationId: proof.id, expiresAt: proof.expiresAt };
      });
    }
    const provider = resolveProvider(input.method.toLowerCase());
    if (!before?.verifiedAt || before.loginDetached) throw new AppError(403, "REAUTH_FAILED");
    const browser = newBrowser(req);
    const flow = await prisma.$transaction(async db => {
      await authorizeChange(db, claims, purpose, input.target);
      await lockIdentityOwner(db, claims.userId);
      await requireLiveFamily(claims, db);
      return begin(db, provider, browser, { mode: "reauth", familyId: claims.sid, target: input.target, purpose });
    });
    setFlowCookie(reply, provider.id, flow.state, browser);
    return reply.code(202).send(authorize(provider, flow));
  });

  app.post("/:provider/link", { ...limit(10, "1 minute"), preHandler: authenticate }, async (req, reply) => {
    const provider = resolveProvider(providerParam(req));
    const input = linkCommand.parse(req.body);
    const claims = req.auth!;
    const key = sha256(checkoutKeySchema.parse(req.headers["idempotency-key"]));
    const returnTo = sanitizeReturnTo(input.returnTo);
    if (input.replace && provider.authProvider !== "TELEGRAM") throw new AppError(403, "REAUTH_REQUIRED");
    const purpose = input.replace ? "REPLACE" : "LINK";
    const fingerprint = sha256(JSON.stringify([input.confirmationId, returnTo, purpose]));
    const { flow, browser } = await prisma.$transaction(async db => {
      await authorizeChange(db, claims, purpose, provider.authProvider);
      await lockIdentityOwner(db, claims.userId);
      await requireLiveFamily(claims, db);
      const existing = await db.oAuthFlow.findUnique({ where: { familyId_provider_requestKeyHash: {
        familyId: claims.sid, provider: provider.id, requestKeyHash: key,
      } } });
      if (existing && existing.fingerprint !== fingerprint) throw new AppError(409, "IDEMPOTENCY_CONFLICT");
      if (existing) {
        const browser = readFlowCookie(req, provider.id, existing.state);
        if (!browser || existing.browserHash !== sha256(browser) || existing.consumedAt || existing.expiresAt <= new Date()) {
          throw new AppError(409, "OAUTH_STATE");
        }
        return { flow: existing, browser };
      }
      const browser = newBrowser(req);
      if (!(await consumeProof(db, claims, input.confirmationId, provider.authProvider, purpose)).count) {
        throw new AppError(403, "REAUTH_REQUIRED");
      }
      const flow = await begin(db, provider, browser, {
        mode: "link", purpose, familyId: claims.sid, returnTo, proofId: input.confirmationId, requestKeyHash: key, fingerprint,
      });
      return { flow, browser };
    });
    setFlowCookie(reply, provider.id, flow.state, browser);
    return authorize(provider, flow);
  });

  app.delete("/identities/:provider", { ...limit(10, "1 minute"), preHandler: authenticate }, async (req, reply) => {
    const provider = z.enum(AUTH_PROVIDERS).parse(providerParam(req));
    const { confirmationId } = proofCommand.parse(req.body);
    const claims = req.auth!;
    const notify = await prisma.$transaction(async db => {
      await authorizeChange(db, claims, "UNLINK", provider);
      await lockIdentityOwner(db, claims.userId);
      const { user } = await requireLiveFamily(claims, db);
      const rows = await db.authIdentity.findMany({ where: { userId: claims.userId, loginDetached: false } });
      const target = rows.find(row => row.provider === provider);
      if (!target) throw new AppError(404, "NOT_FOUND");
      if (!rows.some(row => row.id !== target.id && validIdentity(row, providers))) throw new AppError(409, "LAST_LOGIN_METHOD");
      if (!(await consumeProof(db, claims, confirmationId, provider, "UNLINK")).count) throw new AppError(403, "REAUTH_REQUIRED");
      const binding = provider === "TELEGRAM" && (await db.subscription.findUnique({ where: { userId: user.id },
        select: { panelBinding: { select: { remoteUserId: true, createDispatched: true } } } }))?.panelBinding;
      await retireSecurityIntents(db, user.id);
      if (binding && (binding.remoteUserId || binding.createDispatched))
        await db.authIdentity.update({ where: { id: target.id }, data: { loginDetached: true } });
      else await db.authIdentity.delete({ where: { id: target.id } });
      await revokeOtherDevices(claims, db);
      if (provider === "EMAIL") await db.user.update({ where: { id: claims.userId }, data: { emailLoginDisabled: true } });
      return securityNotice(db, user, req.log);
    });
    notify?.();
    return reply.code(204).send();
  });

  app.get("/:provider/callback", limit(30, "1 minute"), async (req, reply) => {
    const provider = resolveProvider(providerParam(req));
    let failurePath = "/login";
    let mode: "login" | "link" | "reauth" | undefined;
    let checkpoint: "exchange" | "validate_token" | "local_completion" | undefined;
    const complete = (path: string, query: Record<string, string>) => {
      if (mode) observeOAuthCallback(req, provider.id, mode, "local_completion", "success");
      return toWeb(reply, path, query);
    };
    try {
      const { code, state, error } = callbackQuery.parse(req.query);
      if (!state || (!code && !error)) throw new AppError(400, "OAUTH_STATE");
      const browser = readFlowCookie(req, provider.id, state);
      if (!browser) throw new AppError(400, "OAUTH_STATE");
      const now = new Date();
      const flow = await prisma.oAuthFlow.findFirst({ where: {
        state, provider: provider.id, browserHash: sha256(browser), expiresAt: { gt: now }, consumedAt: null,
      } });
      if (!flow || !(await prisma.oAuthFlow.updateMany({
        where: { state, provider: provider.id, browserHash: flow.browserHash, consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now, verifier: "", nonce: null, browserHash: "" },
      })).count) throw new AppError(400, "OAUTH_STATE");
      clearFlowCookie(reply, provider.id, state);
      if (flow.familyId) {
        failurePath = "/account/security";
        await authenticate(req);
        if (req.auth!.sid !== flow.familyId) throw new AppError(403, "OAUTH_STATE");
      }
      if (flow.mode === "login") await requireGuest(req);
      if (error || !code) throw new AppError(400, "OAUTH_DENIED");
      if (flow.mode !== "login" && flow.mode !== "link" && flow.mode !== "reauth") throw new AppError(400, "OAUTH_STATE");
      mode = flow.mode;
      checkpoint = "exchange";
      const idToken = await exchangeCode(provider, { redirectUri: redirectUriFor(provider), code, codeVerifier: flow.verifier });
      checkpoint = "validate_token";
      const claims = await verifyIdToken(provider, idToken, { nonce: flow.nonce ?? undefined });
      const profile = provider.toProfile(claims);
      checkpoint = "local_completion";
      if (flow.mode === "link") {
        if (flow.purpose === "REPLACE" && (provider.authProvider !== "TELEGRAM" ||
            typeof claims.auth_time !== "number" || !Number.isSafeInteger(claims.auth_time) ||
            claims.auth_time * 1000 < +flow.expiresAt - FLOW_TTL_MS || claims.auth_time * 1000 > Date.now()))
          throw new AppError(403, "TELEGRAM_FRESH_PROOF_UNAVAILABLE");
        await linkProfile(req.auth!, provider.authProvider, profile, flow.state, flow.purpose === "REPLACE", req.log);
        return complete(flow.returnTo ?? "/account/security", { linked: provider.id });
      }
      if (flow.mode === "reauth" && flow.target && flow.purpose) {
        const authTime = typeof claims.auth_time === "number" ? claims.auth_time * 1000 : 0;
        if (provider.authProvider === "TELEGRAM" && (flow.purpose.startsWith("PASSKEY_") || flow.purpose === "REPLACE" || flow.purpose.startsWith("CHANGE_EMAIL:"))) {
          const startedAt = Math.ceil((+flow.expiresAt - FLOW_TTL_MS) / 1000);
          if (typeof claims.auth_time !== "number" || !Number.isSafeInteger(claims.auth_time) ||
              claims.auth_time < startedAt || authTime > +now) throw new AppError(403, "TELEGRAM_FRESH_PROOF_UNAVAILABLE");
        }
        if (!Number.isSafeInteger(authTime) || authTime < +flow.expiresAt - FLOW_TTL_MS - 30_000 ||
            authTime > Date.now() + 30_000) throw new AppError(403, "REAUTH_FAILED");
        const session = req.auth!;
        const target = flow.target;
        const purpose = flow.purpose;
        await prisma.$transaction(async db => {
          await authorizeChange(db, session, purpose, target);
          await lockIdentityOwner(db, session.userId);
          await requireLiveFamily(session, db);
          await requireConsumedFlow(db, session, flow.state, "reauth");
          const identity = await db.authIdentity.findUnique({ where: { userId_provider: { userId: session.userId, provider: provider.authProvider } } });
          if (!identity?.verifiedAt || identity.loginDetached || identity.providerId !== profile.providerId) throw new AppError(403, "REAUTH_FAILED");
          await db.identityProof.create({ data: { familyId: session.sid, target, purpose, expiresAt: proofExpiry() } });
        });
        return complete("/account/security", { reauth: "ok" });
      }
      if (flow.mode !== "login") throw new AppError(400, "OAUTH_STATE");

      const user = await loginWithProfile(provider.authProvider, profile);
      const tokens = await prisma.$transaction(async db => {
        await lockIdentityOwner(db, user.id);
        const identity = await db.authIdentity.findUnique({ where: { provider_providerId: {
          provider: provider.authProvider, providerId: profile.providerId,
        } } });
        if (identity?.userId !== user.id || identity.loginDetached) throw new AppError(403, "OAUTH_STATE");
        return createSession(user, { ip: req.ip, userAgent: req.headers["user-agent"], loginMethod: provider.authProvider }, db);
      });
      setAuthCookies(reply, tokens);
      return complete(flow.returnTo ?? "/account", { "signed-in-with": provider.id });
    } catch (err) {
      if (mode && checkpoint) observeOAuthCallback(req, provider.id, mode, checkpoint, "failure");
      if (err instanceof AppError) return toWeb(reply, failurePath, { error: err.code });
      if (err instanceof z.ZodError) return toWeb(reply, failurePath, { error: "OAUTH_STATE" });
      req.log.warn({ provider: provider.id }, "OAuth callback failed");
      return toWeb(reply, failurePath, { error: "OAUTH_FAILED" });
    }
  });
};

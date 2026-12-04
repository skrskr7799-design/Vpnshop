import type { Prisma } from "@prisma/client";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { sha256 } from "../../lib/crypto";
import { env } from "../../config/env";
import { AppError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { authenticate } from "../auth/authenticate";
import { clearAuthCookies, setAuthCookies } from "../auth/cookies";
import { verifyAccessToken } from "../auth/jwt";
import { createSession, lockIdentityOwner, requireLiveFamily, revokeAllUserSessions } from "../auth/session.service";
import { requireGuest } from "../oauth/oauth.routes";
import { consumeProof } from "../oauth/oauth.service";
import { configuredPasskeyRealm } from "./passkey-config";
import {
  addPasskeyDiagnostics, assertionOwner, changeKey, claimChallenge, enrollmentResponse, enrollOptions, invalidPasskey,
  keyParam, labelSchema, listKeys, loginOptions, loginResponse, passkeyRate, realmConfig, saveCredential, verifyAssertion,
} from "./passkey.service";

const proofBody = z.strictObject({ confirmationId: z.uuid() });
const realm = () => realmConfig("CUSTOMER");

async function linkedIdentityVersion(db: Prisma.TransactionClient, userId: string, emailLoginDisabled: boolean) {
  const identities = await db.authIdentity.findMany({ where: { userId }, select: { id: true }, orderBy: { id: "asc" } });
  return sha256(JSON.stringify([emailLoginDisabled, identities.map(row => row.id)]));
}

export const customerPasskeyRoutes: FastifyPluginAsync = async app => {
  addPasskeyDiagnostics(app);
  app.addHook("onRequest", async (req, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (req.routeOptions.url !== "/api/auth/passkeys/capability") realm();
  });
  app.get("/capability", async () => ({ enabled: !!configuredPasskeyRealm(env, "CUSTOMER") }));
  app.post("/login/options", passkeyRate(12), async (req, reply) => {
    await requireGuest(req);
    return loginOptions(req, reply, realm());
  });
  app.post("/login/finish", passkeyRate(12), async (req, reply) => {
    try {
      await requireGuest(req);
      const { flowId, response } = loginResponse.parse(req.body);
      const config = realm();
      const flow = await claimChallenge(req, config, flowId, "LOGIN");
      const userId = await assertionOwner(config, response);
      const tokens = await prisma.$transaction(async db => {
        const user = await lockIdentityOwner(db, userId);
        if (!user || user.role !== "USER" || user.status !== "ACTIVE" || user.activationRequired || user.mztNameRequired) throw invalidPasskey();
        await verifyAssertion(db, config, userId, flow.challenge, response);
        return createSession(user, { loginMethod: "PASSKEY", ip: req.ip, userAgent: req.headers["user-agent"] }, db);
      });
      const session = await verifyAccessToken(tokens.accessToken);
      if (!session) throw invalidPasskey();
      setAuthCookies(reply, tokens);
      req.log.info({ event: "customer.passkey.login" }, "Passkey login");
      return { sessionId: session.sid };
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 401) req.log.info({ event: "customer.passkey.denied" }, "Passkey login denied");
      throw error;
    }
  });

  app.get("/", { preHandler: authenticate }, async req => ({ items: await listKeys(realm(), req.auth!.userId) }));
  app.post("/register/options", { ...passkeyRate(8), preHandler: authenticate }, async (req, reply) => {
    const { confirmationId } = proofBody.parse(req.body);
    const auth = req.auth!;
    return prisma.$transaction(async db => {
      await lockIdentityOwner(db, auth.userId);
      const { user } = await requireLiveFamily(auth, db);
      if (user.mztNameRequired || !(await consumeProof(db, auth, confirmationId, "EMAIL", "PASSKEY_ENROLL")).count) {
        throw new AppError(403, "REAUTH_REQUIRED");
      }
      const policy = await linkedIdentityVersion(db, user.id, user.emailLoginDisabled);
      return enrollOptions(db, req, reply, realm(), { userId: auth.userId, sessionId: auth.sid, policy });
    });
  });
  app.post("/register/finish", { ...passkeyRate(8), preHandler: authenticate }, async req => {
    const input = enrollmentResponse.parse(req.body);
    const config = realm();
    const auth = req.auth!;
    const flow = await claimChallenge(req, config, input.flowId, "ENROLL", { userId: auth.userId, sessionId: auth.sid });
    const key = await prisma.$transaction(async db => {
      await lockIdentityOwner(db, auth.userId);
      const { user } = await requireLiveFamily(auth, db);
      if (user.mztNameRequired || flow.policy !== await linkedIdentityVersion(db, user.id, user.emailLoginDisabled)) throw invalidPasskey();
      return saveCredential(db, config, user.id, flow.challenge, input);
    });
    req.log.info({ event: "customer.passkey.enrolled" }, "Passkey enrolled");
    return key;
  });
  app.patch("/:id", { ...passkeyRate(12), preHandler: authenticate }, async (req, reply) => {
    const { id } = keyParam.parse(req.params);
    const change = z.strictObject({ label: labelSchema }).parse(req.body);
    const auth = req.auth!;
    await prisma.$transaction(async db => {
      await lockIdentityOwner(db, auth.userId);
      await requireLiveFamily(auth, db);
      await changeKey(db, realm(), auth.userId, id, change);
    });
    req.log.info({ event: "customer.passkey.renamed" }, "Passkey renamed");
    return reply.code(204).send();
  });
  app.delete("/:id", { ...passkeyRate(8), preHandler: authenticate }, async (req, reply) => {
    const { id } = keyParam.parse(req.params);
    const { confirmationId } = proofBody.parse(req.body);
    const auth = req.auth!;
    await prisma.$transaction(async db => {
      await lockIdentityOwner(db, auth.userId);
      await requireLiveFamily(auth, db);
      if (!(await consumeProof(db, auth, confirmationId, "EMAIL", `PASSKEY_REMOVE:${id}`)).count) throw new AppError(403, "REAUTH_REQUIRED");
      await changeKey(db, realm(), auth.userId, id, { revokedAt: new Date() });
      await db.passkeyChallenge.deleteMany({ where: { userId: auth.userId, realm: "CUSTOMER" } });
      await revokeAllUserSessions(auth.userId, db);
    });
    req.log.info({ event: "customer.passkey.revoked" }, "Passkey revoked");
    clearAuthCookies(reply);
    return reply.code(204).send();
  });
};

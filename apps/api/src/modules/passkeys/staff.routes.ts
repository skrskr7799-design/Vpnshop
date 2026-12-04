import type { FastifyPluginAsync, FastifyRequest } from "fastify";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { env } from "../../config/env";
import { AppError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { writeAudit } from "../admin/admin.audit";
import { adminOf, clearAdminCookie, requireAdmin, setAdminCookie } from "../admin/admin.middleware";
import { isAdminRole } from "../admin/admin.permissions";
import { acceptStaffTotp, invalidateStaff, nextLoginStep } from "../admin/auth/admin-auth.service";
import { assertCurrentPolicy, lockStaffWrites, requiresFactor } from "../admin/auth/policy";
import { lockActor } from "../admin/commands";
import { verifyPassword } from "../auth/password";
import { lockIdentityOwner } from "../auth/session.service";
import { dbNow } from "../commerce/offers";
import { configuredPasskeyRealm } from "./passkey-config";
import {
  assertionOwner, changeKey, claimChallenge, enrollmentResponse, enrollOptions, invalidPasskey,
  keyParam, labelSchema, listKeys, loginOptions, loginResponse, passkeyRate, realmConfig, saveCredential, verifyAssertion,
} from "./passkey.service";

const realm = () => realmConfig("STAFF");
const freshProof = z.strictObject({ password: z.string().min(1).max(128), code: z.string().regex(/^\d{6}$/).optional() });

async function withFreshProof<T>(req: FastifyRequest, action: (db: Prisma.TransactionClient, current: Awaited<ReturnType<typeof lockActor>>) => Promise<T>) {
  const proof = freshProof.parse(req.body);
  const actor = adminOf(req);
  const known = await prisma.staffCredential.findUnique({ where: { userId: actor.userId } });
  if (!known || !await verifyPassword(known.passwordHash, proof.password)) throw new AppError(401, "INVALID_CREDENTIALS");
  const result = await prisma.$transaction(async db => {
    await lockStaffWrites(db);
    const current = await lockActor(db, actor, "security:self");
    if (current.credential.version !== known.version) throw new AppError(403, "STEP_UP_REQUIRED");
    const factor = await db.adminTotp.findUnique({ where: { userId: actor.userId } });
    if (requiresFactor(!!factor?.confirmedAt) &&
        (!factor?.confirmedAt || !proof.code || !await acceptStaffTotp(db, factor, proof.code, current.now))) return null;
    return { value: await action(db, current) };
  });
  if (!result) throw new AppError(401, "INVALID_CODE");
  return result.value;
}

export const staffPasskeyRoutes: FastifyPluginAsync = async app => {
  app.addHook("onRequest", async req => {
    if (req.routeOptions.url !== "/api/auth/staff-passkeys/capability") realm();
  });
  app.get("/capability", async () => ({ enabled: !!configuredPasskeyRealm(env, "STAFF") }));
  app.post("/login/options", passkeyRate(10), async (req, reply) => prisma.$transaction(async db => {
    await lockStaffWrites(db);
    await assertCurrentPolicy(db);
    return loginOptions(req, reply, realm(), db);
  }));
  app.post("/login/finish", passkeyRate(10), async (req, reply) => {
    try {
      const { flowId, response } = loginResponse.parse(req.body);
      const config = realm();
      const flow = await claimChallenge(req, config, flowId, "LOGIN");
      const userId = await assertionOwner(config, response);
      const result = await prisma.$transaction(async db => {
        await lockStaffWrites(db);
        await assertCurrentPolicy(db);
        const user = await lockIdentityOwner(db, userId);
        const credential = await db.staffCredential.findUnique({ where: { userId } });
        if (!user || !isAdminRole(user.role) || user.status !== "ACTIVE" || !credential || credential.deactivatedAt ||
            credential.temporaryUntil || (credential.passkeyInvalidatedAt && credential.passkeyInvalidatedAt >= flow.createdAt)) throw invalidPasskey();
        await verifyAssertion(db, config, userId, flow.challenge, response);
        await writeAudit(db, { actorId: userId, action: "admin.passkey.password_ok", entity: "admin", correlationId: req.id });
        return nextLoginStep(db, user, credential, { ip: req.ip, userAgent: req.headers["user-agent"] }, await dbNow(db));
      });
      if (result.step !== "authenticated") return result;
      setAdminCookie(reply, result.sessionToken, result.expiresAt);
      return { step: result.step };
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 401) {
        await writeAudit(prisma, { actorId: null, action: "admin.passkey.denied", entity: "admin", correlationId: req.id, outcome: "DENIED" });
        throw invalidPasskey();
      }
      throw error;
    }
  });
  const preHandler = requireAdmin("security:self");
  app.get("/", { preHandler }, async req => ({ items: await listKeys(realm(), adminOf(req).userId) }));
  app.post("/register/options", { ...passkeyRate(8), preHandler }, async (req, reply) =>
    withFreshProof(req, (db, current) => enrollOptions(db, req, reply, realm(), {
      userId: current.actor.userId, sessionId: current.actor.sessionId, version: current.credential.version, policy: env.ADMIN_2FA_POLICY,
    })));
  app.post("/register/finish", { ...passkeyRate(8), preHandler }, async req => {
    const input = enrollmentResponse.parse(req.body);
    const config = realm();
    const actor = adminOf(req);
    const flow = await claimChallenge(req, config, input.flowId, "ENROLL", actor);
    return prisma.$transaction(async db => {
      await lockStaffWrites(db);
      const current = await lockActor(db, actor, "security:self");
      if (flow.version !== current.credential.version || flow.policy !== env.ADMIN_2FA_POLICY) throw invalidPasskey();
      const key = await saveCredential(db, config, actor.userId, flow.challenge, input);
      await writeAudit(db, { actorId: actor.userId, action: "admin.passkey.enroll", entity: "admin", correlationId: req.id });
      return key;
    });
  });
  app.patch("/:id", { ...passkeyRate(12), preHandler }, async (req, reply) => {
    const { id } = keyParam.parse(req.params);
    const change = z.strictObject({ label: labelSchema }).parse(req.body);
    const actor = adminOf(req);
    await prisma.$transaction(async db => {
      await lockStaffWrites(db);
      await lockActor(db, actor, "security:self");
      await changeKey(db, realm(), actor.userId, id, change);
      await writeAudit(db, { actorId: actor.userId, action: "admin.passkey.rename", entity: "admin", correlationId: req.id });
    });
    return reply.code(204).send();
  });
  app.delete("/:id", { ...passkeyRate(8), preHandler }, async (req, reply) => {
    const { id } = keyParam.parse(req.params);
    await withFreshProof(req, async (db, current) => {
      const { actor, now } = current;
      await changeKey(db, realm(), actor.userId, id, { revokedAt: now });
      await invalidateStaff(db, actor.userId, now);
      await writeAudit(db, { actorId: actor.userId, action: "admin.passkey.revoke", entity: "admin", correlationId: req.id });
    });
    clearAdminCookie(reply);
    return reply.code(204).send();
  });
};

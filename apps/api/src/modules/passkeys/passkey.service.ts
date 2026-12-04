import { randomUUID } from "node:crypto";
import type { PasskeyPurpose, PasskeyRealm, Prisma } from "@prisma/client";
import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type AuthenticatorTransport, type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { env } from "../../config/env";
import { generateToken, sha256 } from "../../lib/crypto";
import { AppError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { configuredPasskeyRealm } from "./passkey-config";

type Db = Prisma.TransactionClient;
export type Realm = NonNullable<ReturnType<typeof configuredPasskeyRealm>>;
export type Enrollment = { userId: string; sessionId: string; version?: number; policy?: string };
export type ChallengeRequest = { flowId: string; label: string; response: RegistrationResponseJSON };

const TTL = 5 * 60_000;
const timeout = 120_000;
const MAX_KEYS = 12;
// The verifier advertises ML-DSA-44 on supported runtimes (3227 base64url characters).
const MAX_SIGNATURE_LENGTH = 3300;

export const passkeyRate = (max: number) => ({ bodyLimit: 32_768, config: { rateLimit: { max, timeWindow: "1 minute" } } });
export const passkeyUnavailable = () => new AppError(404, "PASSKEY_DISABLED");
export const invalidPasskey = () => new AppError(401, "PASSKEY_FAILED");
export function addPasskeyDiagnostics(app: FastifyInstance) {
  app.addHook("onSend", async (req, reply, payload) => {
    if (reply.statusCode >= 500) reply.header("X-Passkey-Request-Id", req.id);
    return payload;
  });
}

export const keyNotFound = () => new AppError(404, "NOT_FOUND");
export const realmConfig = (name: PasskeyRealm) => {
  const config = configuredPasskeyRealm(env, name);
  if (!config) throw passkeyUnavailable();
  return config;
};

const base64 = (max: number) => z.string().min(1).max(max).regex(/^[A-Za-z0-9_-]+$/);
const id = base64(1400);
const clientDataJSON = base64(4096);
const credential = {
  id, rawId: id, type: z.literal("public-key"),
  clientExtensionResults: z.object({}),
};
const transports = z.enum(["ble", "cable", "hybrid", "internal", "nfc", "smart-card", "usb"]);
export const labelSchema = z.string().trim().min(1).max(64).regex(/^[^\p{Cc}\p{Cf}]+$/u);
export const keyParam = z.object({ id: z.uuid() });
export const loginResponse = z.strictObject({
  flowId: z.uuid(),
  response: z.object({ ...credential, response: z.object({
    clientDataJSON, authenticatorData: base64(4096), signature: base64(MAX_SIGNATURE_LENGTH), userHandle: base64(86),
  }) }),
});
export const enrollmentResponse = z.strictObject({
  flowId: z.uuid(), label: labelSchema,
  response: z.object({ ...credential, response: z.object({
    clientDataJSON, attestationObject: base64(21_000), transports: z.array(transports).max(10).optional(),
  }) }),
});

const publicSelect = { id: true, label: true, createdAt: true, lastUsedAt: true };
const keyWhere = (realm: Realm, userId: string) => ({ realm: realm.realm, rpId: realm.rpId, userId, revokedAt: null });
const userHandle = (realm: Realm, userId: string) => Buffer.from(sha256(JSON.stringify(["mzt-passkeys-v1", realm.realm, realm.rpId, userId])), "hex");
const cookieName = ({ realm, origin }: Realm) =>
  (origin.startsWith("https:") ? "__Host-" : "") + (realm === "CUSTOMER" ? "mzt-passkey" : "mzt-staff-passkey");

function browserCookie(req: FastifyRequest, reply: FastifyReply, realm: Realm) {
  const name = cookieName(realm);
  const current = req.cookies[name];
  const browser = current && /^[\w-]{43}$/.test(current) ? current : generateToken();
  reply.setCookie(name, browser, { path: "/", httpOnly: true, secure: realm.origin.startsWith("https:"), sameSite: "strict", maxAge: TTL / 1000 });
  return browser;
}

async function issueChallenge(db: Db, realm: Realm, browser: string, purpose: PasskeyPurpose, challenge: string, owner?: Enrollment) {
  // Only one request per realm cleans up at a time. Others still issue challenges.
  // Keep this in one statement so the lock also works outside an explicit transaction.
  await db.$executeRaw`
    WITH cleanup AS MATERIALIZED (
      SELECT pg_try_advisory_xact_lock(hashtextextended(${"passkey-cleanup:" + realm.realm}, 0)) AS acquired
    )
    DELETE FROM "PasskeyChallenge" WHERE id IN (
      SELECT id FROM "PasskeyChallenge"
      WHERE (SELECT acquired FROM cleanup) AND realm = ${realm.realm}::"PasskeyRealm"
        AND "expiresAt" <= timezone('UTC', CURRENT_TIMESTAMP)
      ORDER BY "expiresAt", id LIMIT 32
    )`;
  return db.passkeyChallenge.create({ data: {
    id: randomUUID(), realm: realm.realm, rpId: realm.rpId, origin: realm.origin, purpose,
    challenge, browserHash: sha256(browser), expiresAt: new Date(Date.now() + TTL), ...owner,
  }, select: { id: true } });
}

export async function loginOptions(req: FastifyRequest, reply: FastifyReply, realm: Realm, db: Db = prisma) {
  const options = await generateAuthenticationOptions({ rpID: realm.rpId, userVerification: "required", timeout });
  const row = await issueChallenge(db, realm, browserCookie(req, reply, realm), "LOGIN", options.challenge);
  return { flowId: row.id, options };
}

export async function enrollOptions(db: Db, req: FastifyRequest, reply: FastifyReply, realm: Realm, owner: Enrollment) {
  const keys = await db.passkeyCredential.findMany({ where: keyWhere(realm, owner.userId), select: { credentialId: true }, take: MAX_KEYS });
  if (keys.length >= MAX_KEYS) throw new AppError(409, "PASSKEY_LIMIT");
  const handle = userHandle(realm, owner.userId);
  const options = await generateRegistrationOptions({
    rpID: realm.rpId, rpName: realm.realm === "STAFF" ? "MZT Admin" : "MZT",
    userID: handle, userName: handle.toString("base64url"), userDisplayName: realm.realm === "STAFF" ? "MZT Admin" : "MZT",
    attestationType: "none", authenticatorSelection: { residentKey: "required", userVerification: "required" },
    excludeCredentials: keys.map(key => ({ id: key.credentialId })), timeout,
  });
  const row = await issueChallenge(db, realm, browserCookie(req, reply, realm), "ENROLL", options.challenge, owner);
  return { flowId: row.id, options };
}

export async function claimChallenge(req: FastifyRequest, realm: Realm, id: string, purpose: PasskeyPurpose,
  owner?: Pick<Enrollment, "userId" | "sessionId">) {
  const browser = req.cookies[cookieName(realm)];
  if (!browser) throw invalidPasskey();
  const where = {
    id, realm: realm.realm, rpId: realm.rpId, origin: realm.origin, purpose, browserHash: sha256(browser),
    userId: owner?.userId ?? null, sessionId: owner?.sessionId ?? null,
  };
  const row = await prisma.passkeyChallenge.findFirst({ where });
  // Claim independently of the verification transaction so even an invalid assertion burns this flow.
  if (!row) throw invalidPasskey();
  const now = new Date();
  if (row.expiresAt <= now) throw new AppError(401, "PASSKEY_EXPIRED");
  if ((await prisma.passkeyChallenge.deleteMany({ where: { ...where, expiresAt: { gt: now } } })).count !== 1) throw invalidPasskey();
  return row;
}

function assertTopLevel(response: RegistrationResponseJSON | AuthenticationResponseJSON) {
  const context = JSON.parse(Buffer.from(response.response.clientDataJSON, "base64url").toString("utf8"));
  if (response.id !== response.rawId || (context.crossOrigin !== undefined && context.crossOrigin !== false) ||
      context.topOrigin !== undefined) throw invalidPasskey();
}

export async function saveCredential(db: Db, realm: Realm, userId: string, challenge: string, input: ChallengeRequest) {
  const result = await (async () => {
    try {
      assertTopLevel(input.response);
      return await verifyRegistrationResponse({
        response: input.response, expectedChallenge: challenge, expectedOrigin: realm.origin, expectedRPID: realm.rpId,
        requireUserVerification: true, requireUserPresence: true,
      });
    } catch {
      throw invalidPasskey();
    }
  })();
  if (!result.verified || result.registrationInfo.fmt !== "none") throw invalidPasskey();
  if (await db.passkeyCredential.count({ where: keyWhere(realm, userId) }) >= MAX_KEYS) throw new AppError(409, "PASSKEY_LIMIT");
  const { credential, credentialDeviceType, credentialBackedUp } = result.registrationInfo;
  return db.passkeyCredential.create({
    data: { userId, realm: realm.realm, rpId: realm.rpId, credentialId: credential.id,
      userHandle: userHandle(realm, userId).toString("base64url"), publicKey: credential.publicKey,
      counter: BigInt(credential.counter), transports: credential.transports ?? [], deviceType: credentialDeviceType,
      backedUp: credentialBackedUp, label: input.label },
    select: publicSelect,
  }).catch((error: { code?: string }) => {
    if (error.code === "P2002") throw new AppError(409, "PASSKEY_ALREADY_REGISTERED");
    throw error;
  });
}

const lookup = (realm: Realm, credentialId: string) => ({
  realm_rpId_credentialId: { realm: realm.realm, rpId: realm.rpId, credentialId },
});

export async function assertionOwner(realm: Realm, response: AuthenticationResponseJSON) {
  const key = await prisma.passkeyCredential.findUnique({ where: lookup(realm, response.id), select: { userId: true, revokedAt: true } });
  if (!key || key.revokedAt) throw invalidPasskey();
  return key.userId;
}

export async function verifyAssertion(db: Db, realm: Realm, userId: string, challenge: string, response: AuthenticationResponseJSON) {
  // Callers hold the account lock, also taken by login, revocation, and staff credential changes.
  const key = await db.passkeyCredential.findUnique({ where: lookup(realm, response.id) });
  if (!key || key.revokedAt || key.userId !== userId || key.userHandle !== response.response.userHandle ||
      userHandle(realm, userId).toString("base64url") !== response.response.userHandle) throw invalidPasskey();
  const result = await (async () => {
    try {
      assertTopLevel(response);
      return await verifyAuthenticationResponse({
        response, expectedChallenge: challenge, expectedOrigin: realm.origin, expectedRPID: realm.rpId,
        requireUserVerification: true, credential: { id: key.credentialId, publicKey: new Uint8Array(key.publicKey),
          counter: Number(key.counter), transports: key.transports as AuthenticatorTransport[] },
      });
    } catch {
      throw invalidPasskey();
    }
  })();
  if (!result.verified || result.authenticationInfo.credentialDeviceType !== key.deviceType) throw invalidPasskey();
  await db.passkeyCredential.update({ where: { id: key.id }, data: {
    counter: BigInt(result.authenticationInfo.newCounter), backedUp: result.authenticationInfo.credentialBackedUp, lastUsedAt: new Date(),
  } });
}

export function listKeys(realm: Realm, userId: string) {
  return prisma.passkeyCredential.findMany({ where: keyWhere(realm, userId), select: publicSelect, orderBy: { createdAt: "asc" } });
}

export async function changeKey(db: Db, realm: Realm, userId: string, id: string, change: { label: string } | { revokedAt: Date }) {
  const { count } = await db.passkeyCredential.updateMany({ where: { ...keyWhere(realm, userId), id }, data: change });
  if (!count) throw keyNotFound();
}

import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { isoCBOR } from "@simplewebauthn/server/helpers";
import { afterEach, beforeEach, expect, it } from "vitest";
import { buildApp } from "../../app";
import { env } from "../../config/env";
import { prisma } from "../../lib/prisma";
import { resetDatabase } from "../../test/db";
import { buildTestAdminApp, createEnrolledAdmin, PASSWORD } from "../admin/admin.test-helpers";
import { currentCode } from "../admin/auth/totp";
import { hashPassword } from "../auth/password";
import { createSession } from "../auth/session.service";

const hash = (value: string | Buffer) => createHash("sha256").update(value).digest();

function authenticator(rpId: string, userHandle: string) {
  const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const point = keys.publicKey.export({ format: "jwk" });
  const coseKey = isoCBOR.encode(new Map([
    [1, 2], [3, -7], [-1, 1],
    [-2, Buffer.from(point.x!, "base64url")], [-3, Buffer.from(point.y!, "base64url")],
  ] as [number, number | Uint8Array][]));
  const id = randomBytes(32);
  const credentialId = id.toString("base64url");
  const shared = { id: credentialId, rawId: credentialId, type: "public-key", clientExtensionResults: {} };
  const client = (type: string, challenge: string, origin: string) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  return {
    register(challenge: string, origin: string) {
      const authData = Buffer.concat([hash(rpId), Buffer.from([0x5d, 0, 0, 0, 0]),
        Buffer.alloc(16), Buffer.from([0, id.length]), id, Buffer.from(coseKey)]);
      const attestation = isoCBOR.encode(new Map<string, string | Map<string, string> | Uint8Array>([["fmt", "none"], ["attStmt", new Map()], ["authData", new Uint8Array(authData)]]));
      return { ...shared, response: {
        clientDataJSON: client("webauthn.create", challenge, origin).toString("base64url"),
        attestationObject: Buffer.from(attestation).toString("base64url"),
      } };
    },
    authenticate(challenge: string, origin: string, options: { flags?: number; handle?: string; counter?: number; rpId?: string } = {}) {
      const counter = Buffer.alloc(4);
      counter.writeUInt32BE(options.counter ?? 0);
      const authData = Buffer.concat([hash(options.rpId ?? rpId), Buffer.from([options.flags ?? 0x1d]), counter]);
      const clientData = client("webauthn.get", challenge, origin);
      return { ...shared, response: { userHandle: options.handle ?? userHandle, clientDataJSON: clientData.toString("base64url"),
        authenticatorData: authData.toString("base64url"), signature: sign("sha256", Buffer.concat([authData, hash(clientData)]), keys.privateKey).toString("base64url") } };
    },
  };
}

const baseline = { ...env };
const config = { WEB_ORIGIN: "https://shop.example.invalid", ADMIN_ORIGIN: "https://admin.example.invalid",
  PASSKEY_CUSTOMER_ENABLED: true, PASSKEY_STAFF_ENABLED: true };
beforeEach(async () => { await resetDatabase(); Object.assign(env, config); });
afterEach(() => { Object.assign(env, baseline); });

it("uses customer identity proof and burns a browser-bound signed challenge once", async () => {
  const app = await buildApp();
  try {
    const path = "/api/auth/passkeys";
    const origin = env.WEB_ORIGIN;
    const email = "passkey-customer@example.invalid";
    const user = await prisma.user.create({ data: { email, identities: { create: {
      provider: "EMAIL", providerId: email, passwordHash: await hashPassword(PASSWORD),
    } } } });
    const session = await createSession(user, {});
    const own = { vpn_at: session.accessToken };
    const call = (url: string, payload?: object, cookies?: Record<string, string>, method: "POST" | "DELETE" | "PATCH" = "POST") =>
      app.inject({ method, url, payload, cookies, headers: { origin } });
    expect((await app.inject({ url: path + "/capability" })).json()).toEqual({ enabled: true });
    const proof = async (purpose: string, keyId?: string) => {
      const result = await call("/api/auth/oauth/reauth", { method: "EMAIL", target: "EMAIL", purpose,
        password: PASSWORD, ...(keyId && { keyId }) }, own);
      expect(result.statusCode).toBe(200);
      return result.json().confirmationId as string;
    };
    const start = await call(path + "/register/options", { confirmationId: await proof("PASSKEY_ENROLL") }, own);
    expect(start.statusCode).toBe(200);
    const cookie = start.cookies.find(value => value.name === "__Host-mzt-passkey")!;
    expect(cookie).toMatchObject({ secure: true, httpOnly: true, path: "/", sameSite: "Strict" });
    const { flowId, options } = start.json();
    const device = authenticator(options.rp.id, options.user.id);
    const enrollment = { flowId, label: "Тестовый ключ", response: device.register(options.challenge, origin) };
    expect((await call(path + "/register/finish", enrollment, own)).statusCode).toBe(401);
    const enrolled = await call(path + "/register/finish", enrollment, { ...own, [cookie.name]: cookie.value });
    expect(enrolled.statusCode).toBe(200);
    const key = enrolled.json();
    expect(Object.keys(key).sort()).toEqual(["createdAt", "id", "label", "lastUsedAt"]);
    expect((await call(path + "/register/finish", enrollment, { ...own, [cookie.name]: cookie.value })).statusCode).toBe(401);
    expect((await call(path + "/" + key.id, { label: "Рабочий ключ" }, own, "PATCH")).statusCode).toBe(204);
    const attempt = async (optionsOf?: Parameters<typeof device.authenticate>[2], assertionOrigin = origin,
      damage?: "signature" | "expired") => {
      const started = await call(path + "/login/options");
      expect(started.statusCode).toBe(200);
      const cookie = started.cookies[0]!;
      const { flowId, options } = started.json();
      expect(options.allowCredentials ?? []).toEqual([]);
      const payload = { flowId, response: device.authenticate(options.challenge, assertionOrigin, optionsOf) };
      if (damage === "signature") payload.response.response.signature = randomBytes(64).toString("base64url");
      if (damage === "expired") {
        await prisma.passkeyChallenge.update({ where: { id: flowId }, data: { expiresAt: new Date(0) } });
      }
      return () => call(path + "/login/finish", payload, { [cookie.name]: cookie.value });
    };
    for (const failure of [await attempt({ flags: 0x19 }), await attempt({ handle: "invalid" }), await attempt({ rpId: "other.example.invalid" }),
      await attempt({}, "https://unexpected.example.invalid"), await attempt({}, origin, "signature"),
      await attempt({}, origin, "expired")]) {
      expect((await failure()).statusCode).toBe(401);
    }
    const complete = await attempt();
    const concurrent = await Promise.all([complete(), complete()]);
    expect(concurrent.map(value => value.statusCode).sort()).toEqual([200, 401]);
    const issued = concurrent.find(value => value.statusCode === 200)!;
    const token = issued.cookies.find(value => value.name === "vpn_at")!.value;
    const me = () => app.inject({ url: "/api/auth/me", cookies: { vpn_at: token } });
    expect((await me()).json().loginMethod).toBe("passkey");
    const devices = await app.inject({ url: "/api/auth/sessions", cookies: { vpn_at: token } });
    expect(devices.json().sessions).toContainEqual(expect.objectContaining({ current: true, loginMethod: "PASSKEY" }));
    expect((await (await attempt({ counter: 3 }))()).statusCode).toBe(200);
    expect((await (await attempt({ counter: 3 }))()).statusCode).toBe(401);
    const outstanding = await attempt({ counter: 4 });
    expect((await call(path + "/" + key.id, { confirmationId: await proof("PASSKEY_REMOVE", key.id) }, own, "DELETE")).statusCode).toBe(204);
    expect((await me()).statusCode).toBe(401);
    expect((await outstanding()).statusCode).toBe(401);
  } finally { await app.close(); }
});

it("uses the existing staff factor stage and rejects a challenge after staff invalidation", async () => {
  const app = await buildTestAdminApp();
  try {
    const staff = await createEnrolledAdmin("passkey-staff@example.invalid");
    await prisma.adminTotp.update({ where: { userId: staff.userId }, data: { lastUsedStep: null } });
    const path = "/api/auth/staff-passkeys";
    const origin = env.ADMIN_ORIGIN;
    const authenticate = (url: string, payload?: object, cookies?: Record<string, string>) =>
      app.inject({ method: "POST", url, payload, cookies, headers: { origin } });
    const own = { vpn_admin: staff.sessionToken };
    expect((await authenticate(path + "/register/options", { password: PASSWORD }, own)).statusCode).toBe(401);
    const start = await authenticate(path + "/register/options", { password: PASSWORD, code: currentCode(staff.secret) }, own);
    expect(start.statusCode).toBe(200);
    const cookie = start.cookies[0]!;
    const { flowId, options } = start.json();
    const device = authenticator(options.rp.id, options.user.id);
    expect((await authenticate(path + "/register/finish", { flowId, label: "Staff key", response: device.register(options.challenge, origin) },
      { ...own, [cookie.name]: cookie.value })).statusCode).toBe(200);
    const prepare = async () => {
      const issued = await authenticate(path + "/login/options");
      const { flowId, options } = issued.json();
      const response = device.authenticate(options.challenge, origin);
      return () => authenticate(path + "/login/finish", { flowId, response }, { [issued.cookies[0]!.name]: issued.cookies[0]!.value });
    };
    const result = await (await prepare())();
    expect(result.statusCode).toBe(200);
    expect(result.json().step).toBe("verify_2fa");
    expect(result.cookies.some(value => value.name === "vpn_admin")).toBe(false);
    const verified = await authenticate("/api/auth/2fa/verify", { stageToken: result.json().stageToken, recoveryCode: staff.recoveryCodes[0] });
    expect(verified.statusCode).toBe(200);
    expect(verified.cookies.some(value => value.name === "vpn_admin")).toBe(true);
    const pending = await prepare();
    await prisma.staffCredential.update({ where: { userId: staff.userId }, data: { passkeyInvalidatedAt: new Date(Date.now() + 100) } });
    expect((await pending()).statusCode).toBe(401);
  } finally { await app.close(); }
});


it("keeps capability and origin independent for customer and staff routes", async () => {
  env.PASSKEY_CUSTOMER_ENABLED = false;
  const customer = await buildApp();
  const staff = await buildTestAdminApp();
  try {
    expect((await customer.inject({ url: "/api/auth/passkeys/capability" })).json()).toEqual({ enabled: false });
    expect((await staff.inject({ url: "/api/auth/staff-passkeys/capability" })).json()).toEqual({ enabled: true });
    expect((await customer.inject({ method: "POST", url: "/api/auth/passkeys/login/options",
      headers: { origin: env.WEB_ORIGIN } })).statusCode).toBe(404);
    expect((await staff.inject({ method: "POST", url: "/api/auth/staff-passkeys/login/options",
      headers: { origin: env.WEB_ORIGIN } })).statusCode).toBe(403);
    expect((await staff.inject({ url: "/api/auth/passkeys/capability" })).statusCode).toBe(404);
    expect((await customer.inject({ url: "/api/auth/staff-passkeys/capability" })).statusCode).toBe(404);
  } finally {
    await Promise.all([customer.close(), staff.close()]);
  }
});

import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from "node:crypto";
import { isoCBOR } from "@simplewebauthn/server/helpers";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { buildApp } from "../../app";
import type { PasskeyRealm } from "@prisma/client";
import { env } from "../../config/env";
import { passkeyDatabaseScope, passkeyTestDatabase } from "./passkey.integration-fixture";
import { as, buildTestAdminApp, createAdminUser, createEnrolledAdmin, PASSWORD } from "../admin/admin.test-helpers";
import { currentCode } from "../admin/auth/totp";
import { hashPassword } from "../auth/password";
import { createSession } from "../auth/session.service";

// Only the connection changes inside an HTTP request. Prisma and all route code are real.
vi.mock("../../lib/prisma", async importOriginal => {
  const { prisma } = await importOriginal<typeof import("../../lib/prisma")>();
  const { passkeyDatabaseScope } = await import("./passkey.integration-fixture");
  return { prisma: new Proxy(prisma, {
    get(target, key) {
      const client = passkeyDatabaseScope.getStore() ?? target;
      const value = Reflect.get(client, key);
      return typeof value === "function" ? value.bind(client) : value;
    },
  }) };
});

const { owner: prisma, customer, staff, inject, bind } = passkeyTestDatabase();
beforeAll(async () => {
  for (const [db, role] of [[prisma, "vpnshop_migrator"], [customer, "mzt_public"], [staff, "mzt_admin"]] as const) {
    const [identity] = await db.$queryRaw<{ role: string; database: string }[]>`
      SELECT current_user::text AS role, current_database()::text AS database`;
    expect(identity).toEqual({ role, database: "vpnshop_passkeys" });
  }
});
afterAll(() => Promise.all([prisma.$disconnect(), customer.$disconnect(), staff.$disconnect()]));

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
beforeEach(async () => {
  await prisma.$transaction([
    prisma.passkeyChallenge.deleteMany(),
    prisma.adminCommand.deleteMany(),
    prisma.adminConfirmation.deleteMany(),
    prisma.staffChallenge.deleteMany(),
    prisma.staffCredential.deleteMany(),
    prisma.user.deleteMany(),
    prisma.adminOperationalSettings.deleteMany(),
  ]);
  Object.assign(env, config);
});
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
    const session = await passkeyDatabaseScope.run(customer, () => createSession(user, {}));
    const own = { vpn_at: session.accessToken };
    const call = (url: string, payload?: object, cookies?: Record<string, string>, method: "POST" | "DELETE" | "PATCH" = "POST") =>
      inject(customer, app, { method, url, payload, cookies, headers: { origin } });
    expect((await inject(customer, app, { url: path + "/capability" })).json()).toEqual({ enabled: true });
    const proof = async (purpose: string, keyId?: string) => {
      const result = await call("/api/auth/oauth/reauth", { method: "EMAIL", target: "EMAIL", purpose,
        password: PASSWORD, ...(keyId && { keyId }) }, own);
      expect(result.statusCode, result.body).toBe(200);
      return result.json().confirmationId as string;
    };
    const start = await call(path + "/register/options", { confirmationId: await proof("PASSKEY_ENROLL") }, own);
    expect(start.statusCode, start.body).toBe(200);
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
    const next = await call(path + "/register/options", { confirmationId: await proof("PASSKEY_ENROLL") }, own);
    const second = next.json();
    const nextCookie = next.cookies[0]!;
    const completeEnrollment = (registration: typeof device) => call(path + "/register/finish", {
      flowId: second.flowId, label: "Second key", response: registration.register(second.options.challenge, origin),
    }, { ...own, [nextCookie.name]: nextCookie.value });
    // The existing authenticator can also hold another credential for this account.
    expect((await completeEnrollment(authenticator(second.options.rp.id, second.options.user.id))).statusCode).toBe(200);
    const keyList = () => inject(customer, app, { url: path, cookies: own });
    expect((await keyList()).json().items).toHaveLength(2);
    env.PASSKEY_CUSTOMER_ENABLED = false;
    expect((await keyList()).json().error.code).toBe("PASSKEY_DISABLED");
    expect((await inject(customer, app, { url: "/api/auth/me", cookies: own })).statusCode).toBe(200);
    env.PASSKEY_CUSTOMER_ENABLED = true;
    expect((await keyList()).json().items).toHaveLength(2);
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
      await attempt({}, "https://unexpected.example.invalid"), await attempt({}, origin, "signature")]) {
      expect((await failure()).statusCode).toBe(401);
    }
    const expired = await (await attempt({}, origin, "expired"))();
    expect(expired.json().error.code).toBe("PASSKEY_EXPIRED");
    const complete = await attempt();
    const concurrent = await Promise.all([complete(), complete()]);
    expect(concurrent.map(value => value.statusCode).sort()).toEqual([200, 401]);
    const issued = concurrent.find(value => value.statusCode === 200)!;
    const token = issued.cookies.find(value => value.name === "vpn_at")!.value;
    const me = () => inject(customer, app, { url: "/api/auth/me", cookies: { vpn_at: token } });
    expect((await me()).json().loginMethod).toBe("passkey");
    const devices = await inject(customer, app, { url: "/api/auth/sessions", cookies: { vpn_at: token } });
    expect(devices.json().sessions).toContainEqual(expect.objectContaining({ current: true, loginMethod: "PASSKEY" }));
    expect((await (await attempt({ counter: 3 }))()).statusCode).toBe(200);
    expect((await (await attempt({ counter: 3 }))()).statusCode).toBe(401);
    const outstanding = await attempt({ counter: 4 });
    expect((await call(path + "/" + key.id, { confirmationId: await proof("PASSKEY_REMOVE", key.id) }, own, "DELETE")).statusCode).toBe(204);
    expect((await me()).statusCode).toBe(401);
    expect((await outstanding()).statusCode).toBe(401);
    expect(await prisma.passkeyCredential.count({ where: { userId: user.id, revokedAt: null } })).toBe(1);
  } finally { await app.close(); }
});

it.each(["required", "optional"] as const)("staff with enrolled TOTP keeps the %s policy and invalidates outstanding challenges", async policy => {
  env.ADMIN_2FA_POLICY = policy;
  const app = await buildTestAdminApp();
  try {
    env.ADMIN_2FA_POLICY = "required";
    const admin = await passkeyDatabaseScope.run(prisma, () => createEnrolledAdmin("passkey-staff@example.invalid"));
    env.ADMIN_2FA_POLICY = policy;
    if (policy === "optional") {
      // Simulate a fresh session issued under optional policy with the already verified factor.
      await prisma.adminSession.updateMany({ where: { userId: admin.userId }, data: { policy } });
    }
    await prisma.adminTotp.update({ where: { userId: admin.userId }, data: { lastUsedStep: null } });
    const path = "/api/auth/staff-passkeys";
    const origin = env.ADMIN_ORIGIN;
    const authenticate = (url: string, payload?: object, cookies?: Record<string, string>) =>
      inject(staff, app, { method: "POST", url, payload, cookies, headers: { origin } });
    const own = { vpn_admin: admin.sessionToken };
    expect((await authenticate(path + "/register/options", { password: "incorrect" }, own)).json().error.code).toBe("INVALID_CREDENTIALS");
    expect((await authenticate(path + "/register/options", { password: PASSWORD }, own)).json().error.code).toBe("INVALID_CODE");
    const code = currentCode(admin.secret);
    const start = await authenticate(path + "/register/options", { password: PASSWORD, code }, own);
    expect(start.statusCode, start.body).toBe(200);
    const reused = await authenticate(path + "/register/options", { password: PASSWORD, code }, own);
    expect(reused.json().error.code).toBe("INVALID_CODE");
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
    const verified = await authenticate("/api/auth/2fa/verify", { stageToken: result.json().stageToken, recoveryCode: admin.recoveryCodes[0] });
    expect(verified.statusCode).toBe(200);
    expect(verified.cookies.some(value => value.name === "vpn_admin")).toBe(true);
    const pending = await prepare();
    await prisma.staffCredential.update({ where: { userId: admin.userId }, data: { passkeyInvalidatedAt: new Date(Date.now() + 100) } });
    expect((await pending()).statusCode).toBe(401);
  } finally { await app.close(); }
});


it("keeps capability and origin independent for customer and staff routes", async () => {
  env.PASSKEY_CUSTOMER_ENABLED = false;
  const publicApp = await buildApp();
  const adminApp = await buildTestAdminApp();
  try {
    expect((await inject(customer, publicApp, { url: "/api/auth/passkeys/capability" })).json()).toEqual({ enabled: false });
    expect((await inject(staff, adminApp, { url: "/api/auth/staff-passkeys/capability" })).json()).toEqual({ enabled: true });
    expect((await inject(customer, publicApp, { method: "POST", url: "/api/auth/passkeys/login/options",
      headers: { origin: env.WEB_ORIGIN } })).statusCode).toBe(404);
    expect((await inject(staff, adminApp, { method: "POST", url: "/api/auth/staff-passkeys/login/options",
      headers: { origin: env.WEB_ORIGIN } })).statusCode).toBe(403);
    expect((await inject(staff, adminApp, { url: "/api/auth/passkeys/capability" })).statusCode).toBe(404);
    expect((await inject(customer, publicApp, { url: "/api/auth/staff-passkeys/capability" })).statusCode).toBe(404);
  } finally {
    await Promise.all([publicApp.close(), adminApp.close()]);
  }
});

type BrowserScenario = { base: string; proof: Record<string, string>; factor?: string };
const browserScript = new URL("../../../scripts/integration/passkey-browser.mjs", import.meta.url).href;

it.each(["CUSTOMER", "STAFF"] as const)("registers and signs in through a real browser authenticator as %s", async realm => {
  const isStaff = realm === "STAFF";
  const app = isStaff ? await buildTestAdminApp() : await buildApp();
  bind(app, isStaff ? staff : customer);
  try {
    await app.listen({ host: "127.0.0.1", port: 0 });
    const address = app.server.address();
    if (!address || typeof address === "string") throw new Error("Passkey fixture must use loopback TCP");
    const origin = "http://localhost:" + address.port;
    const { verifyPasskeyInChromium } = await import(browserScript) as {
      verifyPasskeyInChromium(origin: string, cookie: { name: string; value: string }, scenario: BrowserScenario): Promise<void>;
    };
    if (isStaff) {
      env.ADMIN_ORIGIN = origin;
      const admin = await passkeyDatabaseScope.run(prisma, () => createEnrolledAdmin("browser-staff@example.invalid"));
      await prisma.adminTotp.update({ where: { userId: admin.userId }, data: { lastUsedStep: null } });
      await verifyPasskeyInChromium(origin, { name: "vpn_admin", value: admin.sessionToken }, {
        base: "/api/auth/staff-passkeys", proof: { password: PASSWORD, code: currentCode(admin.secret) }, factor: admin.recoveryCodes[0]!,
      });
    } else {
      env.WEB_ORIGIN = origin;
      const email = "browser-customer@example.invalid";
      const user = await prisma.user.create({ data: { email, identities: { create: {
        provider: "EMAIL", providerId: email, passwordHash: await hashPassword(PASSWORD),
      } } } });
      const session = await passkeyDatabaseScope.run(customer, () => createSession(user, {}));
      await verifyPasskeyInChromium(origin, { name: "vpn_at", value: session.accessToken }, {
        base: "/api/auth/passkeys", proof: { target: "EMAIL", method: "EMAIL", purpose: "PASSKEY_ENROLL", password: PASSWORD },
      });
    }
  } finally { await app.close(); }
}, 45_000);

const challengeData = (realm: PasskeyRealm, expiresAt: Date) => ({
  id: randomUUID(), realm, purpose: "LOGIN" as const, rpId: "fixture.example.invalid",
  origin: "https://fixture.example.invalid", challenge: "fixture", browserHash: "fixture", expiresAt,
});

function seedKey(userId: string, realm: PasskeyRealm) {
  return prisma.passkeyCredential.create({ data: {
    userId, realm, rpId: "fixture.example.invalid", credentialId: randomUUID(), userHandle: "fixture",
    publicKey: Buffer.from([1]), counter: 0n, deviceType: "multiDevice", backedUp: true, label: "Fixture",
  } });
}

it("bounds cleanup, skips a concurrent cleaner and keeps both runtime roles isolated", async () => {
  const publicApp = await buildApp();
  const adminApp = await buildTestAdminApp();
  try {
    const past = new Date(Date.now() - 60_000);
    const future = new Date(Date.now() + 60_000);
    await prisma.passkeyChallenge.createMany({ data: (["CUSTOMER", "STAFF"] as const).flatMap(realm =>
      [challengeData(realm, future), ...Array.from({ length: 40 }, () => challengeData(realm, past))]) });
    const user = await prisma.user.create({ data: {} });
    const staffAccount = await prisma.user.create({ data: { role: "ADMIN" } });
    const customerKey = await seedKey(user.id, "CUSTOMER");
    const staffKey = await seedKey(staffAccount.id, "STAFF");
    for (const [db, foreign, subject] of [[customer, "STAFF", staffKey], [staff, "CUSTOMER", customerKey]] as const) {
      const [grants] = await db.$queryRaw<{ canUpdate: boolean }[]>`
        SELECT has_any_column_privilege(current_user,'public."PasskeyChallenge"','UPDATE') AS "canUpdate"`;
      expect(grants?.canUpdate).toBe(false);
      expect(await db.passkeyChallenge.count({ where: { realm: foreign } })).toBe(0);
      expect(await db.passkeyCredential.findUnique({ where: { id: subject.id } })).toBeNull();
      expect((await db.passkeyCredential.updateMany({ where: { id: subject.id }, data: { revokedAt: new Date() } })).count).toBe(0);
    }
    const publicOptions = () => inject(customer, publicApp, { method: "POST", url: "/api/auth/passkeys/login/options", headers: { origin: env.WEB_ORIGIN } });
    const adminOptions = () => inject(staff, adminApp, { method: "POST", url: "/api/auth/staff-passkeys/login/options", headers: { origin: env.ADMIN_ORIGIN } });
    const expired = (realm: PasskeyRealm) => prisma.passkeyChallenge.count({ where: { realm, expiresAt: { lte: new Date() } } });
    await customer.$transaction(async locked => {
      const [lock] = await locked.$queryRaw<{ acquired: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(hashtextextended('passkey-cleanup:CUSTOMER', 0)) AS acquired`;
      expect(lock?.acquired).toBe(true);
      const result = await Promise.all([publicOptions(), publicOptions(), adminOptions()]);
      expect(result.map(response => response.statusCode)).toEqual([200, 200, 200]);
      expect(await expired("CUSTOMER")).toBe(40);
      expect(await expired("STAFF")).toBe(8);
    });
    const result = await Promise.all([publicOptions(), publicOptions(), adminOptions()]);
    expect(result.map(response => response.statusCode)).toEqual([200, 200, 200]);
    expect(new Set(result.map(response => response.json().flowId)).size).toBe(3);
    await publicOptions();
    expect(await expired("CUSTOMER")).toBe(0);
    expect(await expired("STAFF")).toBe(0);
    expect(await prisma.passkeyChallenge.count({ where: { expiresAt: { gt: new Date() } } })).toBe(9);
  } finally { await Promise.all([publicApp.close(), adminApp.close()]); }
});

it.each(["optional", "disabled"] as const)("staff without enrolled TOTP follows the %s policy", async policy => {
  env.ADMIN_2FA_POLICY = policy;
  const app = await buildTestAdminApp();
  const path = "/api/auth/staff-passkeys";
  const call = (url: string, payload?: object, cookies?: Record<string, string>) =>
    inject(staff, app, { method: "POST", url, payload, cookies, headers: { origin: env.ADMIN_ORIGIN } });
  try {
    const admin = await passkeyDatabaseScope.run(prisma, () => createAdminUser({
      email: "staff-no-totp@example.invalid", password: PASSWORD, role: "ADMIN",
    }));
    const passwordLogin = await call("/api/auth/login", { username: admin.username, password: PASSWORD });
    expect(passwordLogin.json().step).toBe("authenticated");
    const own = { vpn_admin: passwordLogin.cookies[0]!.value };
    const enrollment = await call(path + "/register/options", { password: PASSWORD }, own);
    expect(enrollment.statusCode, enrollment.body).toBe(200);
    const { flowId, options } = enrollment.json();
    const browser = enrollment.cookies[0]!;
    const device = authenticator(options.rp.id, options.user.id);
    const key = await call(path + "/register/finish", { flowId, label: "Fixture", response: device.register(options.challenge, env.ADMIN_ORIGIN) },
      { ...own, [browser.name]: browser.value });
    expect(key.statusCode, key.body).toBe(200);
    const login = await call(path + "/login/options");
    const flow = login.json();
    const cookie = login.cookies[0]!;
    const signedIn = await call(path + "/login/finish", { flowId: flow.flowId, response: device.authenticate(flow.options.challenge, env.ADMIN_ORIGIN) },
      { [cookie.name]: cookie.value });
    expect(signedIn.json().step).toBe("authenticated");
    expect(signedIn.cookies.some(row => row.name === "vpn_admin")).toBe(true);
    const revoked = await inject(staff, app, { method: "DELETE", url: path + "/" + key.json().id, cookies: own,
      headers: { origin: env.ADMIN_ORIGIN }, payload: { password: PASSWORD } });
    expect(revoked.statusCode, revoked.body).toBe(204);
    const current = await inject(staff, app, { url: "/api/me", cookies: { vpn_admin: signedIn.cookies[0]!.value } });
    expect(current.statusCode).toBe(401);
  } finally { await app.close(); }
});

it("provides a safe diagnostic ID for a server-side failure", async () => {
  const app = await buildApp();
  try {
    await prisma.$executeRaw`REVOKE DELETE ON "PasskeyChallenge" FROM mzt_public`;
    const response = await inject(customer, app, { method: "POST", url: "/api/auth/passkeys/login/options",
      headers: { origin: env.WEB_ORIGIN, "x-request-id": "untrusted-request-id" } });
    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: { code: "INTERNAL" } });
    expect(response.headers["x-passkey-request-id"]).toMatch(/^[a-f0-9-]{36}$/i);
  } finally {
    await prisma.$executeRaw`GRANT DELETE ON "PasskeyChallenge" TO mzt_public`;
    await app.close();
  }
});

it.each(["token", "staff"] as const)("revokes customer access on %s recovery but preserves keys on ordinary password change", async via => {
  const email = "recover-passkey@example.invalid";
  const user = await prisma.user.create({ data: { email, emailVerifiedAt: new Date(), identities: { create: {
    provider: "EMAIL", providerId: email, passwordHash: await hashPassword(PASSWORD),
  } } } });
  const key = await seedKey(user.id, "CUSTOMER");
  const foreignStaff = await prisma.user.create({ data: { role: "SUPPORT" } });
  const foreignKey = await seedKey(foreignStaff.id, "STAFF");
  const app = await buildApp();
  const adminApp = await buildTestAdminApp();
  const headers = { origin: env.WEB_ORIGIN };
  try {
    const first = await passkeyDatabaseScope.run(customer, () => createSession(user, { loginMethod: "EMAIL" }));
    const firstCookie = { vpn_at: first.accessToken };
    const reauth = await inject(customer, app, { method: "POST", url: "/api/auth/oauth/reauth", cookies: firstCookie, headers,
      payload: { target: "EMAIL", method: "EMAIL", purpose: "SET_PASSWORD", password: PASSWORD } });
    expect(reauth.statusCode, reauth.body).toBe(200);
    const updated = await inject(customer, app, { method: "POST", url: "/api/auth/email/password", cookies: firstCookie, headers,
      payload: { confirmationId: reauth.json().confirmationId, password: PASSWORD + "-changed" } });
    expect(updated.statusCode, updated.body).toBe(204);
    expect((await prisma.passkeyCredential.findUniqueOrThrow({ where: { id: key.id } })).revokedAt).toBeNull();
    const second = await passkeyDatabaseScope.run(customer, () => createSession(user, { loginMethod: "PASSKEY" }));
    await prisma.passkeyChallenge.create({ data: { ...challengeData("CUSTOMER", new Date(Date.now() + 60_000)),
      purpose: "ENROLL", userId: user.id } });
    if (via === "token") {
      const token = randomBytes(32).toString("base64url");
      await prisma.verificationToken.create({ data: { userId: user.id, type: "PASSWORD_RESET", email,
        tokenHash: hash(token).toString("hex"), expiresAt: new Date(Date.now() + 60_000) } });
      const result = await inject(customer, app, { method: "POST", url: "/api/auth/reset-password", headers,
        payload: { token, password: PASSWORD + "-recovered" } });
      expect(result.statusCode, result.body).toBe(204);
    } else {
      const admin = await passkeyDatabaseScope.run(prisma, () => createEnrolledAdmin("recovery-staff@example.invalid"));
      const current = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      bind(adminApp, staff);
      const result = await passkeyDatabaseScope.run(prisma, () => as(adminApp, admin.sessionToken).command(
        "user.password.set", user.id, current.updatedAt.toISOString(), { password: PASSWORD + "-recovered" }));
      expect(result.statusCode, result.body).toBe(200);
    }
    expect((await prisma.passkeyCredential.findUniqueOrThrow({ where: { id: key.id } })).revokedAt).not.toBeNull();
    expect((await prisma.passkeyCredential.findUniqueOrThrow({ where: { id: foreignKey.id } })).revokedAt).toBeNull();
    expect(await prisma.passkeyChallenge.count({ where: { userId: user.id } })).toBe(0);
    expect((await inject(customer, app, { url: "/api/auth/me", cookies: { vpn_at: second.accessToken } })).statusCode).toBe(401);
  } finally { await Promise.all([app.close(), adminApp.close()]); }
});

it.each(["OWNER","ADMIN","SUPPORT"] as const)("mzt_admin self password replacement for %s preserves factors and revokes sessions", async role => {
  env.ADMIN_2FA_POLICY = "required";
  const app = await buildTestAdminApp();
  try {
    bind(app, staff);
    const account = await passkeyDatabaseScope.run(prisma, () => createEnrolledAdmin("change@example.invalid", role));
    const { userId: targetId } = account;
    const client = as(app, account.sessionToken);
    await prisma.adminTotp.update({ where: { userId: targetId }, data: { lastUsedStep: null } });
    await prisma.passkeyCredential.create({ data: { userId: targetId, realm: "STAFF", rpId: "admin.example.invalid",
      credentialId: randomUUID(), userHandle: randomUUID(), counter: 0n, transports: [], publicKey: Buffer.from("fixture"), deviceType: "singleDevice", backedUp: false, label: "fixture" } });
    const newPassword = randomUUID();
    const operation = "staff.self.password.change";
    const body = { expectedVersion: "1", command: { newPassword, confirmation: newPassword } };
    const step = { ...body, operation, targetId, permission: "security:self", code: currentCode(account.secret), password: PASSWORD };
    expect((await client.post("/api/auth/step-up", { ...step, password: newPassword })).statusCode).toBe(401);
    expect((await client.post("/api/auth/step-up", { ...step, command: { newPassword, confirmation: PASSWORD } })).statusCode).toBe(400);
    const proof = await client.post("/api/auth/step-up", step);
    expect(proof.statusCode, proof.body).toBe(200);
    const response = await inject(staff, app, { method: "POST", url: "/api/commands/" + operation + "/" + targetId,
      headers: { origin: env.ADMIN_ORIGIN, "idempotency-key": randomUUID() }, cookies: { vpn_admin: account.sessionToken },
      payload: { ...body, confirmationId: proof.json().confirmationId } });
    expect(response.statusCode, response.body).toBe(200);
    expect((await client.get("/api/me")).statusCode).toBe(401);
    const credential = await staff.staffCredential.findUniqueOrThrow({ where: { userId: targetId } });
    expect(credential).toMatchObject({ version: 2, temporaryUntil: null });
    expect(await staff.passkeyCredential.count({ where: { userId: targetId, revokedAt: null } })).toBe(1);
    expect(await staff.adminTotp.count({ where: { userId: targetId } })).toBe(1);
    expect(JSON.stringify([response.body, await staff.auditLog.findMany(), await staff.adminCommand.findMany()])).not.toContain(newPassword);
    const login = await client.post("/api/auth/login", { username: account.username, password: newPassword });
    expect(login.json().step).toBe("verify_2fa");
  } finally { await app.close(); }
});

it("mzt_admin isolates staff keys by owner and realm and archives without DELETE", async () => {
  env.ADMIN_2FA_POLICY = "required";
  const app = await buildTestAdminApp();
  try {
    bind(app, staff);
    await passkeyDatabaseScope.run(staff, async () => {
      const owner = await createEnrolledAdmin("leader@example.invalid","OWNER");
      const member = await createEnrolledAdmin("member@example.invalid","ADMIN");
      const id = member.userId;
      const client = as(app, owner.sessionToken);
      const key = (userId: string, realm: "STAFF" | "CUSTOMER") => prisma.passkeyCredential.create({ data: {
        userId, realm, rpId: "admin.example.invalid", credentialId: randomUUID(), userHandle: randomUUID(),
        counter: 0n, transports: [], publicKey: Buffer.from("fixture"), deviceType: "singleDevice", backedUp: false, label: "key" } });
      const one = await key(id, "STAFF");
      const foreign = await key(owner.userId, "STAFF");
      const customerKey = await key(id, "CUSTOMER");
      await key(id, "STAFF");
      const path = "/api/staff/" + id + "/passkeys";
      const keys = await client.get(path);
      expect(keys.json().items).toHaveLength(2);
      for (const secret of [one.credentialId, one.userHandle, "publicKey", customerKey.id]) expect(keys.body).not.toContain(secret);
      expect((await as(app, member.sessionToken).get(path)).statusCode).toBe(403);
      for (const keyId of [foreign.id, customerKey.id])
        expect((await client.command("staff.passkey.revoke", id, 1, { keyId })).statusCode).toBe(404);
      expect((await client.command("staff.passkey.revoke", id, 1, { keyId: one.id })).statusCode).toBe(200);
      expect((await client.get(path)).json().items).toHaveLength(1);
      expect((await client.command("staff.passkeys.revoke", id, 2, {})).statusCode).toBe(200);
      expect((await prisma.passkeyCredential.findUniqueOrThrow({ where: { id: customerKey.id } })).revokedAt).toBeNull();
      expect((await client.command("staff.status", id, 3, { status: "DEACTIVATED" })).statusCode).toBe(200);
      expect((await client.command("staff.archive", id, 4, {})).statusCode).toBe(200);
      expect((await client.get("/api/staff?status=ARCHIVED")).json().items[0].id).toBe(id);
      expect(await staff.$queryRaw`SELECT has_table_privilege(current_user, '"User"', 'DELETE') AS allowed`).toEqual([{ allowed: false }]);
    });
  } finally { await app.close(); }
});

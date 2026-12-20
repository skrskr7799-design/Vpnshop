import { randomBytes, randomUUID } from "node:crypto";
import { staffUsernameSchema } from "@vpn/shared";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../../app";
import { env } from "../../config/env";
import { prisma } from "../../lib/prisma";
import { resetDatabase } from "../../test/db";
import { createUser } from "../../test/factories";
import { sha256 } from "../../lib/crypto";
import { hashPassword } from "../auth/password";
import { isUniqueViolation } from "../../lib/db-errors";
import { adminLogin, changeTemporaryStaffPassword, confirmEnrollment, startEnrollment } from "./auth/admin-auth.service";
import { adoptLegacyOwner, bootstrapOwner, recoverOwner } from "./auth/local-admin";
import { synchronizeAdminPolicy } from "./auth/policy";
import { currentCode } from "./auth/totp";
import { as, buildTestAdminApp, createAdminUser, createEnrolledAdmin, ctx, PASSWORD, prepareCommand } from "./admin.test-helpers";

const temp = "initial-staff-fixture-23";
const permanent = "replacement-fixture-34";
const previousPolicy = env.ADMIN_2FA_POLICY;
const previousMode = env.ADMIN_ACCESS_MODE;
const previousMailKey = env.MAIL_QUEUE_KEY;
let adminApp: FastifyInstance;
let publicApp: FastifyInstance;
beforeEach(async () => {
  await resetDatabase();
  adminApp = await buildTestAdminApp();
  publicApp = await buildApp();
});
afterEach(async () => {
  env.ADMIN_2FA_POLICY = previousPolicy;
  env.ADMIN_ACCESS_MODE = previousMode;
  env.MAIL_QUEUE_KEY = previousMailKey;
  await Promise.all([adminApp.close(), publicApp.close()]);
});
const local = { username: "first-owner", password: PASSWORD, correlationId: randomUUID() };
const publicPost = (path: string, payload: object) => publicApp.inject({ method: "POST", url: "/api/auth/" + path,
  headers: { origin: env.WEB_ORIGIN }, payload });
const direct = (session: string, operation: string, target: string, version: string | number,
  command: object, confirmationId?: string) => adminApp.inject({
  method: "POST", url: `/api/commands/${operation}/${encodeURIComponent(target)}`,
  headers: { origin: env.ADMIN_ORIGIN, "idempotency-key": randomUUID() }, cookies: { vpn_admin: session },
  payload: { expectedVersion: version, command, ...(confirmationId && { confirmationId }) },
});
async function passwordSession(username: string, password = PASSWORD) {
  const response = await adminApp.inject({ method: "POST", url: "/api/auth/login", headers: { origin: env.ADMIN_ORIGIN },
    payload: { username, password } });
  expect(response.json()).toEqual({ step: "authenticated" });
  return response.cookies.find(cookie => cookie.name === "vpn_admin")!.value;
}

it("normalizes only unambiguous ASCII usernames and serializes concurrent bootstrap", async () => {
  expect(staffUsernameSchema.parse("FiRsT-OWNER")).toBe("first-owner");
  for (const invalid of [" ab", "ab", "ab c", "øwner", "owner\n", " A..." ]) expect(staffUsernameSchema.safeParse(invalid).success).toBe(false);
  const requests = await Promise.allSettled([bootstrapOwner(local), bootstrapOwner({ ...local, username: "second-owner" })]);
  expect(requests.filter(result => result.status === "fulfilled")).toHaveLength(1);
  expect(await prisma.user.count({ where: { role: "OWNER" } })).toBe(1);
  await expect(bootstrapOwner(local)).rejects.toMatchObject({ code: "STAFF_ALREADY_INITIALIZED" });
  const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "admin.owner.bootstrap" } });
  expect(audit).toMatchObject({ actorId: null, correlationId: local.correlationId });
  expect(JSON.stringify(audit)).not.toContain(local.password);
  await expect(prisma.staffCredential.create({ data: { username: "INVALID", passwordHash: "fixture", user: { create: { role: "ADMIN" } } } })).rejects.toBeTruthy();
});

it("adopts a selected legacy admin once, preserving credentials and invalidating sessions", async () => {
  const admin = await createEnrolledAdmin("legacy@example.invalid");
  const hash = (await prisma.staffCredential.findUniqueOrThrow({ where: { userId: admin.userId } })).passwordHash;
  await expect(bootstrapOwner(local)).rejects.toMatchObject({ code: "STAFF_ALREADY_INITIALIZED" });
  const req = { username: admin.username, correlationId: randomUUID(), incident: "TEST-1234" };
  await expect(adoptLegacyOwner(req)).resolves.toMatchObject({ id: admin.userId, role: "OWNER" });
  await expect(adoptLegacyOwner(req)).rejects.toMatchObject({ code: "OWNER_ALREADY_EXISTS" });
  expect((await prisma.staffCredential.findUniqueOrThrow({ where: { userId: admin.userId } })).passwordHash).toBe(hash);
  expect(await prisma.adminTotp.count()).toBe(1);
  expect(await prisma.adminRecoveryCode.count()).toBe(10);
  expect((await as(adminApp, admin.sessionToken).get("/api/me")).statusCode).toBe(401);
  await expect(recoverOwner({ ...req, password: permanent, resetTotp: true, restoreStatus: false })).resolves.toMatchObject({ id: admin.userId });
  expect(await prisma.adminTotp.count()).toBe(0);
  expect(JSON.stringify(await prisma.auditLog.findMany())).not.toContain(permanent);
});

it("enforces OWNER grants on direct commands, consumes temporary staff password once and rejects case aliases", async () => {
  const owner = await createEnrolledAdmin("owner@example.invalid", "OWNER");
  const admin = await createEnrolledAdmin("staff-admin@example.invalid");
  const support = await createEnrolledAdmin("support@example.invalid", "SUPPORT");
  const own = as(adminApp, owner.sessionToken);
  const staff = { username: "New.Staff", role: "ADMIN", temporaryPassword: temp };
  const customer = { email: "customer@example.invalid" };
  for (const actor of [admin, support]) {
    const api = as(adminApp, actor.sessionToken);
    expect((await api.command("staff.create", "new", 0, staff)).statusCode).toBe(403);
    expect((await api.command("user.create", "new", 0, customer)).statusCode).toBe(403);
    expect((await api.post("/api/auth/step-up", { operation: "staff.create", permission: "staff:write", targetId: "new",
      expectedVersion: 0, command: staff, reason: "Provision fixture staff", password: PASSWORD })).statusCode).toBe(403);
  }
  expect((await own.command("staff.create", "new", 0, staff)).statusCode).toBe(200);
  expect((await own.command("staff.create", "new", 0, { ...staff, username: "nEW.staff" })).json().error.code).toBe("STAFF_USERNAME_IN_USE");
  const login = await adminLogin({ username: "new.staff", password: temp }, ctx);
  if (login.step !== "change_password") throw new Error("Expected restricted first login");
  expect(await prisma.adminSession.count({ where: { user: { staffCredential: { is: { username: "new.staff" } } } } })).toBe(0);
  const changed = await Promise.allSettled([changeTemporaryStaffPassword(login.stageToken, permanent, ctx),
    changeTemporaryStaffPassword(login.stageToken, permanent, ctx)]);
  expect(changed.filter(result => result.status === "fulfilled")).toHaveLength(1);
  await expect(adminLogin({ username: "new.staff", password: temp }, ctx)).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
  await expect(adminLogin({ username: "new.staff", password: permanent }, ctx)).resolves.toMatchObject({ step: "enroll_2fa" });
  expect(JSON.stringify(await prisma.adminCommand.findMany())).not.toContain(temp);
  expect(JSON.stringify(await prisma.auditLog.findMany())).not.toContain(temp);
});

it("reserves email without a credential and approves only the independently verified claim", async () => {
  const owner = await createEnrolledAdmin("owner@example.invalid", "OWNER");
  const admin = await createEnrolledAdmin("admin@example.invalid");
  const existing = await createUser({ email: "occupied@example.invalid" });
  const input = { email: "new-user@example.invalid" };
  const create = (email: string) => direct(owner.sessionToken, "user.create", "new", 0, { email });
  expect((await create(existing.email!)).json().error.code).toBe("USER_EMAIL_IN_USE");
  const reservations = await Promise.all([create(input.email), create(input.email)]);
  expect(reservations.map(reply => reply.statusCode)).toEqual([200, 200]);
  expect(reservations[0]!.json().result).toEqual(reservations[1]!.json().result);
  expect(await prisma.pendingRegistration.count({ where: { email: input.email, passwordHash: null } })).toBe(1);
  const attacker = await publicPost("register", { email: input.email, name: "AttackerFixture", password: temp });
  const claimant = await publicPost("register", { email: input.email, name: "ClaimantFixture", password: permanent });
  const reference = claimant.json().registrationReference as string;
  const request = await prisma.pendingRegistration.findFirstOrThrow({ where: { approvalHash: sha256(reference) } });
  expect(request.tokenHash).toBeNull();
  expect(await prisma.notificationOutbox.count()).toBe(0);
  expect(await prisma.user.findUnique({ where: { email: input.email } })).toBeNull();
  const login = await publicPost("login", { email: input.email, name: "ClaimantFixture", password: permanent });
  expect(login.statusCode).toBe(401);
  expect(login.cookies).toHaveLength(0);
  const activate = (registrationReference: string) => direct(admin.sessionToken, "user.registration.activate",
    request.id, request.createdAt.toISOString(), { registrationReference });
  expect((await activate(attacker.json().registrationReference)).json().error.code).toBe("REGISTRATION_REFERENCE_MISMATCH");
  const replies = await Promise.all([activate(reference), activate(reference)]);
  expect(replies.map(result => result.statusCode).sort()).toEqual([200, 404]);
  expect(await prisma.pendingRegistration.count({ where: { email: input.email } })).toBe(0);
  const user = await prisma.user.findUniqueOrThrow({ where: { email: input.email }, include: { identities: true } });
  expect(user).toMatchObject({ emailVerifiedAt: null, activationRequired: false, manualActivatedAt: expect.any(Date) });
  expect(user.identities[0]).toMatchObject({ passwordHash: request.passwordHash, passwordRecoveryRequired: false });
  expect((await publicPost("login", { email: input.email, name: "AttackerFixture", password: temp })).statusCode).toBe(401);
  expect((await publicPost("login", { email: input.email, name: "ClaimantFixture", password: permanent })).statusCode).toBe(200);
  expect(await prisma.order.count()).toBe(0);
  expect(await prisma.paymentTransaction.count()).toBe(0);
  expect(await prisma.subscription.count()).toBe(0);
  expect(await prisma.panelBinding.count()).toBe(0);
  expect(JSON.stringify(await prisma.auditLog.findMany())).not.toContain(reference);
});

it("cancels a mismatched request and preserves the original self-registration password", async () => {
  const admin = await createEnrolledAdmin("operator@example.invalid");
  const email = "pending-registration@example.invalid";
  const register = () => publicPost("register", { email, name: "Fixture_" + randomBytes(4).toString("hex"), password: permanent });
  const wrong = (await register()).json().registrationReference;
  const right = (await register()).json().registrationReference;
  const rows = (await as(adminApp, admin.sessionToken).get("/api/users/registrations")).json();
  expect(rows.items).toHaveLength(2);
  expect(JSON.stringify(rows)).not.toContain("approvalHash");
  expect(JSON.stringify(rows)).not.toContain("passwordHash");
  const current = await prisma.pendingRegistration.findFirstOrThrow({ where: { approvalHash: sha256(right) } });
  const other = await prisma.pendingRegistration.findFirstOrThrow({ where: { approvalHash: sha256(wrong) } });
  expect((await direct(admin.sessionToken, "user.registration.cancel", other.id, other.createdAt.toISOString(), {})).statusCode).toBe(200);
  expect((await direct(admin.sessionToken, "user.registration.activate", current.id, current.createdAt.toISOString(),
    { registrationReference: right })).statusCode).toBe(200);
  expect((await publicPost("login", { email, password: permanent })).statusCode).toBe(200);
  const user = await prisma.user.findUniqueOrThrow({ where: { email }, include: { identities: true } });
  expect(user.emailVerifiedAt).toBeNull();
  expect(user.identities[0]).toMatchObject({ passwordHash: current.passwordHash, passwordRecoveryRequired: false });
  const blocked = await prisma.user.update({ where: { id: user.id }, data: { status: "BLOCKED", activationRequired: true } });
  expect((await direct(admin.sessionToken, "user.activate", blocked.id, blocked.updatedAt.toISOString(), {})).json().error.code)
    .toBe("ACCOUNT_BLOCKED");
});

it.each(["OWNER","ADMIN"] as const)("assigns a permanent password without SMTP or email ownership as %s", async role => {
  const actor = await createEnrolledAdmin("operator@example.invalid",role);
  const email = "manual@example.invalid";
  const user = await prisma.user.create({data:{email,manualActivatedAt:new Date(),
    identities:{create:{provider:"EMAIL",providerId:email,passwordRecoveryRequired:true}}}});
  const version = user.updatedAt.toISOString();
  const previous = env.MAIL_TRANSPORT_ENABLED;
  try {
    env.MAIL_TRANSPORT_ENABLED = "false";
    expect((await direct(actor.sessionToken,"user.password.set",user.id,version,{password:"x".repeat(11)})).statusCode).toBe(400);
    const result = await as(adminApp,actor.sessionToken).command("user.password.set",user.id,version,
      {password:permanent},{omitReason:true});
    expect(result.statusCode,result.body).toBe(200);
    expect((await publicPost("login",{email,password:permanent})).statusCode).toBe(200);
    expect(await prisma.user.findUniqueOrThrow({where:{id:user.id},include:{identities:true}})).toMatchObject({
      emailVerifiedAt:null,manualActivatedAt:user.manualActivatedAt,status:"ACTIVE",activationRequired:false,
      identities:[{passwordRecoveryRequired:false,verifiedAt:null}],
    });
  } finally { env.MAIL_TRANSPORT_ENABLED = previous; }
});

it("requires step-up for a permanent password change and invalidates customer sessions and reset proofs", async () => {
  const admin = await createEnrolledAdmin("operator@example.invalid");
  const support = await createEnrolledAdmin("support@example.invalid", "SUPPORT");
  const email = "access@example.invalid";
  const user = await prisma.user.create({ data: { email, emailVerifiedAt: new Date(),
    identities: { create: { provider: "EMAIL", providerId: email, passwordHash: await hashPassword(temp) } } } });
  const token = randomUUID();
  const reset = await prisma.verificationToken.create({ data: { userId: user.id, email, type: "PASSWORD_RESET",
    expiresAt: new Date(Date.now() + 60_000), tokenHash: sha256(token) } });
  const previousLogin = await publicPost("login", { email, password: temp });
  expect(previousLogin.statusCode).toBe(200);
  const version = user.updatedAt.toISOString();
  expect((await direct(support.sessionToken, "user.password.set", user.id, version, { password: permanent })).statusCode).toBe(403);
  const noProof = await direct(admin.sessionToken, "user.password.set", user.id, version, { password: permanent });
  expect(noProof.json().error.code).toBe("STEP_UP_REQUIRED");
  await prisma.adminTotp.update({ where: { userId: admin.userId }, data: { lastUsedStep: null } });
  const proof = await as(adminApp, admin.sessionToken).post("/api/auth/step-up", { operation: "user.password.set",
    permission: "users:write", targetId: user.id, expectedVersion: version, command: { password: permanent },
    password: PASSWORD, code: currentCode(admin.secret) });
  expect(proof.statusCode).toBe(200);
  expect((await direct(admin.sessionToken, "user.password.set", user.id, version, { password: permanent },
    proof.json().confirmationId)).statusCode).toBe(200);
  expect(await prisma.sessionFamily.count({ where: { userId: user.id, revokedAt: null } })).toBe(0);
  expect((await prisma.verificationToken.findUniqueOrThrow({ where: { id: reset.id } })).usedAt).toBeTruthy();
  expect((await publicPost("reset-password", { token, password: temp })).json().error.code).toBe("INVALID_TOKEN");
  expect((await publicPost("login", { email, password: temp })).statusCode).toBe(401);
  expect((await publicPost("login", { email, password: permanent })).statusCode).toBe(200);
  expect(JSON.stringify(await prisma.auditLog.findMany())).not.toContain(permanent);
  const oauth = await prisma.user.create({ data: { identities: { create: { provider: "GOOGLE", providerId: randomUUID() } } } });
  expect((await as(adminApp, admin.sessionToken).command("user.password.set", oauth.id, oauth.updatedAt.toISOString(),
    { password: permanent })).json().error.code).toBe("PASSWORD_NOT_CONFIGURED");
});

it("queues the same password recovery email with a shared budget and never creates an OAuth-only password", async () => {
  const admin = await createEnrolledAdmin("operator@example.invalid");
  const support = await createEnrolledAdmin("support@example.invalid", "SUPPORT");
  const email = "recovery@example.invalid";
  const user = await prisma.user.create({ data: { email, emailVerifiedAt: new Date(),
    identities: { create: [
      { provider: "EMAIL", providerId: email, passwordHash: await hashPassword(temp) },
      { provider: "GOOGLE", providerId: randomUUID() },
    ] } } });
  const api = as(adminApp, admin.sessionToken);
  const version = user.updatedAt.toISOString();
  env.MAIL_QUEUE_KEY = undefined;
  expect((await api.command("user.password.send_reset", user.id, version, {})).json().error.code).toBe("EMAIL_UNAVAILABLE");
  env.MAIL_QUEUE_KEY = randomBytes(32).toString("base64");
  expect((await direct(support.sessionToken, "user.password.send_reset", user.id, version, {})).statusCode).toBe(403);
  for (let index = 0; index < 3; index++) {
    const response = await api.command("user.password.send_reset", user.id, version, {});
    expect(response.statusCode).toBe(200);
    expect(response.json().result).toEqual({ id: user.id, resetQueued: true });
  }
  expect((await api.command("user.password.send_reset", user.id, version, {})).statusCode).toBe(429);
  expect(await prisma.notificationOutbox.count()).toBe(3);
  expect(await prisma.verificationToken.count({ where: { userId: user.id, type: "PASSWORD_RESET", usedAt: null } })).toBe(1);
  const oauth = await prisma.user.create({ data: { email: "oauth@example.invalid", emailVerifiedAt: new Date(),
    identities: { create: { provider: "TELEGRAM", providerId: randomUUID() } } } });
  expect((await api.command("user.password.send_reset", oauth.id, oauth.updatedAt.toISOString(), {})).json().error.code)
    .toBe("PASSWORD_NOT_CONFIGURED");
  await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: null } });
  const unverified = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  expect((await api.command("user.password.send_reset", user.id, unverified.updatedAt.toISOString(), {})).json().error.code)
    .toBe("PASSWORD_RESET_UNAVAILABLE");
});

it("distinguishes all policies and requires current factors for session and step-up", async () => {
  const admin = await createAdminUser({ email: "fresh@example.invalid", password: PASSWORD, role: "OWNER" });
  const enrolled = await createEnrolledAdmin("enrolled@example.invalid", "ADMIN");
  const first = as(adminApp, enrolled.sessionToken);
  const old = await adminLogin({ username: admin.username, password: PASSWORD }, ctx);
  expect(old.step).toBe("enroll_2fa");
  env.ADMIN_2FA_POLICY = "disabled";
  env.ADMIN_ACCESS_MODE = "public";
  await synchronizeAdminPolicy();
  expect((await first.get("/api/me")).statusCode).toBe(401);
  const session = await passwordSession(admin.username.toUpperCase());
  const api = as(adminApp, session);
  expect((await api.get("/api/me")).json().security).toMatchObject({ policy: "disabled", requiresTotp: false });
  const proof = await api.post("/api/auth/step-up", { operation: "staff.create", permission: "staff:write", targetId: "new",
    expectedVersion: "0", reason: "Provision test staff", command: { username: "planned", temporaryPassword: temp, role: "SUPPORT" },
    password: PASSWORD });
  expect(proof.statusCode).toBe(200);
  expect(await prisma.adminTotp.count()).toBe(1);
  env.ADMIN_2FA_POLICY = "optional";
  await synchronizeAdminPolicy();
  expect((await api.get("/api/me")).statusCode).toBe(401);
  await expect(adminLogin({ username: enrolled.username, password: PASSWORD }, ctx)).resolves.toMatchObject({ step: "verify_2fa" });
  const plain = as(adminApp, await passwordSession(admin.username));
  const request = await plain.command("staff.self.totp.enroll", admin.userId, 1, {});
  expect(request.statusCode).toBe(200);
  const staged = request.json().stageToken;
  const setup = await startEnrollment(staged);
  const activated = await confirmEnrollment(staged, currentCode(setup.secret), ctx);
  expect((await plain.get("/api/me")).statusCode).toBe(401);
  const verified = as(adminApp, activated.sessionToken);
  expect((await verified.get("/api/me")).json().security).toMatchObject({ requiresTotp: true });
  expect((await verified.command("staff.self.totp.disable", admin.userId, 1, {})).statusCode).toBe(200);
  expect((await verified.get("/api/me")).statusCode).toBe(401);
  env.ADMIN_2FA_POLICY = "disabled";
  await synchronizeAdminPolicy();
  expect((await api.get("/api/me")).statusCode).toBe(401);
});

it("revokes other staff sessions while preserving the current session", async () => {
  env.ADMIN_2FA_POLICY = "optional";
  const owner = await createAdminUser({ email: "session@example.invalid", password: PASSWORD, role: "OWNER" });
  const current = as(adminApp, await passwordSession(owner.username));
  const extra = as(adminApp, await passwordSession(owner.username));
  expect((await current.post("/api/auth/sessions/revoke-others")).statusCode).toBe(204);
  expect((await extra.get("/api/me")).statusCode).toBe(401);
  expect((await current.get("/api/me")).statusCode).toBe(200);
});

it("rejects an invitation after its issuing OWNER has been demoted", async () => {
  const issuer = await createEnrolledAdmin("issuer@example.invalid", "OWNER");
  const owner = await createEnrolledAdmin("other@example.invalid", "OWNER");
  const mail = "invite@example.invalid";
  const invited = await as(adminApp, issuer.sessionToken).command("staff.invite", mail, 0, { email: mail, role: "SUPPORT" });
  expect(invited.statusCode).toBe(200);
  const change = await as(adminApp, owner.sessionToken).command("staff.role", issuer.userId, 1, { role: "ADMIN" });
  expect(change.statusCode).toBe(200);
  const reply = await adminApp.inject({ method: "POST", url: "/api/auth/invitations/accept", headers: { origin: env.ADMIN_ORIGIN },
    payload: { token: invited.json().invitationToken, username: "would-be-staff", password: temp } });
  expect(reply.json().error.code).toBe("INVITE_INVALID");
  expect(await prisma.staffCredential.count()).toBe(2);
});

it("linearizes mutually deactivating owners", async () => {
  const alice = await createEnrolledAdmin("alice@example.invalid", "OWNER");
  const bob = await createEnrolledAdmin("bob@example.invalid", "OWNER");
  const responses = await Promise.all([
    as(adminApp, alice.sessionToken).command("staff.status", bob.userId, 1, { status: "DEACTIVATED" }),
    as(adminApp, bob.sessionToken).command("staff.status", alice.userId, 1, { status: "DEACTIVATED" }),
  ]);
  const outcomes = responses.map(reply => [reply.statusCode, reply.statusCode === 200 ? "ok" : reply.json().error?.code]);
  expect(outcomes.filter(([status]) => status === 200), JSON.stringify(outcomes)).toHaveLength(1);
  expect(await prisma.user.count({ where: { role: "OWNER", status: "ACTIVE" } })).toBe(1);
  const duplicate = await prisma.staffCredential.create({ data: { username: alice.username, passwordHash: "fixture",
    user: { create: { role: "OWNER" } } } }).catch(error => error);
  expect(isUniqueViolation(duplicate)).toBe(true);
});

const activation = "user.registration.activate";
const configure = "settings.registration_activation";
const manual = (activationPolicyVersion: number) => ({ activationPolicyVersion, independentlyVerified: true });
const mode = (allowActivationWithoutReference: boolean) => ({ allowActivationWithoutReference });
async function application(email = "activation@example.invalid") {
  const name = "Review_" + randomBytes(4).toString("hex");
  const res = await publicPost("register", { email, name, password: permanent });
  expect(res.statusCode).toBe(202);
  const registrationReference = res.json().registrationReference as string;
  const row = await prisma.pendingRegistration.findFirstOrThrow({ where: { approvalHash: sha256(registrationReference) } });
  return { ...row, name, registrationReference, version: row.createdAt.toISOString() };
}

it("activation policy defaults to strict and only OWNER can change it without changing registration channels", async () => {
  const owner = await createEnrolledAdmin("policy@example.invalid", "OWNER");
  const api = as(adminApp, owner.sessionToken);
  const admin = await createEnrolledAdmin("review@example.invalid");
  const support = await createEnrolledAdmin("help@example.invalid", "SUPPORT");
  const claim = await application();
  const settings = async () => (await api.get("/api/operations/settings")).json();
  await prisma.adminOperationalSettings.deleteMany();
  expect(await settings()).toMatchObject({ version: 0, ...mode(false) });
  expect((await direct(admin.sessionToken, activation, claim.id, claim.version, {})).statusCode).toBe(400);
  expect((await api.command(activation, claim.id, claim.version, manual(0))).json().error.code).toBe("REGISTRATION_REFERENCE_REQUIRED");
  expect((await api.command(configure, "default", 0, mode(true), { expired: true })).statusCode).toBe(403);
  const channels = { registrationEnabled: false, emailRegistrationEnabled: false, googleRegistrationEnabled: true, telegramRegistrationEnabled: false };
  const thresholds = { paymentLagWarnSeconds: 600, fulfillmentLagWarnSeconds: 120 };
  for (const actor of [admin, support]) {
    expect((await direct(actor.sessionToken, configure, "default", 0, mode(true))).statusCode).toBe(403);
    for (const [op, body] of [["settings.update", thresholds], ["settings.registration", channels]] as const)
      expect((await direct(actor.sessionToken, op, "default", 0, { ...body, ...mode(true) })).statusCode)
        .toBe(actor === admin ? 400 : 403);
  }
  expect((await direct(support.sessionToken, activation, claim.id, claim.version, manual(0))).statusCode).toBe(403);
  expect((await direct("no-staff-session", configure, "default", 0, mode(true))).statusCode).toBe(401);
  expect((await direct("no-staff-session", activation, claim.id, claim.version, manual(0))).statusCode).toBe(401);
  expect((await as(adminApp, admin.sessionToken).command("settings.registration", "default", 0, channels)).statusCode).toBe(200);
  const key = randomUUID();
  const enable = () => api.command(configure, "default", 1, mode(true), { key });
  const receipt = await enable();
  expect(receipt.statusCode, receipt.body).toBe(200);
  expect((await enable()).json()).toEqual(receipt.json());
  expect((await api.command(configure, "default", 1, mode(false))).json().error.code).toBe("VERSION_CONFLICT");
  expect(await settings()).toMatchObject({ version: 2, ...channels, ...mode(true) });
  expect((await publicPost("register", { email: "closed@example.invalid", name: "ClosedName", password: permanent })).statusCode).toBe(403);
  expect(await prisma.pendingRegistration.count()).toBe(1);
  expect(await prisma.user.count({ where: { role: "USER" } })).toBe(0);
  expect(await prisma.auditLog.count({ where: { action: configure, actorId: owner.userId } })).toBe(1);
});

it("activation policy binds the independent decision to one claim and preserves unverified ownership, name and audit", async () => {
  const owner = await createEnrolledAdmin("owner@example.invalid", "OWNER");
  const admin = await createEnrolledAdmin("operator@example.invalid");
  const api = as(adminApp, admin.sessionToken);
  const claim = await application();
  const enable = await as(adminApp, owner.sessionToken).command(configure, "default", 0, mode(true));
  expect(enable.statusCode, enable.body).toBe(200);
  const list = (await api.get("/api/users/registrations")).json();
  expect(list.items).toMatchObject([{ id: claim.id, activationPolicyVersion: 1, multipleClaims: false }]);
  const raw = (body: object) => direct(admin.sessionToken, activation, claim.id, claim.version, body);
  expect((await raw({ ...manual(1), independentlyVerified: false })).statusCode).toBe(400);
  expect((await raw({ ...manual(1), registrationReference: randomUUID() })).statusCode).toBe(400);
  expect((await raw({ registrationReference: randomUUID() })).json().error.code).toBe("REGISTRATION_REFERENCE_MISMATCH");
  for (const reason of [claim.registrationReference, claim.approvalHash!]) {
    expect((await api.command(activation, claim.id, claim.version, manual(1), { reason })).statusCode).toBe(400);
  }
  expect((await api.command(activation, claim.id, claim.version, manual(1), { expired: true })).statusCode).toBe(403);
  expect((await api.command(activation, claim.id, claim.version, manual(1), { reason: "fixture audit insert failure" })).statusCode).toBe(500);
  expect(await prisma.pendingRegistration.count()).toBe(1);
  const key = randomUUID();
  const approve = () => api.command(activation, claim.id, claim.version, manual(1), { key });
  const result = await approve();
  expect(result.statusCode, result.body).toBe(200);
  expect((await approve()).json()).toEqual(result.json());
  expect((await api.command(activation, claim.id, claim.version, manual(1))).statusCode).toBe(404);
  const user = await prisma.user.findUniqueOrThrow({ where: { email: claim.email }, include: { identities: true, mztName: true } });
  expect(user).toMatchObject({ emailVerifiedAt: null, manualActivatedAt: expect.any(Date), mztName: { name: claim.name },
    identities: [{ verifiedAt: null, passwordHash: claim.passwordHash }] });
  const audit = await prisma.auditLog.findMany({ where: { action: activation } });
  expect(audit).toMatchObject([{ actorId: admin.userId, outcome: "SUCCEEDED", reason: "Integration test command",
    data: { registrationId: claim.id, id: user.id, ...mode(true), ...manual(1) } }]);
  const visible = JSON.stringify([audit, await prisma.adminCommand.findMany(), list, result.json()]);
  for (const secret of [claim.registrationReference, claim.approvalHash, claim.passwordHash, claim.tokenHash, permanent,
    "approvalHash", "tokenHash", "passwordHash", "registrationReference"]) if (secret) expect(visible).not.toContain(secret);
  expect(await prisma.subscription.count() + await prisma.periodGrant.count() + await prisma.fulfillmentJob.count() +
    await prisma.panelBinding.count() + await prisma.panelInventory.count()).toBe(0);
});

it("activation policy rejects conflicting claimants across pages, cancelled and expired claims", async () => {
  const owner = await createEnrolledAdmin("owner@example.invalid", "OWNER");
  const api = as(adminApp, owner.sessionToken);
  await api.command(configure, "default", 0, mode(true));
  const first = await application();
  const second = await application();
  const page = (await api.get("/api/users/registrations?limit=1")).json();
  expect(page.items).toMatchObject([{ multipleClaims: true }]);
  for (const claim of [first, second]) {
    expect((await api.command(activation, claim.id, claim.version, manual(1))).json().error.code).toBe("REGISTRATION_REFERENCE_REQUIRED");
  }
  expect(await prisma.pendingRegistration.count()).toBe(2);
  expect((await direct(owner.sessionToken, "user.registration.cancel", second.id, second.version, {})).statusCode).toBe(200);
  expect((await api.command(activation, second.id, second.version, manual(1))).statusCode).toBe(404);
  await prisma.pendingRegistration.update({ where: { id: first.id }, data: { expiresAt: new Date(0) } });
  expect((await api.command(activation, first.id, first.version, manual(1))).statusCode).toBe(404);
  expect(await prisma.user.count({ where: { role: "USER" } })).toBe(0);
});

it("activation policy fences stale proofs after restoration and staff revocation and serializes competing operators", async () => {
  const owner = await createEnrolledAdmin("owner@example.invalid", "OWNER");
  const admin = await createEnrolledAdmin("operator@example.invalid");
  const api = as(adminApp, owner.sessionToken);
  const other = as(adminApp, admin.sessionToken);
  const claim = await application();
  await api.command(configure, "default", 0, mode(true));
  const prepare = (version: number) => prepareCommand(admin.sessionToken, activation, claim.id, claim.version, manual(version));
  const send = (payload: object) => adminApp.inject({ method: "POST", url: "/api/commands/" + activation + "/" + claim.id,
    cookies: { vpn_admin: admin.sessionToken }, headers: { origin: env.ADMIN_ORIGIN, "idempotency-key": randomUUID() }, payload });
  const stale = await prepare(1);
  expect((await api.command(configure, "default", 1, mode(false))).statusCode).toBe(200);
  expect((await send(stale)).json().error.code).toBe("VERSION_CONFLICT");
  expect((await other.command(activation, claim.id, claim.version, manual(2))).statusCode).toBe(409);
  await api.command(configure, "default", 2, mode(true));
  expect((await send(stale)).statusCode).toBe(409);
  const revoked = await prepare(3);
  await prisma.user.update({ where: { id: admin.userId }, data: { role: "SUPPORT" } });
  expect([401,403]).toContain((await send(revoked)).statusCode);
  const second = as(adminApp, (await createEnrolledAdmin("second@example.invalid")).sessionToken);
  const replies = await Promise.all([api, second].map(operator => operator.command(activation, claim.id, claim.version, manual(3))));
  expect(replies.map(r => r.statusCode).sort()).toEqual([200,404]);
  expect(await prisma.auditLog.count({ where: { action: activation } })).toBe(1);
});

it("activation policy serializes an OWNER restoring strict mode against an ADMIN confirming a claim", async () => {
  const owner = as(adminApp, (await createEnrolledAdmin("owner@example.invalid", "OWNER")).sessionToken);
  const admin = as(adminApp, (await createEnrolledAdmin("admin@example.invalid")).sessionToken);
  const claim = await application();
  expect((await owner.command(configure, "default", 0, mode(true))).statusCode).toBe(200);
  const [restore, approve] = await Promise.all([
    owner.command(configure, "default", 1, mode(false)),
    admin.command(activation, claim.id, claim.version, manual(1)),
  ]);
  expect(restore.statusCode).toBe(200);
  expect(await prisma.adminOperationalSettings.findUnique({ where: { id: "default" } }))
    .toMatchObject({ version: 2, ...mode(false) });
  if (approve.statusCode === 200) {
    expect(await prisma.auditLog.findFirst({ where: { action: activation } }))
      .toMatchObject({ data: { registrationId: claim.id, ...mode(true), ...manual(1) } });
    expect(await prisma.pendingRegistration.count()).toBe(0);
  } else {
    expect(approve.json().error.code).toBe("VERSION_CONFLICT");
    expect(await prisma.pendingRegistration.count()).toBe(1);
    expect(await prisma.user.count({ where: { role: "USER" } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: activation } })).toBe(0);
  }
});

it("requires sensitive reasons and forbids foreign self-change and non-owner staff writes", async () => {
  const owner = await createEnrolledAdmin("owner04@example.invalid","OWNER");
  for (const role of ["ADMIN","SUPPORT"] as const) {
    const actor = await createEnrolledAdmin(role.toLowerCase()+"04@example.invalid",role);
    const client = as(adminApp, actor.sessionToken);
    for (const route of ["/staff/invitations", "/staff/"+owner.userId+"/resets", "/staff/"+owner.userId+"/passkeys"])
      expect((await client.get("/api"+route)).statusCode).toBe(403);
    for (const operation of ["staff.archive","staff.unarchive","staff.passkeys.revoke","staff.invite.revoke","staff.totp.cancel"])
      expect((await direct(actor.sessionToken, operation, owner.userId, 1, {})).statusCode).toBe(403);
    expect((await client.command("staff.self.password.change", owner.userId, 1,
      { newPassword: permanent, confirmation: permanent })).statusCode).toBe(403);
    expect((await direct(owner.sessionToken, "staff.archive", actor.userId, 1, {})).statusCode).toBe(400);
    expect((await direct(owner.sessionToken, "staff.sessions.revoke", actor.userId, 1, {})).statusCode).toBe(403);
  }
});

it.each(["staff.password.reset", "staff.status"])("fences self password change against %s and outstanding login stages", async operation => {
  const owner = await createEnrolledAdmin("other@example.invalid","OWNER");
  const actor = await createEnrolledAdmin("change@example.invalid","OWNER");
  const prior = await adminLogin({ username: actor.username, password: PASSWORD }, ctx);
  expect(prior.step).toBe("verify_2fa");
  const self = as(adminApp, actor.sessionToken);
  const admin = as(adminApp, owner.sessionToken);
  const pair = await Promise.all([
    admin.command(operation, actor.userId, 1, operation === "staff.status" ? { status:"DEACTIVATED" } : { temporaryPassword:temp }),
    self.command("staff.self.password.change", actor.userId, 1, { newPassword: permanent, confirmation: permanent }),
  ]);
  expect(pair.filter(response => response.statusCode === 200)).toHaveLength(1);
  expect([401,409]).toContain(pair.find(response => response.statusCode !== 200)!.statusCode);
  expect(await prisma.staffChallenge.count({ where: { userId: actor.userId, consumedAt:null } })).toBe(0);
  expect(await prisma.adminSession.count({ where: { userId: actor.userId, revokedAt:null } })).toBe(0);
  expect(await prisma.staffCredential.findUnique({ where: { userId: actor.userId } })).toMatchObject({ version:2 });
});

it("preserves TOTP across forced replacement and deactivation, never reauthorizes the old invitation", async () => {
  const first = await createEnrolledAdmin("leader@example.invalid","OWNER");
  const issuer = await createEnrolledAdmin("issuer@example.invalid","OWNER");
  const admin = as(adminApp, first.sessionToken);
  const email = "new@example.invalid";
  const issued = await as(adminApp, issuer.sessionToken).command("staff.invite", email, 0, { email,role:"SUPPORT" });
  const id = issuer.userId;
  const replace = async (password: string, next: string) => {
    const login = await adminLogin({ username:issuer.username, password }, ctx);
    if (login.step !== "change_password") throw new Error("Missing temporary password stage");
    expect((await changeTemporaryStaffPassword(login.stageToken, next, ctx)).step).toBe("verify_2fa");
  };
  expect((await admin.command("staff.password.reset", id, 1, { temporaryPassword:temp })).statusCode).toBe(200);
  await replace(temp,permanent);
  const version = (await prisma.staffCredential.findUniqueOrThrow({ where:{ userId:id } })).version;
  expect((await admin.command("staff.status", id, version, { status:"BLOCKED" })).statusCode).toBe(200);
  expect((await admin.command("staff.status", id, version+1, { status:"DEACTIVATED" })).statusCode).toBe(200);
  expect((await admin.command("staff.restore", id, version+2, { temporaryPassword:temp })).statusCode).toBe(200);
  await replace(temp,permanent);
  expect((await admin.post("/api/auth/invitations/accept", { token:issued.json().invitationToken,password:permanent })).json().error.code).toBe("INVITE_INVALID");
  expect(await prisma.adminTotp.count({where:{userId:id}})).toBe(1);
});

it("OWNER manages independent account rules and customer denials without changing registration switches", async () => {
  const owner = await createEnrolledAdmin("identity@example.invalid", "OWNER");
  const api = as(adminApp, owner.sessionToken);
  const user = await prisma.user.create({ data: { role: "USER" } });
  const channels = { registrationEnabled: false, emailRegistrationEnabled: true, googleRegistrationEnabled: false, telegramRegistrationEnabled: true };
  await prisma.adminOperationalSettings.upsert({ where: { id: "default" }, create: { id: "default", version: 9, ...channels },
    update: { version: 9, ...channels } });
  const rules = { addEmail: false, changeEmail: true, linkGoogle: true, linkTelegram: true, replaceTelegram: true, unlink: true };
  const policy = { ...rules, mode: "HYBRID", email: true, google: false, telegram: false };
  const op = "settings.account_policy";
  const limit = "user.identity_limits";
  for (const role of ["SUPPORT", "ADMIN"] as const) {
    const actor = await createEnrolledAdmin(role.toLowerCase() + "@example.invalid", role);
    expect((await direct(actor.sessionToken, op, "default", 9, policy)).statusCode).toBe(403);
    expect((await direct(actor.sessionToken, limit, user.id, 0, rules)).statusCode).toBe(403);
  }
  expect((await api.command(op, "default", 9, policy, { expired: true })).statusCode).toBe(403);
  const changed = await api.command(op, "default", 9, policy);
  expect(changed.statusCode, changed.body).toBe(200);
  expect((await api.command(op, "default", 9, policy)).statusCode).toBe(409);
  expect((await api.get("/api/operations/settings")).json()).toMatchObject({ ...channels, identityRules: rules });
  const path = "/api/users/" + user.id + "/identity-limits";
  expect((await api.command(limit, user.id, 0, rules)).statusCode).toBe(200);
  expect(Object.values((await api.get(path)).json().effective)).toEqual(Array(6).fill(false));
  expect((await api.command(limit, user.id, 1, Object.fromEntries(Object.keys(rules).map(k => [k, false])))).statusCode).toBe(200);
  expect((await api.get(path)).json()).toMatchObject({ version: 2, effective: rules, denied: [] });
});

import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, expect, it } from "vitest";
import { env } from "../../config/env";
import { prisma } from "../../lib/prisma";
import { resetDatabase } from "../../test/db";
import { createUser } from "../../test/factories";
import { createSession } from "../auth/session.service";
import { buildApp } from "../../app";
import { currentCode } from "./auth/totp";
import { as, buildTestAdminApp, createEnrolledAdmin, PASSWORD, prepareCommand, type EnrolledAdmin } from "./admin.test-helpers";
import { financeFact, paidOrder } from "./admin.fixtures";

let app: FastifyInstance;
let alice: EnrolledAdmin;
let bob: EnrolledAdmin;
let first: ReturnType<typeof as>;
let second: ReturnType<typeof as>;
beforeEach(async () => {
  await resetDatabase();
  app = await buildTestAdminApp();
  alice = await createEnrolledAdmin("alice@example.invalid", "OWNER");
  bob = await createEnrolledAdmin("bob@example.invalid", "OWNER");
  first = as(app, alice.sessionToken);
  second = as(app, bob.sessionToken);
});
afterEach(async () => { await app.close(); });

const bodyOf = { code: "fixture", name: "Fixture", deviceLimit: 4 };
const offer = { name: "Test", amountMinor: 19000, durationMonths: 1, deviceLimit: 4, currency: "RUB" };
const reason = "Validate staff mutation";
const send = (staff: EnrolledAdmin, operation: string, target: string, payload: object, key = randomUUID()) =>
  app.inject({ method: "POST", url: `/api/commands/${operation}/${encodeURIComponent(target)}`,
    headers: { origin: env.ADMIN_ORIGIN, "idempotency-key": key }, cookies: { vpn_admin: staff.sessionToken }, payload });

it("issues a fresh TOTP proof, rejects cross-session use and returns one command after lost response", async () => {
  await prisma.adminTotp.update({ where: { userId: alice.userId }, data: { lastUsedStep: null } });
  const plan = await prisma.plan.create({ data: bodyOf });
  const input = { operation: "plan.publish", targetId: plan.id, permission: "plans:write", expectedVersion: "0", reason, command: offer };
  const proof = await first.post("/api/auth/step-up", { ...input, password: PASSWORD, code: currentCode(alice.secret) });
  expect(proof.statusCode).toBe(200);
  const body = { command: offer, confirmationId: proof.json().confirmationId, expectedVersion: "0", reason };
  expect((await send(bob, "plan.publish", plan.id, body)).json().error.code).toBe("STEP_UP_REQUIRED");

  const key = randomUUID();
  const requests = await Promise.all([send(alice, "plan.publish", plan.id, body, key), send(alice, "plan.publish", plan.id, body, key)]);
  expect(requests.map(reply => reply.statusCode)).toEqual([200, 200]);
  expect(requests[0]!.json()).toEqual(requests[1]!.json());
  expect((await send(alice, "plan.publish", plan.id, body)).json().error.code).toBe("STEP_UP_REQUIRED");
  expect((await send(alice, "plan.publish", plan.id, { ...body, command: { ...offer, name: "Unexpected" } }, key)).json().error.code)
    .toBe("IDEMPOTENCY_CONFLICT");
  expect(await prisma.offerVersion.count()).toBe(1);
  const audit = await prisma.auditLog.findFirstOrThrow({ where: { action: "plan.publish" } });
  expect(audit).toMatchObject({ role: "OWNER", permission: "plans:write", reason, commandId: requests[0]!.json().commandId });
  expect(JSON.stringify(audit)).not.toContain(PASSWORD);
  await expect(prisma.auditLog.update({ where: { id: audit.id }, data: { action: "rewrite" } })).rejects.toBeTruthy();
});

it("rejects stale/expired proofs and rolls back the local effect on failed audit", async () => {
  const plan = await prisma.plan.create({ data: bodyOf });
  expect((await first.command("plan.publish", plan.id, 0, offer, { expired: true })).json().error.code).toBe("STEP_UP_REQUIRED");
  const broken = await prepareCommand(alice.sessionToken, "plan.publish", plan.id, 0, offer, { reason: "fixture audit insert failure" });
  expect((await send(alice, "plan.publish", plan.id, broken)).statusCode).toBe(500);
  expect(await prisma.offerVersion.count()).toBe(0);
  expect(await prisma.adminCommand.count()).toBe(0);
  expect((await prisma.adminConfirmation.findUniqueOrThrow({ where: { id: broken.confirmationId } })).consumedAt).toBeNull();

  const proof = await prepareCommand(alice.sessionToken, "plan.publish", plan.id, 0, offer);
  let unblock!: () => void;
  let locked!: () => void;
  const gate = new Promise<void>(resolve => { unblock = resolve; });
  const acquired = new Promise<void>(resolve => { locked = resolve; });
  const contention = prisma.$transaction(async db => {
    await db.$queryRaw`SELECT id FROM "Plan" WHERE id = ${plan.id} FOR UPDATE`;
    locked();
    await gate;
  });
  try {
    await acquired;
    await prisma.adminConfirmation.update({ where: { id: proof.confirmationId }, data: { expiresAt: new Date(Date.now() + 400) } });
    const pending = send(alice, "plan.publish", plan.id, proof);
    await new Promise(resolve => setTimeout(resolve, 550));
    unblock();
    expect((await pending).json().error.code).toBe("STEP_UP_REQUIRED");
  } finally { unblock(); await contention; }
  expect(await prisma.offerVersion.count()).toBe(0);
  expect((await second.command("plan.publish", plan.id, 0, offer)).statusCode).toBe(200);
  expect((await first.command("plan.publish", plan.id, 0, offer)).json().error.code).toBe("VERSION_CONFLICT");
});

it("prevents two concurrent mutual demotions and invalidates a revoked actor's pre-issued proof", async () => {
  const pending = await prepareCommand(bob.sessionToken, "plan.create", "fixture", 0, bodyOf);
  const requests = await Promise.all([
    first.command("staff.role", bob.userId, 1, { role: "SUPPORT" }),
    second.command("staff.role", alice.userId, 1, { role: "SUPPORT" }),
  ]);
  expect(requests.filter(response => response.statusCode === 200)).toHaveLength(1);
  expect(await prisma.user.count({ where: { role: "OWNER", status: "ACTIVE" } })).toBe(1);
  if (requests[0]!.statusCode === 200) expect((await send(bob, "plan.create", "fixture", pending)).statusCode).toBe(401);
  const winner = requests[0]!.statusCode === 200 ? first : second;
  const self = winner === first ? alice : bob;
  expect((await winner.command("staff.role", self.userId, 1, { role: "SUPPORT" })).statusCode).toBe(409);
});

it("separates invitations and customer authentication, while preserving the existing OWNER", async () => {
  const invited = await first.command("staff.invite", "invite@example.invalid", 0, { email: "invite@example.invalid", role: "SUPPORT" });
  expect(invited.statusCode).toBe(200);
  const token = invited.json().invitationToken;
  expect(typeof token).toBe("string");
  expect(JSON.stringify(await prisma.adminCommand.findMany())).not.toContain(token);
  const accept = () => app.inject({ method: "POST", url: "/api/auth/invitations/accept",
    headers: { origin: env.ADMIN_ORIGIN }, payload: { token, password: PASSWORD } });
  expect((await Promise.all([accept(), accept()])).map(res => res.statusCode).sort()).toEqual([204, 400]);
  expect(await prisma.authIdentity.count({ where: { providerId: "invite@example.invalid" } })).toBe(0);
  const publicApp = await buildApp();
  try {
    const staff = await prisma.user.findFirstOrThrow({ where: { staffCredential: { is: { contactEmail: "invite@example.invalid" } } } });
    await expect(createSession(staff, {})).rejects.toMatchObject({ code: "ACCOUNT_BLOCKED" });
    const token = (await createSession(await createUser(), {})).accessToken;
    expect((await app.inject({ url: "/api/me", cookies: { vpn_at: token } })).statusCode).toBe(401);
    expect((await publicApp.inject({ url: "/api/staff" })).statusCode).toBe(404);
  } finally { await publicApp.close(); }
});

it("linearizes offer publishing with two admins", async () => {
  const plan = await prisma.plan.create({ data: bodyOf });
  const responses = await Promise.all([
    first.command("plan.publish", plan.id, 0, offer),
    second.command("plan.publish", plan.id, 0, { ...offer, amountMinor: 20000 }),
  ]);
  expect(responses.map(response => response.statusCode).sort()).toEqual([200, 409]);
  expect(await prisma.offerVersion.count()).toBe(1);
  expect((await prisma.plan.findUniqueOrThrow({ where: { id: plan.id } })).revision).toBe(1);
});

it("keeps independent holds, rejects old revision requeue and leaves the ledger unchanged", async () => {
  const user = await createUser();
  const { order } = await paidOrder(user.id);
  const initial = await prisma.subscription.findUniqueOrThrow({ where: { userId: user.id } });
  const oldest = await prisma.fulfillmentJob.findFirstOrThrow({ where: { assignment: { subscriptionId: initial.id } } });
  const created = await Promise.all([
    first.command("user.hold", user.id, initial.revision, { kind: "ADMIN" }),
    second.command("user.hold", user.id, initial.revision, { kind: "FRAUD" }),
  ]);
  expect(created.map(r => r.statusCode).sort()).toEqual([200, 409]);
  const sub = await prisma.subscription.findUniqueOrThrow({ where: { userId: user.id } });
  const extra = await second.command("user.hold", user.id, sub.revision, { kind: "FRAUD" });
  expect(extra.statusCode).toBe(200);
  const releases = await Promise.all([first, second].map(client =>
    client.command("user.release_hold", user.id, sub.revision, { holdId: extra.json().result.holdId })));
  expect(releases.map(response => response.statusCode).sort()).toEqual([200, 409]);
  expect(await prisma.serviceHold.count({ where: { subscriptionId: sub.id, releasedAt: null } })).toBe(1);
  expect((await first.command("job.requeue", oldest.id, initial.revision, {})).json().error.code).toBe("STALE_REVISION");
  expect((await first.command("order.reconcile", order.id, order.updatedAt.toISOString(), {})).statusCode).toBe(200);
  expect(await prisma.paymentCase.count({ where: { kind: "MANUAL_RECONCILIATION" } })).toBe(1);
  expect(await prisma.paymentTransaction.count()).toBe(1);
});

it("reserves confirmed refunds once, requires an independent approver and never emits a financial movement", async () => {
  const { order, capture } = await paidOrder((await createUser()).id);
  const version = order.updatedAt.toISOString();
  await financeFact(capture.accountId, "REFUND", 1000n, "RUB", capture.movementKey, capture.paymentId!);
  const request = { captureId: capture.id, amountMinor: "6000", currency: "RUB" };
  const concurrent = await Promise.all([
    first.command("refund.request", order.id, version, request), second.command("refund.request", order.id, version, request),
  ]);
  expect(concurrent.map(response => response.statusCode).sort()).toEqual([200, 409]);
  const winner = concurrent[0]!.statusCode === 200 ? first : second;
  const approver = winner === first ? second : first;
  const refundId = concurrent.find(response => response.statusCode === 200)!.json().result.refundId;
  expect((await winner.command("refund.approve", order.id, version, { refundId })).json().error.code).toBe("SAME_APPROVER");
  const outcomes = await Promise.all([
    winner.command("refund.approve", order.id, version, { refundId }),
    approver.command("refund.approve", order.id, version, { refundId }),
  ]);
  expect(outcomes.map(result => result.statusCode).sort()).toEqual([200, 409]);
  expect(outcomes.find(result => result.statusCode === 200)!.json().result.status).toBe("APPROVED_WAITING_PROVIDER");
  expect((await approver.command("refund.approve", order.id, version, { refundId })).json().error.code).toBe("ALREADY_DECIDED");
  expect(await prisma.refundIntent.count()).toBe(1);
  expect(await prisma.paymentTransaction.count()).toBe(2);
});

it("appends one traced time credit per approved incident with no order or financial record", async () => {
  const buyer = await createUser();
  const { grant } = await paidOrder(buyer.id);
  const command = { affectedPeriodId: grant.id, durationSeconds: 3600, incidentId: "support-incident" };
  expect((await first.command("subscription.compensate", buyer.id, 1, command)).json().error.code).toBe("COMPENSATION_POLICY_PENDING");
  process.env.ADMIN_COMPENSATION_POLICY = "incident-append-v1";
  try {
    const credit = await first.command("subscription.compensate", buyer.id, 1, command);
    expect(credit.statusCode).toBe(200);
    expect((await prisma.periodGrant.findUniqueOrThrow({ where: { id: credit.json().result.id } })))
      .toMatchObject({ basisGrantId: grant.id, orderId: null, allocationId: null, startAt: grant.endAt });
    expect((await second.command("subscription.compensate", buyer.id, credit.json().result.revision, command)).json().error.code)
      .toBe("INCIDENT_ALREADY_COMPENSATED");
    expect(await prisma.paymentTransaction.count()).toBe(1);
  } finally { delete process.env.ADMIN_COMPENSATION_POLICY; }
});

it("requires a separate approver for staff factor reset and keeps other staff sessions valid", async () => {
  const target = await createEnrolledAdmin("staff-reset@example.invalid", "SUPPORT");
  const request = await first.command("staff.totp.request", target.userId, 1, { recoveryCaseId: "STAFF-42" });
  expect(request.statusCode).toBe(200);
  const requestId = request.json().result.id;
  expect((await first.command("staff.totp.approve", target.userId, 1, { requestId })).json().error.code).toBe("SAME_APPROVER");
  expect((await second.command("staff.totp.approve", target.userId, 1, { requestId })).statusCode).toBe(200);
  expect((await as(app, target.sessionToken).get("/api/me")).statusCode).toBe(401);
  expect((await first.get("/api/me")).statusCode).toBe(200);
  expect(await prisma.adminTotp.findUnique({ where: { userId: target.userId } })).toBeNull();
  expect(await prisma.adminRecoveryCode.count({ where: { userId: target.userId } })).toBe(0);
  expect(await prisma.staffCredential.findUnique({ where: { userId: target.userId } })).toMatchObject({ version: 2 });
});

it("protects the only available OWNER when the other OWNER is locked out", async () => {
  await prisma.adminTotp.update({ where: { userId: bob.userId }, data: { lockedUntil: new Date(Date.now() + 60_000) } });
  const reply = await second.command("staff.role", alice.userId, 1, { role: "DISABLED" });
  expect(reply.json().error.code).toBe("LAST_OWNER");
  expect((await first.get("/api/me")).statusCode).toBe(200);
});

it("reconciles only a matching actor, operation, target, key and fingerprint without re-execution", async () => {
  const plan=await prisma.plan.create({data:bodyOf});
  const key=randomUUID();
  const prepared=await prepareCommand(alice.sessionToken,"plan.publish",plan.id,0,offer);
  const {confirmationId,...body}=prepared;
  const lookup=(staff:EnrolledAdmin, payload:object=body, requestKey=key, target=plan.id, operation="plan.publish") =>
    app.inject({method:"POST",url:`/api/command-receipts/${operation}/${encodeURIComponent(target)}`,
      headers:{origin:env.ADMIN_ORIGIN,"idempotency-key":requestKey},cookies:{vpn_admin:staff.sessionToken},payload});
  expect((await lookup(alice)).json()).toEqual({status:"NOT_CONFIRMED"});
  expect(await prisma.adminCommand.count()).toBe(0);
  expect((await prisma.adminConfirmation.findUniqueOrThrow({where:{id:confirmationId}})).consumedAt).toBeNull();
  const committed=await send(alice,"plan.publish",plan.id,prepared,key);
  expect(committed.statusCode).toBe(200);
  const audits=await prisma.auditLog.count({where:{action:"plan.publish"}});
  await prisma.adminConfirmation.update({where:{id:confirmationId},data:{expiresAt:new Date(Date.now()-1000)}});
  const matched=await lookup(alice);
  expect(matched.statusCode).toBe(200);
  expect(matched.headers["cache-control"]).toBe("no-store");
  expect(matched.json()).toEqual({status:"SUCCEEDED",commandId:committed.json().commandId,targetId:plan.id,operation:"plan.publish"});
  for(const miss of [await lookup(bob),await lookup(alice,{...body,command:{...offer,name:"Different"}}),
    await lookup(alice,body,randomUUID()),await lookup(alice,body,key,randomUUID())])
    expect(miss.json()).toEqual({status:"NOT_CONFIRMED"});
  expect((await lookup(alice,prepared)).statusCode).toBe(400);
  expect((await lookup(alice,body,key,plan.id,"staff.invite")).statusCode).toBe(404);
  expect((await lookup(alice,{expectedVersion:"1",command:{isActive:true}},key,plan.id,"plan.update")).statusCode).toBe(404);
  expect(await prisma.offerVersion.count()).toBe(1);
  expect(await prisma.adminCommand.count()).toBe(1);
  expect(await prisma.auditLog.count({where:{action:"plan.publish"}})).toBe(audits);
  expect((await app.inject({method:"POST",url:`/api/command-receipts/plan.publish/${plan.id}`,
    headers:{origin:"https://wrong.invalid","idempotency-key":key},cookies:{vpn_admin:alice.sessionToken},payload:body})).statusCode).toBe(403);
  await prisma.user.update({where:{id:alice.userId},data:{role:"SUPPORT"}});
  const denied=await lookup(alice);
  expect([401,403]).toContain(denied.statusCode);
  expect(denied.json()).not.toHaveProperty("commandId");
  await prisma.adminSession.updateMany({where:{userId:alice.userId},data:{revokedAt:new Date()}});
  expect((await lookup(alice)).statusCode).toBe(401);
});

it("retires only open assignments, isolates archive and restores with a fresh temporary credential", async () => {
  const target = await createEnrolledAdmin("archive@example.invalid", "SUPPORT");
  const id = target.userId;
  const user = await createUser();
  const statuses = ["OPEN", "IN_PROGRESS", "WAITING_CUSTOMER", "RESOLVED", "CLOSED"] as const;
  const cases = await Promise.all(statuses.map(status => prisma.supportCase.create({ data: {
    status, category: "OTHER", userId: user.id, assigneeId: id, fingerprint: status, requestKeyHash: randomUUID(),
  } })));
  const status = (version: number, value: string) => first.command("staff.status", id, version, { status: value });
  expect((await first.command("staff.archive", id, 1, {})).statusCode).toBe(409);
  expect((await status(1, "BLOCKED")).statusCode).toBe(200);
  expect(await prisma.supportCase.count({ where: { assigneeId: id } })).toBe(5);
  expect((await status(2, "ACTIVE")).statusCode).toBe(200);
  const results = await Promise.all([status(3, "DEACTIVATED"), second.command("staff.status", id, 3, { status: "DEACTIVATED" })]);
  expect(results.map(r => r.statusCode).sort()).toEqual([200, 409]);
  expect(results.find(r => r.statusCode === 200)!.json().result.unassigned).toBe(3);
  for (const row of cases) {
    const next = await prisma.supportCase.findUniqueOrThrow({ where: { id: row.id } });
    if (["CLOSED", "RESOLVED"].includes(row.status)) expect(next).toEqual(row);
    else { expect(next.assigneeId).toBeNull(); expect(+next.updatedAt).toBeGreaterThan(+row.updatedAt); }
  }
  expect(await prisma.supportEvent.count()).toBe(0);
  expect((await first.command("staff.archive", id, 4, {})).statusCode).toBe(200);
  expect((await first.get("/api/staff")).body).not.toContain(id);
  expect((await first.get("/api/staff?status=ARCHIVED&limit=1")).json().items).toMatchObject([{ id, status: "ARCHIVED" }]);
  const temporaryPassword = randomUUID();
  expect((await first.command("staff.restore", id, 5, { temporaryPassword })).statusCode).toBe(409);
  expect((await first.command("staff.unarchive", id, 5, {})).json().result.status).toBe("DEACTIVATED");
  expect((await status(6, "ACTIVE")).statusCode).toBe(409);
  const restored = await first.command("staff.restore", id, 6, { temporaryPassword });
  expect(restored.statusCode).toBe(200);
  expect(restored.body).not.toContain(temporaryPassword);
  const credential = await prisma.staffCredential.findUniqueOrThrow({ where: { userId: id } });
  expect(credential).toMatchObject({ version: 7, archivedAt: null, deactivatedAt: null });
  expect(+credential.temporaryUntil! - Date.now()).toBeCloseTo(86400000, -4);
  expect(await prisma.adminTotp.count({ where: { userId: id } })).toBe(1);
  expect(await prisma.supportCase.count({ where: { assigneeId: id } })).toBe(2);
  expect((await as(app, target.sessionToken).get("/api/me")).statusCode).toBe(401);
});

it.each([["staff.role","role","ADMIN"],["staff.role","role","DISABLED"],["staff.status","status","BLOCKED"],
  ["staff.password.reset","temporaryPassword","Test-only-temporary-04"]])("burns issuer and requester authority on %s %s %s", async (op, field, value) => {
  const target = await createEnrolledAdmin("target@example.invalid", "SUPPORT");
  const issue = await first.command("staff.invite", "inv@example.invalid", 0, { email: "inv@example.invalid", role: "ADMIN" });
  const request = await first.command("staff.totp.request", target.userId, 1, { recoveryCaseId: "CASE-4" });
  expect((await second.command(op!, alice.userId, 1, { [field!]: value })).statusCode).toBe(200);
  if (value === "ADMIN") expect((await second.command("staff.role", alice.userId, 2, { role: "OWNER" })).statusCode).toBe(200);
  if (value === "BLOCKED" || value === "DISABLED") expect((await second.command("staff.status", alice.userId, 2, { status: "ACTIVE" })).statusCode).toBe(200);
  const history = await second.get("/api/staff/invitations");
  expect(history.json().items[0].status).toBe("ISSUER_INVALIDATED");
  expect(history.body).not.toContain(issue.json().invitationToken);
  expect(history.body).not.toContain("tokenHash");
  expect((await second.get("/api/staff/" + target.userId + "/resets")).json().items[0]).toMatchObject({ status: "CANCELED", approvedBy: null });
  expect((await second.command("staff.totp.approve", target.userId, 1, { requestId: request.json().result.id })).statusCode).toBe(409);
  expect(await prisma.staffInvite.count({ where: { expiresAt: { gt: new Date() } } })).toBe(0);
});

it("requires proof for optional reason and accepts exactly one concurrent revoke or consumption", async () => {
  const email = "invite@example.invalid";
  const issue = () => first.command("staff.invite", email, 0, { email, role: "SUPPORT" });
  await issue();
  const active = (await issue()).json();
  const path = "/api/staff/invitations?limit=1";
  const page = (await first.get(path)).json();
  expect((await first.get(path + "&cursor=" + page.nextCursor)).json().items[0].status).toBe("REPLACED");
  const body = { expectedVersion: active.result.expiresAt, command: {} };
  const operation = "staff.invite.revoke";
  const targetId = active.result.id;
  expect((await send(alice, operation, targetId, body)).statusCode).toBe(403);
  await prisma.adminTotp.update({ where: { userId: alice.userId }, data: { lastUsedStep: null } });
  const proof = await first.post("/api/auth/step-up", { ...body, operation, targetId, permission: "staff:write",
    password: PASSWORD, code: currentCode(alice.secret) });
  expect(proof.statusCode).toBe(200);
  const pair = await Promise.all([send(alice, operation, targetId, { ...body, confirmationId: proof.json().confirmationId }),
    first.post("/api/auth/invitations/accept", { token: active.invitationToken, password: PASSWORD })]);
  expect(pair.map(r => r.statusCode)).toSatisfy((codes: number[]) => codes.join() === "200,400" || codes.join() === "409,204");
});

it("distinguishes requester drift, expiry and explicit cancellation without inventing approval", async () => {
  const target = await createEnrolledAdmin("cases@example.invalid", "SUPPORT");
  const id = target.userId;
  const request = async () => (await first.command("staff.totp.request", id, 1, { recoveryCaseId: "TEST-04" })).json().result.id;
  const canceled = await request();
  expect((await second.command("staff.totp.cancel", id, 1, { requestId: canceled })).statusCode).toBe(200);
  const stale = await request();
  const expired = await request();
  await prisma.staffReset.update({ where: { id: expired }, data: { expiresAt: new Date(0) } });
  await prisma.staffCredential.update({ where: { userId: alice.userId }, data: { version: { increment: 1 } } });
  const history = (await second.get("/api/staff/" + id + "/resets")).json().items;
  expect(history).toEqual(expect.arrayContaining(["CANCELED","STALE","EXPIRED"].map(status =>
    expect.objectContaining({ status, canApprove: false, approvedBy: null }))));
  expect((await second.command("staff.totp.approve", id, 1, { requestId: stale })).statusCode).toBe(409);
});

it("serializes issuer retirement with acceptance and invalidates target-side resets and previous proofs", async () => {
  const email = "candidate04@example.invalid";
  const invitation = await first.command("staff.invite",email,0,{email,role:"ADMIN"});
  const request = await second.command("staff.totp.request", alice.userId, 1, { recoveryCaseId: "CASE-04" });
  const [accept, retire] = await Promise.all([
    first.post("/api/auth/invitations/accept", { token:invitation.json().invitationToken, password:PASSWORD }),
    second.command("staff.status",alice.userId,1,{status:"DEACTIVATED"}),
  ]);
  expect(retire.statusCode).toBe(200);
  expect([204,400]).toContain(accept.statusCode);
  const row = await prisma.staffInvite.findUniqueOrThrow({ where:{ id:invitation.json().result.id } });
  expect(Boolean(row.consumedAt)).toBe(accept.statusCode===204);
  expect(Boolean(row.revokedAt)).toBe(accept.statusCode===400);
  expect(await prisma.staffReset.findUnique({ where:{ id:request.json().result.id } })).toMatchObject({ cancellationReason:"LIFECYCLE", approvedBy:null });
});

it("paginates archived accounts with versioned replay and retains username reservations", async () => {
  const key = randomUUID();
  const ids = [];
  for (const name of ["retired-one","retired-two"]) {
    const target = await createEnrolledAdmin(name+"@example.invalid","SUPPORT");
    ids.push(target.userId);
    expect((await first.command("staff.status",target.userId,1,{status:"DEACTIVATED"})).statusCode).toBe(200);
    const archive = () => first.command("staff.archive",target.userId,2,{},{key});
    const saved = await archive();
    expect(saved.statusCode).toBe(200);
    expect((await archive()).json()).toEqual(saved.json());
    expect((await first.command("staff.create","new",0,{username:target.username,role:"SUPPORT",temporaryPassword:PASSWORD})).statusCode).toBe(409);
  }
  const url = "/api/staff?status=ARCHIVED&limit=1";
  const page = (await first.get(url)).json();
  const end = (await first.get(url+"&cursor="+page.nextCursor)).json();
  expect(end.nextCursor).toBeNull();
  expect([page.items[0].id,end.items[0].id].sort()).toEqual(ids.sort());
  expect((await first.get("/api/staff?cursor="+page.nextCursor)).statusCode).toBe(400);
});

it("two eligible approvers",async()=>{
 const c=await createEnrolledAdmin("third@example.invalid","ADMIN"),third=as(app,c.sessionToken);
 const {order,capture}=await paidOrder((await createUser()).id),v=order.updatedAt.toISOString();
 const refundId=(await first.command("refund.request",order.id,v,{captureId:capture.id,amountMinor:"6000",currency:"RUB"})).json().result.refundId;
 const key=randomUUID(), approve=(x:typeof first)=>x.command("refund.approve",order.id,v,{refundId},{key});
 const pair=await Promise.all([approve(second),approve(third)]);
 expect(pair.map(x=>x.statusCode).sort()).toEqual([200,409]);
 expect(pair.find(x=>x.statusCode===409)!.json().error.code).toBe("ALREADY_DECIDED");
 const i=pair.findIndex(x=>x.statusCode===200);
 const get=()=>prisma.refundIntent.findUniqueOrThrow({where:{id:refundId}});
 const old=await get();expect(old.approvedBy).toBe([bob,c][i]!.userId);
 expect((await approve([second,third][i]!)).json().commandId).toBe(pair[i]!.json().commandId);
 expect(await get()).toEqual(old);
 expect(await prisma.adminCommand.count({where:{operation:"refund.approve"}})).toBe(1);
 await expect(prisma.refundIntent.update({where:{id:refundId},data:{approvedBy:[c,bob][i]!.userId,approvedAt:new Date()}})).rejects.toThrow();
 expect(await get()).toEqual(old);
});
it("reopens a resolved manual case only on a new command", async()=>{
 const {order,payment}=await paidOrder((await createUser()).id);
 const run=(key:string)=> first.command("order.reconcile",order.id, order.updatedAt.toISOString(),{attemptId:payment.id},{key});
 const get=()=>prisma.paymentCase.findFirstOrThrow({where:{kind:"MANUAL_RECONCILIATION"}});
 const key=randomUUID(), opened=await run(key);
 expect(opened.statusCode).toBe(200);
 const row=await get();
 expect((await second.command("payment.case_review",row.id,row.updatedAt.toISOString(),{disposition:"RESOLVED"})).statusCode).toBe(200);
 const closed=await get();
 expect(closed.status).toBe("RESOLVED");
 expect((await run(key)).json().commandId).toBe(opened.json().commandId);
 expect(await get()).toEqual(closed);
 await prisma.payment.update({where:{id:payment.id},data:{nextCheckAt:null}});
 const fresh=await run(randomUUID());
 expect(fresh.statusCode).toBe(200);
 expect(fresh.json().commandId).not.toBe(opened.json().commandId);
 expect(await get()).toMatchObject({id:closed.id,status:"OPEN",episode:2});
 expect((await second.command("payment.case_review",row.id,closed.updatedAt.toISOString(),{disposition:"RESOLVED"})).statusCode).toBe(409);

 expect(await prisma.paymentCase.count({where:{kind:"MANUAL_RECONCILIATION"}})).toBe(1);
 expect((await prisma.payment.findUniqueOrThrow({where:{id:payment.id}})).nextCheckAt).not.toBeNull();
});

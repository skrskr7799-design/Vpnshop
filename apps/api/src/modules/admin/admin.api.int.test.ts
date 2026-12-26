import { members } from "./audience-members";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "../../config/env";
import { sha256 } from "../../lib/crypto";
import { prisma } from "../../lib/prisma";
import { resetDatabase } from "../../test/db";
import { createJob, createOrder, createUser } from "../../test/factories";
import { createSession } from "../auth/session.service";
import { deliverCampaignBatch } from "./audience-campaigns";
import { buildAdminApp } from "./admin-app";
import { paidOrder, financeFact } from "./admin.fixtures";
import { as, buildTestAdminApp, createEnrolledAdmin, type EnrolledAdmin } from "./admin.test-helpers";

let app: FastifyInstance;
let admin: EnrolledAdmin;
let support: EnrolledAdmin;
let api: ReturnType<typeof as>;
let supportApi: ReturnType<typeof as>;

beforeEach(async () => {
  await resetDatabase();
  app = await buildTestAdminApp();
  admin = await createEnrolledAdmin("root@example.com", "ADMIN");
  support = await createEnrolledAdmin("support@example.com", "SUPPORT");
  api = as(app, admin.sessionToken);
  supportApi = as(app, support.sessionToken);
});
afterEach(() => app.close());

describe("защита периметра", () => {
  it("без сессии все данные закрыты", async () => {
    for (const url of ["/api/me", "/api/plans", "/api/dashboard", "/api/jobs", "/api/audit"]) {
      expect((await app.inject({ method: "GET", url })).statusCode, url).toBe(401);
    }
    const forged = await app.inject({ method: "GET", url: "/api/plans", cookies: { vpn_admin: "forged-token" } });
    expect(forged.statusCode).toBe(401);
  });

  it("изменяющий запрос без нужного Origin отклоняется (CSRF)", async () => {
    const cookies = { vpn_admin: admin.sessionToken };
    const payload = { code: "x1", name: "X", deviceLimit: 1 };
    const none = await app.inject({ method: "POST", url: "/api/plans", cookies, payload });
    const evil = await app.inject({ method: "POST", url: "/api/plans", cookies, payload, headers: { origin: "https://evil.example" } });
    expect(none.statusCode).toBe(403);
    expect(none.json().error.code).toBe("BAD_ORIGIN");
    expect(evil.statusCode).toBe(403);
    expect(await prisma.plan.count()).toBe(0);
    // чтение Origin не требует
    expect((await app.inject({ method: "GET", url: "/api/plans", cookies })).statusCode).toBe(200);
  });

  it("IP вне списка получает 404, как будто админки нет; подделка X-Forwarded-For не помогает", async () => {
    const guarded = await buildTestAdminApp({ allowedCidrs: ["10.0.0.0/8"] });
    const outside = await guarded.inject({ method: "GET", url: "/api/me", remoteAddress: "203.0.113.9" });
    const spoofed = await guarded.inject({
      method: "GET",
      url: "/api/me",
      remoteAddress: "203.0.113.9",
      headers: { "x-forwarded-for": "10.1.2.3" },
    });
    const inside = await guarded.inject({ method: "GET", url: "/api/me", remoteAddress: "10.1.2.3" });

    expect(outside.statusCode).toBe(404);
    expect(spoofed.statusCode).toBe(404);
    expect(inside.statusCode).toBe(401); // дошли до проверки сессии
    await guarded.close();
  });

  it("публичный API не содержит маршрутов админки", async () => {
    const { buildApp } = await import("../../app");
    const publicApp = await buildApp();
    for (const url of ["/api/dashboard", "/api/audit", "/api/jobs"]) {
      expect((await publicApp.inject({ method: "GET", url })).statusCode, url).toBe(404);
    }
    await publicApp.close();
  });
});

it("isolates SUPPORT, masks contacts and excludes finance-only blocks and internal metadata", async () => {
  const customer = await createUser({ email: "secret-customer@example.invalid" });
  const order = await createOrder(customer.id);
  for (const path of ["/api/users", "/api/jobs", "/api/plans", "/api/support/cases", "/api/operations/status"]) {
    expect((await supportApi.get(path)).statusCode).toBe(200);
  }
  const dashboard = (await supportApi.get("/api/dashboard")).json();
  expect(dashboard).not.toHaveProperty("finance");
  expect(dashboard.users.data.total).toBe(1);
  expect((await supportApi.get("/api/users/" + customer.id)).body).not.toContain(customer.email!);
  expect((await supportApi.get("/api/orders/" + order.id)).headers["cache-control"]).toBe("no-store");
  for (const path of ["/api/audit", "/api/staff", "/api/payments/transactions", `/api/orders/${order.id}/finance`]) {
    expect((await supportApi.get(path)).statusCode).toBe(403);
  }
  expect((await supportApi.command("staff.role", admin.userId, 1, { role: "SUPPORT" })).statusCode).toBe(403);
  await prisma.user.update({ where: { id: admin.userId }, data: { role: "SUPPORT" } });
  expect((await api.get("/api/audit")).statusCode).toBe(403);
});

it("finds customers by exact credential and business references without extending SUPPORT finance access", async () => {
  const buyer = await createUser();
  await prisma.user.update({ where: { id: buyer.id }, data: {
    email: "mzt-customer@example.invalid", emailVerifiedAt: new Date(), displayName: "MZT Customer",
    identities: { create: { provider: "TELEGRAM", providerId: "153908452" } },
  } });
  const { order, capture } = await paidOrder(buyer.id);
  const payment = await prisma.payment.findUniqueOrThrow({ where: { id: capture.paymentId! } });
  const subscription = await prisma.subscription.findUniqueOrThrow({ where: { userId: buyer.id } });
  const find = (query: string, actor = supportApi) => actor.post("/api/users/search", { query });

  for (const term of ["MZT-CUSTOMER@example.invalid", "MZT Customer", "153908452", order.id, subscription.id]) {
    const response = await find(term);
    expect(response.statusCode).toBe(200);
    expect(response.json().items).toMatchObject([{ id: buyer.id, email: "m•••@example.invalid" }]);
    expect(response.body).not.toContain("mzt-customer@example.invalid");
    expect(response.headers["cache-control"]).toBe("no-store");
  }

  expect((await find(payment.id)).json().items).toEqual([]);
  expect((await find(payment.id, api)).json().items).toMatchObject([{ id: buyer.id }]);
  expect((await find(admin.userId, api)).json().items).toEqual([]);
  expect((await find("MZT%Customer")).json().items).toEqual([]);
  await prisma.user.update({ where: { id: buyer.id }, data: { emailVerifiedAt: null } });
  expect((await find("mzt-customer@example.invalid")).json().items).toEqual([]);
  expect((await supportApi.post("/api/users/search", { query: "MZT Customer", role: "OWNER" })).statusCode).toBe(400);
  expect((await app.inject({ method: "POST", url: "/api/users/search", payload: { query: payment.id },
    headers: { origin: env.ADMIN_ORIGIN } })).statusCode).toBe(401);
});

it("version-checks and audits global and individual subscription link preferences behind access permissions", async () => {
  const customer = await createUser();
  const global = await api.command("settings.subscription_link_policy", "default", 0, { allowed: false });
  expect(global.statusCode).toBe(200);
  expect((await api.get("/api/operations/settings")).json()).toMatchObject({ version: 1, subscriptionLinkAllowed: false });
  expect((await api.command("settings.subscription_link_policy", "default", 0, { allowed: true })).json().error.code).toBe("VERSION_CONFLICT");

  const operation = "user.subscription_link_policy";
  const input = { expectedVersion: customer.updatedAt.toISOString(), command: { policy: "ALLOW" }, reason: "Fixture access review" };
  expect((await supportApi.command(operation, customer.id, input.expectedVersion, input.command)).statusCode).toBe(403);
  const withoutProof = await app.inject({ method: "POST", url: "/api/commands/" + operation + "/" + customer.id,
    cookies: { vpn_admin: admin.sessionToken }, headers: { origin: env.ADMIN_ORIGIN, "Idempotency-Key": randomUUID() }, payload: input });
  expect(withoutProof.json().error.code).toBe("STEP_UP_REQUIRED");
  const { statusCode } = await api.command(operation, customer.id, input.expectedVersion, input.command);
  expect(statusCode).toBe(200);
  expect((await api.get("/api/users/" + customer.id)).json().subscriptionLinkPolicy).toBe("ALLOW");
  expect((await supportApi.get("/api/users/" + customer.id)).json()).not.toHaveProperty("subscriptionLinkPolicy");
  expect(await prisma.auditLog.count({ where: { action: operation, entityId: customer.id } })).toBe(1);
});

it("lists only the targeted customer's session history and revokes it idempotently through the command protocol", async () => {
  const target = await createUser();
  const other = await createUser();
  const targetSession = await createSession(target, { loginMethod: "EMAIL", userAgent: "Fixture target", ip: "198.51.100.24" });
  await createSession(other, { loginMethod: "GOOGLE", userAgent: "Fixture other", ip: "192.0.2.94" });
  const url = "/api/users/" + target.id + "/sessions";
  const first = await api.get(url);
  expect(first.json().items).toMatchObject([{ userAgent: "Fixture target", loginMethod: "EMAIL", state: "ACTIVE",
    client: { deviceType: null, browser: null, os: null },
    network: { prefix: "198.51.100.0/24", source: "session_issue_or_refresh", approximateCity: null } }]);
  expect(first.body).not.toMatch(/Fixture other|tokenHash|192\.0\.2|198\.51\.100\.24/);
  expect(first.body).not.toContain(targetSession.refreshToken);
  expect((await supportApi.get(url)).statusCode).toBe(403);
  expect((await api.get("/api/users/" + admin.userId + "/sessions")).statusCode).toBe(404);
  const key = randomUUID();
  const run = () => api.command("user.sessions.revoke", target.id, target.updatedAt.toISOString(), {}, { key });
  const changed = await run();
  expect(changed.statusCode).toBe(200);
  expect((await run()).json().commandId).toBe(changed.json().commandId);
  expect((await api.get(url)).json().items[0]).toMatchObject({ state: "REVOKED", network: { prefix: null } });
  expect(await prisma.sessionFamily.count({ where: { userId: other.id, revokedAt: null } })).toBe(1);
});

it("uses the same configured cutoffs in dashboard alerts and investigation lists", async () => {
  const customer = await createUser();
  const first = await createOrder(customer.id, { status: "PENDING" });
  const second = await createOrder(customer.id, { status: "PENDING" });
  const old = new Date(Date.now() - 95_000);
  await prisma.adminOperationalSettings.upsert({ where: { id: "default" },
    create: { id: "default", paymentLagWarnSeconds: 60, fulfillmentLagWarnSeconds: 60 },
    update: { paymentLagWarnSeconds: 60, fulfillmentLagWarnSeconds: 60 } });
  const payment = await prisma.payment.create({ data: { orderId: first.id, provider: "PLATEGA",
    status: "PROCESSING", amount: 100, currency: "RUB", updatedAt: old } });
  await prisma.payment.create({ data: { orderId: second.id, provider: "PLATEGA",
    status: "PROCESSING", amount: 100, currency: "RUB" } });
  const job = await createJob(first.id);
  await prisma.fulfillmentJob.update({ where: { id: job.id }, data: { nextAttemptAt: old } });
  await createJob(second.id);
  const dashboard = (await api.get("/api/dashboard")).json();
  expect(dashboard.payments.data.stuck).toBe(1);
  expect(dashboard.jobs.data.overdue).toBe(1);
  expect((await api.get("/api/jobs?overdue=true")).json().items).toMatchObject([{ id: job.id }]);
  const attempts = await api.get("/api/payments/attempts?stuck=true");
  expect(attempts.json().items).toMatchObject([{ id: payment.id, orderId: first.id }]);
  expect(attempts.body).not.toMatch(/providerData|redirectUrl|externalId/);
  expect((await supportApi.get("/api/payments/attempts?stuck=true")).statusCode).toBe(403);
});

it("sends service notices once, keeps content out of the audit, and isolates reading and acknowledgement", async () => {
  const target = await createUser();
  const other = await createUser();
  const targetSession = await createSession(target, {});
  const otherSession = await createSession(other, {});
  const text = "Проверка сервисного уведомления";
  const key = randomUUID();
  const body = { title: "Обновление", body: text };
  const send = () => api.command("user.notice.send", target.id, target.updatedAt.toISOString(), body, { key });
  expect((await supportApi.command("user.notice.send", target.id, target.updatedAt.toISOString(), body)).statusCode).toBe(403);
  const sent = await send();
  expect(sent.statusCode).toBe(200);
  expect((await send()).json()).toEqual(sent.json());
  const id = sent.json().result.id;
  const log = await prisma.auditLog.findFirstOrThrow({ where: { action: "user.notice.send", entityId: target.id } });
  expect(JSON.stringify(log)).not.toContain(text);
  expect(await prisma.customerNotice.count()).toBe(1);
  const { buildApp } = await import("../../app");
  const storefront = await buildApp();
  const owned = { vpn_at: targetSession.accessToken };
  const foreign = { vpn_at: otherSession.accessToken };
  const origin = { origin: env.WEB_ORIGIN };
  const read = (cookies: typeof owned) => storefront.inject({ method: "POST", headers: origin, cookies,
    url: "/api/me/notices/" + id + "/read" });
  try {
    expect((await storefront.inject({ url: "/api/me/notices", cookies: foreign })).json().items).toEqual([]);
    const inbox = await storefront.inject({ url: "/api/me/notices", cookies: owned });
    expect(inbox.headers["cache-control"]).toBe("private, no-store");
    expect(inbox.json().items).toMatchObject([{ id, ...body, readAt: null }]);
    expect((await read(foreign)).statusCode).toBe(404);
    expect((await storefront.inject({ url: "/api/me/notices/unread", cookies: owned })).json()).toEqual({ unread: 1 });
    expect((await read(owned)).statusCode).toBe(204);
    expect((await read(owned)).statusCode).toBe(204);
    expect((await storefront.inject({ url: "/api/me/notices/unread", cookies: owned })).json()).toEqual({ unread: 0 });
    expect((await api.get("/api/users/" + target.id + "/notices")).json().items[0].readAt).toBeTruthy();
  } finally { await storefront.close(); }
});

it("counts distinct paid customers registered in the same dashboard period and links to the same cohort", async () => {
  const newBuyer = await createUser();
  const newCustomer = await createUser();
  const olderBuyer = await createUser();
  await prisma.user.update({ where: { id: olderBuyer.id }, data: { createdAt: new Date(Date.now() - 60 * 86_400_000) } });
  await paidOrder(newBuyer.id);
  await paidOrder(newBuyer.id);
  await paidOrder(olderBuyer.id);

  const dashboard = (await api.get("/api/dashboard")).json();
  expect(dashboard.users.data).toMatchObject({ new: 2, paidInWindow: 1 });
  const query = new URLSearchParams({ registeredFrom: dashboard.range.from, registeredTo: dashboard.range.to });
  const registered = (await api.get("/api/users?" + query)).json().items;
  expect(registered.map((row: { id: string }) => row.id).sort()).toEqual([newBuyer.id, newCustomer.id].sort());
  query.set("paidInWindow", "true");
  expect((await api.get("/api/users?" + query)).json().items).toMatchObject([{ id: newBuyer.id }]);
  expect((await supportApi.get("/api/users?" + query)).statusCode).toBe(403);
  expect((await supportApi.get("/api/dashboard")).json().users.data).not.toHaveProperty("paidInWindow");
});

it("paginates 1001 users with timestamp ties, stable cursors and filter isolation", async () => {
  const createdAt = new Date("2026-01-01T00:00:00Z");
  await prisma.user.createMany({ data: Array.from({ length: 1001 }, (_, i) => ({
    email: `row-${i}@example.invalid`, createdAt,
  })) });
  const ids = new Set<string>();
  let cursor: string | null = null;
  do {
    const path: string = "/api/users?limit=100" + (cursor ? "&cursor=" + encodeURIComponent(cursor) : "");
    const response = await api.get(path);
    expect(response.statusCode).toBe(200);
    const page = response.json<{ items: { id: string }[]; nextCursor: string | null }>();
    for (const row of page.items) {
      expect(ids.has(row.id)).toBe(false);
      ids.add(row.id);
    }
    cursor = page.nextCursor;
    if (ids.size === 100) expect((await api.get("/api/users?status=ACTIVE&cursor=" + encodeURIComponent(cursor!))).statusCode).toBe(400);
  } while (cursor);
  expect(ids.size).toBe(1001);
});

it("sums verified CAPTURE, refunds and chargebacks by currency and marks stale/unavailable sources", async () => {
  const buyer = await createUser();
  const legacy = await createOrder((await createUser()).id, { status: "PAID" });
  const { capture, order } = await paidOrder(buyer.id);
  await financeFact(capture.accountId, "REFUND", 500n, "RUB", capture.movementKey, capture.paymentId!);
  await financeFact(capture.accountId, "CHARGEBACK_DEBIT", 250n, "RUB", capture.movementKey, capture.paymentId!);
  await financeFact(capture.accountId, "CAPTURE", 999n, "USD");
  const assignment = await prisma.desiredAssignment.findFirstOrThrow({ where: { grant: { orderId: order.id } } });
  await prisma.panelObservation.create({ data: { assignmentId: assignment.id, revision: assignment.revision, panelInstance: "fixture",
    remoteUserId: 321n, status: "ACTIVE", expiresAt: assignment.expiresAt, deviceLimit: assignment.deviceLimit, observedAt: new Date(),
    owner: "fixture", generation: 1n, comparison: "MATCH" } });
  const old = new Date(Date.now() - 65_000);
  await prisma.workerHeartbeat.create({ data: { id: "expired-fixture", observedAt: old, ready: true } });
  const fixture = await buildAdminApp({ logger: false, panel: { getMetadata: async () => { throw new Error("fixture unavailable"); } } });
  try {
    const response = await as(fixture, admin.sessionToken).get("/api/dashboard");
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      orders: { data: { paid: 1 } }, worker: { state: "STALE" }, panel: { state: "UNAVAILABLE", data: null },
      finance: { data: [
        { currency: "RUB", captured: "10000", allocated: "10000", refunded: "500", chargebackDebits: "250", net: "9250" },
        { currency: "USD", captured: "999", allocated: "0", unallocated: "999" },
      ] },
    });
    expect((await api.get("/api/orders/" + legacy.id)).json()).toMatchObject({ allocated: false, delivery: "NOT_REQUESTED" });
    const detail = (await api.get("/api/orders/" + order.id)).json();
    expect(detail).toMatchObject({ allocated: true, allocation: { captureId: capture.id }, period: { id: expect.any(String) }, job: { revision: 1 }, observations: [{ revision: 1, remoteUserId: "321", comparison: "MATCH" }] });
    expect(JSON.stringify(detail)).not.toMatch(/private-payload|subscriptionUrl|secretEnc/);
  } finally { await fixture.close(); }
});

it("keeps subscription write evidence in a scoped operator queue and protects budget resets by step-up", async () => {
  const user = await prisma.user.create({ data: { role: "USER", panelRotationUses: 2 } });
  const review = await prisma.panelAccessAction.create({ data: {
    userId: user.id, requestKey: randomUUID(), kind: "ROTATE", status: "REVIEW",
    subscriptionId: randomUUID(), revision: 1, customerRequested: true,
    replacementHash: "private-replacement-digest", targetHash: "private-binding-digest",
  } });
  const path = "/api/operations/panel-access";
  expect((await supportApi.get(path)).statusCode).toBe(403);
  expect((await supportApi.get("/api/operations/status")).json()).not.toHaveProperty("panelAccessReview");
  expect((await api.get("/api/operations/status")).json().panelAccessReview).toBe(1);
  const evidence = await api.get(path);
  expect(evidence.statusCode).toBe(200);
  expect(evidence.json().items).toMatchObject([{ id: review.id, userId: user.id, status: "REVIEW" }]);
  expect(evidence.body).not.toContain("private-");
  expect((await api.get(path + "?status=CONFIRMED")).json().items).toEqual([]);

  const pathToReset = "/api/commands/user.panel_access.reset_budget/" + user.id;
  const withoutProof = await app.inject({ method: "POST", url: pathToReset, cookies: { vpn_admin: admin.sessionToken },
    headers: { origin: env.ADMIN_ORIGIN, "idempotency-key": randomUUID() },
    payload: { expectedVersion: user.updatedAt.toISOString(), reason: "Verified owner request", command: {} } });
  expect(withoutProof.statusCode).toBe(403);
  expect(withoutProof.json().error.code).toBe("STEP_UP_REQUIRED");
  const request = () => api.command("user.panel_access.reset_budget", user.id, user.updatedAt.toISOString(), {});
  expect((await request()).statusCode).toBe(200);
  expect(await prisma.user.findUnique({ where: { id: user.id } })).toMatchObject({ panelRotationUses: 0 });
  expect(await prisma.panelAccessAction.findUnique({ where: { id: review.id } })).toMatchObject({ status: "REVIEW" });
  expect(await prisma.auditLog.count({ where: { action: "user.panel_access.reset_budget", entityId: user.id } })).toBe(1);
});

it("previews a fixed audience, rechecks marketing consent, and records one result per recipient", async () => {
  const optedIn = await createUser();
  const unsubscribed = await createUser();
  const excluded = await createUser();
  for (const user of [optedIn, unsubscribed]) {
    await prisma.user.update({ where: { id: user.id }, data: { marketingNoticesOptIn: true } });
  }
  const segment = await api.command("segment.create", "new", 0, { name: "Recent fixture", kind: "RECENT" });
  expect(segment.statusCode).toBe(200);
  const { id, revision } = segment.json().result;
  expect((await supportApi.get("/api/segments")).statusCode).toBe(403);
  const effect = { kind: "MARKETING", title: "Fixture campaign", body: "Internal campaign message" };
  const preview = await api.command("audience.preview", id, revision, effect);
  expect(preview.statusCode).toBe(200);
  expect(preview.json().result.count).toBe(2);
  const previewId = preview.json().result.id;
  const list = await api.get("/api/segments/preview/" + previewId);
  expect(list.json().recipients.map((row: { id: string }) => row.id).sort()).toEqual([optedIn.id, unsubscribed.id].sort());
  expect(list.body).not.toContain(excluded.email!);

  const publicApp = await (await import("../../app")).buildApp();
  try {
    const { accessToken } = await createSession(unsubscribed, {});
    const update = await publicApp.inject({ url: "/api/me/notices/preferences", method: "POST",
      cookies: { vpn_at: accessToken }, headers: { origin: env.WEB_ORIGIN }, payload: { marketing: false } });
    expect(update.statusCode).toBe(200);
  } finally { await publicApp.close(); }

  expect((await api.command("audience.apply", previewId, revision, { ...effect, title: "Changed campaign" })).json().error.code)
    .toBe("AUDIENCE_PREVIEW_CHANGED");
  const key = randomUUID();
  const applied = await api.command("audience.apply", previewId, revision, effect, { key });
  expect(applied.statusCode).toBe(200);
  expect(applied.json().result.outcomes).toEqual(expect.arrayContaining([
    { id: optedIn.id, status: "SENT" }, { id: unsubscribed.id, status: "NO_CONSENT" },
  ]));
  expect((await api.command("audience.apply", previewId, revision, effect, { key })).json()).toEqual(applied.json());
  expect(await prisma.customerNotice.findMany()).toMatchObject([{ userId: optedIn.id, marketing: true }]);
  expect(JSON.stringify(await prisma.auditLog.findMany({ where: { action: "audience.apply" } }))).not.toContain(effect.body);
});

it("revokes only the sessions captured at preview and skips changed recipients", async () => {
  const target = await createUser();
  const changed = await createUser();
  const effect = { kind: "REVOKE_SESSIONS" };
  const targetSession = await createSession(target, {});
  const preview = await api.command("audience.preview", "all", 0, effect);
  expect(preview.json().result.count).toBe(2);
  const createdAfter = await createUser();
  await createSession(createdAfter, {});
  await prisma.user.update({ where: { id: changed.id }, data: { displayName: "Changed since preview" } });
  const applied = await api.command("audience.apply", preview.json().result.id, 0, effect);
  expect(applied.statusCode).toBe(200);
  expect(applied.json().result.outcomes).toEqual(expect.arrayContaining([
    { id: target.id, status: "REVOKED" }, { id: changed.id, status: "CHANGED" },
  ]));
  const publicApp = await (await import("../../app")).buildApp();
  try {
    const response = await publicApp.inject({ url: "/api/me/notices/preferences", cookies: { vpn_at: targetSession.accessToken } });
    expect(response.statusCode).toBe(401);
  } finally { await publicApp.close(); }
  expect(await prisma.sessionFamily.count({ where: { userId: createdAfter.id, revokedAt: null } })).toBe(1);
});

it("exports only snapshot IDs and applies one incident credit per eligible customer without financial movements", async () => {
  const first = await createUser({ email: "private-compensation@example.invalid" });
  const second = await createUser();
  const ineligible = await createUser();
  const firstOrder = await paidOrder(first.id);
  await paidOrder(second.id);
  const effect = { kind: "COMPENSATE", incidentId: "panel-outage-fixture", days: 2 };
  const financeBefore = await prisma.paymentTransaction.count();
  vi.stubEnv("ADMIN_COMPENSATION_POLICY", "incident-append-v1");
  try {
    expect((await supportApi.command("audience.preview", "all", 0, effect)).statusCode).toBe(403);
    const preview = await api.command("audience.preview", "all", 0, effect);
    expect(preview.statusCode, preview.body).toBe(200);
    const { id } = preview.json().result;
    const url = `/api/segments/preview/${id}/export`;
    const other = await createEnrolledAdmin("other@example.invalid", "ADMIN");
    expect((await as(app, other.sessionToken).get(url)).statusCode).toBe(404);
    expect((await supportApi.get(url)).statusCode).toBe(403);
    const exported = await api.get(url);
    expect(exported.headers["content-disposition"]).toContain("attachment");
    expect(exported.headers["cache-control"]).toContain("no-store");
    expect(exported.body.split("\r\n")).toEqual(["customer_id", ...[first.id, second.id, ineligible.id].sort(), ""]);
    expect(exported.body).not.toContain(first.email);
    expect(await prisma.auditLog.count({ where: { action: "audience.export", entityId: id } })).toBe(1);

    const key = randomUUID();
    const applied = await api.command("audience.apply", id, 0, effect, { key });
    expect(applied.statusCode, applied.body).toBe(200);
    expect(applied.json().result.outcomes).toEqual(expect.arrayContaining([
      { id: first.id, status: "COMPENSATED" }, { id: second.id, status: "COMPENSATED" },
      { id: ineligible.id, status: "INELIGIBLE" },
    ]));
    expect((await api.command("audience.apply", id, 0, effect, { key })).json()).toEqual(applied.json());
    const freshPreview = await api.command("audience.preview", "all", 0, effect);
    const repeated = await api.command("audience.apply", freshPreview.json().result.id, 0, effect);
    expect(repeated.statusCode, repeated.body).toBe(200);
    expect(repeated.json().result.outcomes).toContainEqual({ id: first.id, status: "ALREADY_COMPENSATED" });
    const grants = await prisma.periodGrant.findMany({ where: { incidentId: effect.incidentId } });
    expect(grants).toHaveLength(2);
    expect(grants.find(grant => grant.basisGrantId === firstOrder.grant.id)?.startAt).toEqual(firstOrder.grant.endAt);
    expect(await prisma.paymentTransaction.count()).toBe(financeBefore);
    expect((await api.get(url)).statusCode).toBe(404);
  } finally {
    vi.unstubAllEnvs();
  }
});

it("delivers a large snapshot in atomic batches and rechecks each recipient's consent", async () => {
  const recipients = Array.from({ length: 205 }, () => ({ id: randomUUID(), marketingNoticesOptIn: true }));
  await prisma.user.createMany({ data: recipients });
  const effect = { kind: "MARKETING", title: "Large campaign", body: "Large campaign content" };
  const preview = await api.command("audience.preview", "all", 0, effect);
  expect(preview.statusCode, preview.body).toBe(200);
  expect(preview.json().result.count).toBe(205);
  const { id } = preview.json().result;
  const key = randomUUID();
  const applied = await api.command("audience.apply", id, 0, effect, { key });
  expect(applied.statusCode, applied.body).toBe(200);
  expect(applied.json().result).toEqual({ id, campaign: true, count: 205 });
  expect((await api.command("audience.apply", id, 0, effect, { key })).json()).toEqual(applied.json());
  expect(await prisma.customerNotice.count()).toBe(0);
  const [late] = recipients.sort((a,b) => b.id.localeCompare(a.id));
  const batches = await Promise.all([deliverCampaignBatch(), deliverCampaignBatch()]);
  expect(batches.reduce((sum, count) => sum + count, 0)).toBe(50);
  await prisma.user.update({ where: { id: late!.id }, data: { marketingNoticesOptIn: false } });
  const newCustomer = await createUser();
  for (let i = 0; i < 10; i++) await deliverCampaignBatch();
  expect(await deliverCampaignBatch()).toBe(0);
  expect(await prisma.customerNotice.count()).toBe(204);
  expect(await prisma.customerNotice.count({ where: { userId: { in: [late!.id, newCustomer.id] } } })).toBe(0);
  expect(await prisma.audienceCampaign.findUnique({ where: { id } })).toMatchObject({ title: null, body: null, completedAt: expect.any(Date) });
  expect(await prisma.audienceCampaignRecipient.count({ where: { campaignId: id, status: "NO_CONSENT" } })).toBe(1);
  const status = await api.get(`/api/segments/campaign/${id}`);
  expect(status.statusCode).toBe(200);
  expect(status.json()).toMatchObject({ total: 205, processed: 205, next: expect.any(String) });
  expect(status.json().items).toHaveLength(50);
  expect((await supportApi.get(`/api/segments/campaign/${id}`)).statusCode).toBe(403);
  expect(JSON.stringify(await prisma.auditLog.findMany({ where: { action: "audience.apply" } }))).not.toContain(effect.body);
});

it("masks active staff networks without widening access or returning networks for expired and revoked entries", async () => {
  const tokenHash = sha256(admin.sessionToken);
  const current = await prisma.adminSession.update({ where: { tokenHash }, data: {
    ip: "2001:db8:27:444::abcd", userAgent: "Mozilla/5.0 (Windows NT 10.0) Firefox/130.0",
  } });
  const old = { userId: admin.userId, userAgent: null, createdAt: new Date(1), lastSeenAt: new Date(1), ip: "192.0.2.71" };
  await prisma.adminSession.createMany({ data: [
    { ...old, tokenHash: sha256(randomUUID()), idleExpiresAt: new Date(1), expiresAt: current.expiresAt },
    { ...old, tokenHash: sha256(randomUUID()), idleExpiresAt: current.idleExpiresAt, expiresAt: current.expiresAt, revokedAt: new Date() },
  ] });
  const own = await api.get("/api/auth/sessions?limit=1");
  expect(own.statusCode).toBe(200);
  expect(own.headers["cache-control"]).toBe("no-store");
  expect(own.json().items).toMatchObject([{ id: current.id, current: true, state: "ACTIVE",
    client: { deviceType: "desktop", browser: "Firefox", os: "Windows" },
    network: { prefix: "2001:db8:27::/48", source: "login", approximateCity: null } }]);
  expect(own.body).not.toMatch(/444::abcd|tokenHash/);
  const history = await api.get("/api/auth/sessions?cursor=" + own.json().nextCursor);
  expect(history.statusCode).toBe(200);
  expect(history.json().items).toEqual(expect.arrayContaining(["EXPIRED", "REVOKED"].map(state =>
    expect.objectContaining({ current: false, state, network: { prefix: null, source: "login", approximateCity: null } }))));
  expect(history.body).not.toContain("192.0.2");
  const url = `/api/staff/${admin.userId}/sessions`;
  expect((await api.get(url)).statusCode).toBe(403);
  expect((await supportApi.get(url)).statusCode).toBe(403);
  const owner = await createEnrolledAdmin("owner@example.invalid", "OWNER");
  const inspected = await as(app, owner.sessionToken).get(url);
  expect(inspected.statusCode).toBe(200);
  expect(inspected.json().items[0]).toMatchObject({ id: current.id, current: false, network: { prefix: "2001:db8:27::/48" } });
});

it("resolves current audit usernames in one bounded lookup per page and preserves historical actor IDs", async () => {
  const absentId = randomUUID();
  const entries = await Promise.all([admin.userId, support.userId, absentId, null, admin.userId].map((actorId, index) =>
    prisma.auditLog.create({ data: { actorId, action: "fixture.audit", entity: "Fixture", createdAt: new Date(10000 - index),
      data: { privateFixture: "not-projected" }, ip: "198.51.100.59" } })));
  expect((await supportApi.get("/api/audit")).statusCode).toBe(403);
  expect((await supportApi.get("/api/audit/" + entries[0]!.id)).statusCode).toBe(403);
  await prisma.staffCredential.update({ where: { userId: admin.userId }, data: { username: "renamed-fixture" } });
  await prisma.staffCredential.update({ where: { userId: support.userId }, data: { deactivatedAt: new Date() } });
  const lookup = vi.spyOn(prisma.staffCredential, "findMany");
  try {
    const path = "/api/audit?action=fixture.audit&limit=4";
    const first = await api.get(path);
    expect(first.statusCode).toBe(200);
    expect(first.json().items.map((row: { actorUsername: string | null }) => row.actorUsername))
      .toEqual(["renamed-fixture", support.username, null, null]);
    expect(first.json().items.map((row: { actorId: string | null }) => row.actorId)).toEqual([admin.userId, support.userId, absentId, null]);
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenLastCalledWith({
      where: { userId: { in: [admin.userId, support.userId, absentId] } }, select: { userId: true, username: true },
    });
    const next = await api.get(path + "&cursor=" + first.json().nextCursor);
    expect(next.json().items).toMatchObject([{ id: entries[4]!.id, actorUsername: "renamed-fixture" }]);
    const detail = await api.get("/api/audit/" + entries[0]!.id);
    expect(detail.statusCode).toBe(200);
    expect(detail.json()).toMatchObject({ actorId: admin.userId, actorUsername: "renamed-fixture", delta: null });
    for (const response of [first, next, detail]) {
      expect(response.body).not.toMatch(/198\.51\.100|not-projected|passwordHash|contactEmail|example\.com/);
    }
    const anonymous = await api.get("/api/audit/" + entries[3]!.id);
    expect(anonymous.json()).toMatchObject({ actorId: null, actorUsername: null });
    expect((await prisma.auditLog.findUniqueOrThrow({ where: { id: entries[0]!.id } })).actorId).toBe(admin.userId);
  } finally { lookup.mockRestore(); }
  expect((await supportApi.get("/api/audit")).statusCode).toBe(401);
});

it("filters unlimited coverage before pagination and reuses effective dates for detail, history and reminders", async () => {
  const now = new Date();
  const soon = new Date(+now + 86400000);
  const distant = new Date("2100-06-01T00:00:00Z");
  const ids: string[] = [];
  for (let i = 0; i < 4; i++) {
    const customer = await createUser();
    ids.push(customer.id);
    const sub = await prisma.subscription.create({ data: { userId: customer.id } });
    const base = { subscriptionId: sub.id, createdAt: now, deviceLimit: 3, calendarVersion: 1 };
    await prisma.periodGrant.create({ data: { ...base, startAt: now, endAt: soon, adminCommandId: randomUUID(), serial: 1 } });
    await prisma.periodGrant.create({ data: { ...base, startAt: new Date(+soon + (i === 2 ? 1 : 0)),
      endAt: distant, adminCommandId: randomUUID(), serial: 2, adminEndAt: i === 3 ? soon : null } });
  }
  const path = "/api/subscriptions?limit=1&term=UNLIMITED";
  const first = await api.get(path);
  expect(first.statusCode, first.body).toBe(200);
  expect(first.json()).toMatchObject({ unlimitedCount: 2, items: [{ termType: "UNLIMITED", endsAt: distant.toISOString() }] });
  const next = (await api.get(path + "&cursor=" + first.json().nextCursor)).json();
  expect(next).toMatchObject({ unlimitedCount: 2, nextCursor: null });
  expect([first.json().items[0].userId, next.items[0].userId].sort()).toEqual(ids.slice(0, 2).sort());
  expect((await api.get("/api/subscriptions?term=FINITE&cursor=" + first.json().nextCursor)).statusCode).toBe(400);
  expect((await api.get("/api/subscriptions?term=FINITE")).json().items).toHaveLength(2);
  expect((await api.get("/api/users/" + ids[2])).json().coverage).toMatchObject({ termType: "FINITE", endsAt: soon.toISOString() });
  expect((await api.get("/api/users/" + ids[2] + "/periods")).json().items).toContainEqual(
    expect.objectContaining({ serial: 2, termType: "UNLIMITED", endAt: distant.toISOString() }));
  const expiring = await prisma.user.findMany({ where: await members(prisma, "EXPIRING", now, { limit: 10 }) });
  expect(expiring.map(row => row.id).sort()).toEqual(ids.slice(2).sort());
  expect(await prisma.user.count({ where: await members(prisma, "EXPIRING", new Date("2100-05-31Z"), { limit: 10 }) })).toBe(0);
});

it("filters the subscription snapshot by overlapping dimensions and keeps current limits separate from history", async () => {
  const path = "/api/subscriptions";
  expect((await app.inject({ url: path })).statusCode).toBe(401);
  const now = new Date();
  const start = new Date(+now - 86400000), later = new Date(+now + 86400000);
  const far = new Date("2101-01-01T00:00:00Z");
  const owners = [];
  for (let i = 0; i < 7; i++) {
    const owner = await createUser();
    if (i === 2) await prisma.user.update({ where: { id: owner.id }, data: { status: "BLOCKED", email: null } });
    owners.push(owner);
    const sub = await prisma.subscription.create({ data: { userId: owner.id, legacyUnverified: i === 5,
      createdAt: now, adminDeviceLimit: 7 } });
    if (i >= 5) continue;
    const base = { subscriptionId: sub.id, createdAt: now, calendarVersion: 1, deviceLimit: 3 };
    await prisma.periodGrant.create({ data: { ...base, startAt: i === 3 ? later : start, endAt: i === 2 ? now : far,
      serial: 1, adminCommandId: randomUUID(), adminEndAt: i === 4 ? later : null } });
    if (i === 1) await prisma.serviceHold.create({ data: { subscriptionId: sub.id, source: "fixture",
      kind: "ADMIN", reason: "test", createdAt: now, createdBy: admin.userId } });
  }
  const page = (await supportApi.get(path + "?limit=1")).json();
  expect(page.counts).toEqual({ total: 7, ACTIVE: 2, EXPIRED: 1, SCHEDULED: 1, HELD: 1, REVIEW: 1, UNLIMITED: 2 });
  const ids = new Set<string>();
  let current = page;
  for (let i = 0; i < 7; i++) {
    expect(current.counts).toEqual(page.counts);
    ids.add(current.items[0].id);
    if (!current.nextCursor) break;
    current = (await supportApi.get(path + "?limit=1&cursor=" + current.nextCursor)).json();
  }
  expect(ids.size).toBe(7);
  expect(current.nextCursor).toBeNull();
  expect((await api.get(path + "?right=ACTIVE&cursor=" + page.nextCursor)).statusCode).toBe(400);
  for (const [filter, index, right] of [
    ["right=ACTIVE&term=UNLIMITED", 0, "ACTIVE"], ["right=HELD", 1, "HELD"],
    ["right=EXPIRED", 2, "EXPIRED"], ["right=SCHEDULED", 3, "SCHEDULED"],
    ["term=FINITE", 4, "ACTIVE"], ["delivery=REVIEW", 5, "LEGACY_REVIEW"], ["userId=" + owners[6]!.id, 6, "EMPTY"],
  ] as const) {
    const result = await supportApi.get(path + "?" + filter);
    expect(result.statusCode, result.body).toBe(200);
    expect(result.json().counts.total).toBe(1);
    const row = result.json().items[0];
    expect(row).toMatchObject({ userId: owners[index]!.id, right, deviceLimit: [0,1,4].includes(index) ? 7 : null });
    expect(row.delivery).not.toBe("READY");
    if (index === 2) expect(row.customer).toBeNull();
    if (index === 3) expect(row).toMatchObject({ termType: null, currentPeriod: null, nextPeriod: { startAt: later.toISOString() } });
    if (index === 4) expect(row.endsAt).toBe(later.toISOString());
    if (owners[index]!.email) expect(result.body).not.toContain(owners[index]!.email);
  }
  expect((await api.get(path + "?right=EXPIRED&term=UNLIMITED")).json()).toMatchObject({ items: [], counts: { total: 0 } });
  expect(await prisma.periodGrant.count({ where: { deviceLimit: 3 } })).toBe(5);
});

it("includes a late authoritative timestamp once without mutating the dashboard's source fact", async () => {
  const {capture}=await paidOrder((await createUser()).id);
  const fact=await prisma.paymentTransaction.create({data:{
    accountId:capture.accountId,kind:"CAPTURE",amountMinor:777n,currency:"USD",
    movementKey:"untimed",externalPaymentId:"invoice",evidence:"LOOKUP",
  }});
  const data=async()=> (await api.get("/api/dashboard")).json().finance.data;
  expect(await data()).not.toContainEqual(expect.objectContaining({currency:"USD"}));
  for(const version of [1,2]) await prisma.movementProof.create({data:{
    movementId:fact.id,version,source:"LOOKUP",sourceKey:"source-"+version,
    assertion:{},digest:"fixture",conflict:false,providerTime:capture.providerTime,
  }});
  expect(await data()).toContainEqual(expect.objectContaining({currency:"USD",captured:"777"}));
  expect(await prisma.paymentTransaction.findUnique({where:{id:fact.id}})).toEqual(fact);
});

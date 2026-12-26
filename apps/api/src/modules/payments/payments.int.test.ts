import { Billing } from "../billing/runtime";
import { as, buildTestAdminApp, createEnrolledAdmin } from "../admin/admin.test-helpers";
import { dispatchRefund, recoverRefund } from "./refunds";
import { processReversalWork } from "../subscriptions/reversals";
import { ProviderRegistry, type MerchantProfile } from "./registry";
import { type Provider, ProviderError } from "./contract";
import { AppError } from "../../lib/errors";
import { allocateCapture } from "../subscriptions/allocation";
import { lockTerm } from "../subscriptions/term";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { paymentResponseSchema } from "@vpn/shared";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildApp } from "../../app";
import { env } from "../../config/env";
import { prisma } from "../../lib/prisma";
import { resetDatabase } from "../../test/db";
import { createUser } from "../../test/factories";
import { ACCESS_COOKIE } from "../auth/auth.constants";
import { createSession } from "../auth/session.service";
import { checkout } from "../commerce/orders";
import { acceptWebhook, processInbox } from "./inbox";
import { recordLookup } from "./ledger";
import type { Observation, PaymentMovement } from "./provider";
import { mockProvider } from "./provider.mock";
import { reconcileAllocations, reconcileAttempts, runPaymentMaintenance } from "./reconciliation";
import { merchantAccount, noteCase } from "./store";

const SECRET = "only-in-test";
let app: FastifyInstance;
let fixture: ReturnType<typeof mockProvider>;
let buyer: Awaited<ReturnType<typeof customer>>;
let account: Awaited<ReturnType<typeof merchantAccount>>;

async function customer(named = true) {
  const user = await createUser();
  const name = "Fixture_" + user.id.slice(0, 12).replace(/-/g, "");
  if (named) await prisma.mztName.create({ data: { userId: user.id, name, key: name.toLowerCase() } });
  const { accessToken } = await createSession(user, {});
  return { userId: user.id, cookies: { [ACCESS_COOKIE]: accessToken } };
}

beforeEach(async () => {
  await resetDatabase();
  fixture = mockProvider(SECRET);
  buyer = await customer();
  account = await merchantAccount(fixture.adapter);
  app = await buildApp({ payments: fixture.adapter });
});
afterEach(async () => { vi.unstubAllEnvs(); await app?.close(); });

async function order(currency: "RUB" | "USD" = "RUB") {
  const plan = await prisma.plan.create({ data: { code: randomUUID(), name: "Test", deviceLimit: 5 } });
  const price = await prisma.planPrice.create({
    data: { planId: plan.id, durationMonths: 1, currency, amount: 15000 },
  });
  const version = await prisma.offerVersion.create({ data: {
    planPriceId: price.id, version: 1, deviceLimit: 5, name: "Test", durationMonths: 1, currency,
    amount: price.amount, publishedAt: new Date(),
  } });
  return checkout(buyer.userId, randomUUID(), version.id);
}

function create(orderId: string, key: string = randomUUID(), channel = "SBP", user = buyer) {
  return app.inject({
    method: "POST", url: `/api/orders/${orderId}/payments`, cookies: user.cookies,
    payload: { channel }, headers: { origin: env.WEB_ORIGIN, "idempotency-key": key },
  });
}
async function newAttempt(orderId: string) {
  const response = await create(orderId);
  expect(response.statusCode, response.body).toBe(201);
  const result = paymentResponseSchema.parse(response.json());
  return prisma.payment.findUniqueOrThrow({ where: { id: result.attempt.id } });
}
function post(eventId: string, observation: Observation, secret = SECRET, merchant = account.merchant, environment = "MOCK") {
  return app.inject({
    method: "POST", url: `/webhooks/platega/${account.merchant}`, headers: { "x-fixture-secret": secret },
    payload: { eventId, observation, merchant, environment, privateProviderField: "not retained" },
  });
}
function capture(payment: Awaited<ReturnType<typeof newAttempt>>, movement: Partial<PaymentMovement> = {}): Observation {
  return {
    externalPaymentId: payment.externalId!, merchantReference: payment.merchantReference,
    status: "CONFIRMED", movement: {
      key: randomUUID(), kind: "CAPTURE", amountMinor: String(payment.amount), currency: payment.currency,
      providerTime: new Date().toISOString(), originalMovementKey: null, ...movement,
    },
  };
}
const caseExists = async (kind: string) => expect(await prisma.paymentCase.count({ where: { kind } })).toBeGreaterThan(0);
const fetchPayment = (id: string) => prisma.payment.findUniqueOrThrow({ where: { id } });
const due = (id: string) => prisma.payment.update({ where: { id }, data: { nextCheckAt: new Date(0) } });

it("rejects a new payment for a pre-existing unpaid order until an unbound customer chooses a name", async () => {
  const unnamed = await customer(false);
  const existing = await order();
  const unpaid = await checkout(unnamed.userId, randomUUID(), existing.offerVersionId!);
  expect((await create(unpaid.id, randomUUID(), "SBP", unnamed)).json()).toMatchObject({ error: { code: "MZT_PURCHASE_NAME_REQUIRED" } });
  expect(await prisma.payment.count({ where: { orderId: unpaid.id } })).toBe(0);
});

it("blocks new issuance before order and payment when default groups are ambiguous, preserves replay and verified renewal", async () => {
  const first = await order();
  const second = await order();
  const key = randomUUID();
  const started = await create(first.id, key);
  expect(started.statusCode).toBe(201);
  const instance = "staging-test";
  const origin = "https://panel.example.invalid";
  for (const [name, value] of Object.entries({
    REMNAWAVE_ENABLED: "true", REMNAWAVE_REVISION_MODE: "staging", REMNAWAVE_STAGING_ORIGIN: origin,
    REMNAWAVE_STAGING_LINK_ORIGIN: "https://links.example.invalid", REMNAWAVE_STAGING_TOKEN: "synthetic-only",
    REMNAWAVE_STAGING_INSTANCE: instance,
    REMNAWAVE_STAGING_SQUADS: "11111111-1111-4111-8111-111111111111,22222222-2222-4222-8222-222222222222",
  })) vi.stubEnv(name, value);
  await expect(checkout(buyer.userId, randomUUID(), second.offerVersionId!)).rejects.toMatchObject({ code: "PANEL_UNAVAILABLE", statusCode: 503 });
  expect((await create(second.id)).json().error.code).toBe("PANEL_UNAVAILABLE");
  expect((await create(first.id, key)).json().nextAction).toEqual({ type: "WAIT" });
  expect(fixture.sent).toHaveLength(1);
  expect(await prisma.order.count()).toBe(2);
  const sub = await prisma.subscription.create({ data: { userId: buyer.userId } });
  await prisma.panelBinding.create({ data: { subscriptionId: sub.id, panelInstance: instance, origin,
    remoteUserId: 713n, username: "verified", marker: "verified", confirmedRevision: 1, confirmedAt: new Date() } });
  await expect(checkout(buyer.userId, randomUUID(), second.offerVersionId!)).resolves.toMatchObject({ deviceLimit: 5 });
  expect((await create(second.id)).statusCode).toBe(201);
});

it("creates one invoice despite parallel identical requests and protects both owner endpoints", async () => {
  const local = await order();
  const key = randomUUID();
  const replies = await Promise.all([create(local.id, key), create(local.id, key)]);
  const results = replies.map(response => paymentResponseSchema.parse(response.json()));
  expect(new Set(results.map(result => result.attempt.id)).size).toBe(1);
  expect(fixture.sent).toEqual([expect.objectContaining({ amountMinor: 15000, currency: "RUB", channel: "SBP" })]);
  expect(results.some(result => result.nextAction.type === "REDIRECT")).toBe(true);
  expect(await prisma.payment.count()).toBe(1);
  expect((await create(local.id, key, "CARD")).json().error.code).toBe("IDEMPOTENCY_CONFLICT");
  const other = await customer();
  expect((await create(local.id, randomUUID(), "SBP", other)).statusCode).toBe(404);
  const link = `/api/orders/${local.id}/payments/${results[0]!.attempt.id}`;
  expect((await app.inject({ url: link, cookies: other.cookies })).statusCode).toBe(404);
  const status = await app.inject({ url: link, cookies: buyer.cookies });
  expect(status.headers["cache-control"]).toBe("private, no-store");
  expect(paymentResponseSchema.parse(status.json()).attempt.status).toBe("AWAITING_CUSTOMER");
});

it("fails closed for default runtime, expired orders, wrong currency and an unsafe redirect", async () => {
  const local = await order();
  const disabled = await buildApp();
  try {
    const response = await disabled.inject({ method: "POST", url: `/api/orders/${local.id}/payments`, cookies: buyer.cookies,
      headers: { origin: env.WEB_ORIGIN, "idempotency-key": randomUUID() }, payload: { channel: "SBP" } });
    expect(response.json().error.code).toBe("PAYMENTS_DISABLED");
    expect((await disabled.inject({ method: "POST", url: "/webhooks/platega/mock-shop", payload: {} })).statusCode).toBe(404);
  } finally { await disabled.close(); }
  const usd = await order("USD");
  expect((await create(usd.id)).json().error.code).toBe("CHANNEL_UNAVAILABLE");
  const expired = await prisma.order.create({ data: {
    userId: local.userId, planId: local.planId, currency: local.currency, durationMonths: local.durationMonths,
    deviceLimit: local.deviceLimit, amount: local.amount, expiresAt: new Date(0),
    offerVersionId: local.offerVersionId, checkoutPolicyVersion: 1, checkoutKeyHash: randomUUID(),
  } });
  expect((await create(expired.id)).json().error.code).toBe("ORDER_CLOSED");
  expect(fixture.sent).toHaveLength(0);
  fixture.useCreateBehavior("bad-redirect");
  const result = paymentResponseSchema.parse((await create(local.id)).json());
  expect(result.attempt.status).toBe("UNKNOWN");
  expect(result.nextAction).toEqual({ type: "WAIT" });
});

it("keeps timeouts UNKNOWN, recovers the original invoice by lookup and never posts again", async () => {
  const local = await order();
  fixture.useCreateBehavior("timeout");
  const key = randomUUID();
  const response = await create(local.id, key);
  expect(response.statusCode).toBe(202);
  const unknown = paymentResponseSchema.parse(response.json());
  expect(unknown.attempt.status).toBe("UNKNOWN");
  expect((await create(local.id, key)).json().attempt.id).toBe(unknown.attempt.id);
  expect((await create(local.id)).json().error.code).toBe("ATTEMPT_IN_PROGRESS");
  const saved = await due(unknown.attempt.id);
  await reconcileAttempts(account, fixture.adapter);
  const recovered = await fetchPayment(saved.id);
  expect(recovered.status).toBe("AWAITING_CUSTOMER");
  expect(recovered.externalId).toBe(`invoice-${saved.merchantReference}`);
  expect(fixture.sent).toHaveLength(1);
  await caseExists("CREATE_OUTCOME_UNKNOWN");
});

it("recovers a stalled SUBMITTING intent without a provider search, and caches definitive rejection", async () => {
  const local = await order();
  fixture.useCreateBehavior("reject");
  const key = randomUUID();
  const rejected = paymentResponseSchema.parse((await create(local.id, key)).json());
  expect(rejected.attempt).toMatchObject({ status: "FAILED", reasonCode: "PROVIDER_REJECTED" });
  expect((await create(local.id, key)).json().attempt.id).toBe(rejected.attempt.id);
  expect(fixture.sent).toHaveLength(1);
  const stalled = await prisma.payment.update({ where: { id: rejected.attempt.id }, data: {
    status: "SUBMITTING", nextCheckAt: new Date(0),
  } });
  await reconcileAttempts(account, { ...fixture.adapter, findByMerchantReference: undefined });
  expect((await fetchPayment(stalled.id)).status).toBe("UNKNOWN");
  expect((await create(local.id)).json().error.code).toBe("ATTEMPT_IN_PROGRESS");
  expect(fixture.sent).toHaveLength(1);
});

it("commits authenticated replayable inbox data before ACK and tolerates lost ACK and restart", async () => {
  const local = await order();
  const payment = await newAttempt(local.id);
  const observation = capture(payment);
  expect((await post("event-1", observation, "invalid")).statusCode).toBe(401);
  expect((await post("event-1", observation, SECRET, account.merchant, "PRODUCTION")).statusCode).toBe(400);
  expect(await prisma.webhookEvent.count()).toBe(0);
  // Simulate process loss at the boundary after commit and before sending the HTTP response.
  await acceptWebhook(account, "event-1", observation);
  const replies = await Promise.all([post("event-1", observation), post("event-1", observation)]);
  expect(replies.map(reply => reply.statusCode)).toEqual([200, 200]);
  const persisted = await prisma.webhookEvent.findFirstOrThrow();
  expect(persisted).toMatchObject({ signatureValid: true, processedAt: null, payload: observation });
  expect(await prisma.webhookEvent.count()).toBe(1);
  expect(await prisma.paymentTransaction.count()).toBe(0);
  await app.close();
  app = await buildApp({ payments: fixture.adapter });
  await runPaymentMaintenance(account, fixture.adapter);
  expect(await prisma.paymentTransaction.count()).toBe(1);
  expect((await fetchPayment(payment.id)).status).toBe("SUCCEEDED");
  expect((await prisma.webhookEvent.findFirstOrThrow()).processedAt).not.toBeNull();
  expect((await prisma.order.findUniqueOrThrow({ where: { id: local.id } })).status).toBe("PENDING");
  expect(await prisma.fulfillmentJob.count()).toBe(0);
});

it("isolates event conflicts, bounds webhook size and reschedules unprocessed data", async () => {
  const payment = await newAttempt((await order()).id);
  const observation = capture(payment);
  const bad = await app.inject({ method: "POST", url: `/webhooks/platega/${account.merchant}`,
    headers: { "x-fixture-secret": SECRET }, payload: { data: "x".repeat(18000) } });
  expect(bad.statusCode).toBe(413);
  expect((await post("conflict", observation)).statusCode).toBe(200);
  expect((await post("conflict", { ...observation, movement: { ...observation.movement!, amountMinor: "1" } })).statusCode).toBe(200);
  await caseExists("EVENT_CONFLICT");
  expect(await prisma.webhookEvent.count()).toBe(1);
  expect((await prisma.webhookEvent.findFirstOrThrow()).payload).toEqual(observation);

  const persisted = await prisma.webhookEvent.findFirstOrThrow();
  await prisma.webhookEvent.update({ where: { id: persisted.id }, data: { payload: {} } });
  await processInbox(account);
  expect(await prisma.webhookEvent.findUnique({ where: { id: persisted.id } })).toMatchObject({ attempts: 1, processedAt: null });
  await caseExists("INBOX_PROCESSING_FAILED");
  expect(await prisma.paymentTransaction.count()).toBe(0);
});

it("deduplicates webhook and lookup across concurrent database transactions and rejects mutation", async () => {
  const sessions = await Promise.all([1, 2].map(() => prisma.$transaction(async db => {
    const [backend] = await db.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid FROM pg_sleep(0.1)`;
    return backend!.pid;
  })));
  expect(new Set(sessions).size).toBe(2);
  const payment = await newAttempt((await order()).id);
  const observation = capture(payment);
  await post("separate-1", observation);
  await post("separate-2", observation);
  await Promise.all([processInbox(account), processInbox(account), recordLookup(account, observation)]);
  expect(await prisma.paymentTransaction.count()).toBe(1);
  const transaction = await prisma.paymentTransaction.findFirstOrThrow();
  await expect(prisma.paymentTransaction.update({ where: { id: transaction.id }, data: { amountMinor: 1n } }))
    .rejects.toThrow();
  await expect(prisma.paymentTransaction.delete({ where: { id: transaction.id } })).rejects.toThrow();
  await recordLookup(account, { ...observation, status: "FAILED", movement: null });
  await caseExists("LOOKUP_CONTRADICTION");
  expect((await fetchPayment(payment.id)).status).toBe("SUCCEEDED");
});

it("records mismatches and unmatched movements while leaving the order and access untouched", async () => {
  const local = await order();
  const payment = await newAttempt(local.id);
  const wrongAmount = capture(payment, { amountMinor: "1" });
  const wrongCurrency = capture(payment, { currency: "EUR" });
  const unknown = { ...capture(payment), externalPaymentId: "elsewhere" };
  await Promise.all([post("amount", wrongAmount), post("currency", wrongCurrency), post("unknown", unknown)]);
  await processInbox(account);
  await caseExists("AMOUNT_MISMATCH");
  await caseExists("CURRENCY_MISMATCH");
  await caseExists("PAYMENT_IDENTITY_MISMATCH");
  expect(await prisma.paymentTransaction.count()).toBe(3);
  expect(await prisma.paymentTransaction.findFirst({ where: { externalPaymentId: "elsewhere" } })).toMatchObject({ paymentId: null });
  expect((await fetchPayment(payment.id)).status).toBe("AWAITING_CUSTOMER");
  expect((await prisma.order.findUniqueOrThrow({ where: { id: local.id } })).status).toBe("PENDING");
  expect(await prisma.fulfillmentJob.count()).toBe(0);
});

it("records two real captures, including one after the payment window", async () => {
  const local = await order();
  const payment = await newAttempt(local.id);
  // An independently verified extra capture can use the same invoice ID and a distinct movement ID.
  const late = capture(payment, { providerTime: local.expiresAt.toISOString() });
  await Promise.all([post("capture-1", capture(payment)), post("capture-2", late)]);
  await Promise.all([processInbox(account), processInbox(account)]);
  expect(await prisma.paymentTransaction.count({ where: { kind: "CAPTURE" } })).toBe(2);
  await caseExists("MULTIPLE_CAPTURES");
  await caseExists("LATE_OR_UNTIMED_CAPTURE");
  expect((await prisma.order.findUniqueOrThrow({ where: { id: local.id } })).status).toBe("PENDING");
  expect(await prisma.fulfillmentJob.count()).toBe(0);
});

it.each(["REFUND", "CHARGEBACK_DEBIT"] as const)("preserves %s received before capture and holds funds for review", async kind => {
  const payment = await newAttempt((await order()).id);
  const original = capture(payment);
  const reversal = capture(payment, { kind, originalMovementKey: original.movement!.key, amountMinor: "25" });
  await post("reversal", reversal);
  await processInbox(account);
  expect(await prisma.paymentTransaction.findFirst()).toMatchObject({
    kind, amountMinor: 25n, originalMovementKey: original.movement!.key,
  });
  expect(await prisma.paymentTransaction.count()).toBe(1);
  await caseExists("UNRESOLVED_REVERSAL");
  await Promise.all([recordLookup(account, original), post("original", original)]);
  await processInbox(account);
  await caseExists("REVERSAL_PRESENT");
  const transactions = await prisma.paymentTransaction.findMany();
  expect(transactions.map(row => row.kind).sort()).toEqual(["CAPTURE", kind].sort());
  expect(await prisma.fulfillmentJob.count()).toBe(0);
});

it("finds a missing webhook through due lookup, detects unknown status and stops without duplicate facts", async () => {
  const payment = await newAttempt((await order()).id);
  const confirmed = capture(payment);
  fixture.statuses.set(payment.externalId!, { ...confirmed, status: "UNKNOWN", movement: null });
  await due(payment.id);
  await reconcileAttempts(account, fixture.adapter);
  await caseExists("UNKNOWN_PROVIDER_STATUS");
  fixture.statuses.set(payment.externalId!, confirmed);
  await due(payment.id);
  await Promise.all([reconcileAttempts(account, fixture.adapter), reconcileAttempts(account, fixture.adapter)]);
  await caseExists("CAPTURE_DISCOVERED_BY_LOOKUP");
  await due(payment.id);
  await reconcileAttempts(account, fixture.adapter);
  expect(await prisma.paymentTransaction.count()).toBe(1);
  expect(await prisma.paymentCase.count({ where: { kind: "CAPTURE_DISCOVERED_BY_LOOKUP" } })).toBe(1);
});

it("closes only new payment admissions and still settles a prior attempt during maintenance", async () => {
  const acceptedOrder = await order();
  const blockedOrder = await order();
  const previousPayments = env.PAYMENTS_ENABLED;
  const previousMaintenance = env.MAINTENANCE_MODE;
  const key = randomUUID();
  try {
    const first = await create(acceptedOrder.id, key);
    expect(first.statusCode).toBe(201);
    const payment = await fetchPayment(first.json().attempt.id);
    env.PAYMENTS_ENABLED = false;
    expect((await create(blockedOrder.id)).json().error.code).toBe("PAYMENTS_DISABLED");
    env.MAINTENANCE_MODE = true;
    expect((await create(blockedOrder.id)).json().error.code).toBe("MAINTENANCE_MODE");
    expect((await create(acceptedOrder.id, key)).json().attempt.id).toBe(payment.id);
    const event = capture(payment);
    expect((await post("already-accepted", event)).statusCode).toBe(200);
    await runPaymentMaintenance(account, fixture.adapter);
    expect((await fetchPayment(payment.id)).status).toBe("SUCCEEDED");
    expect(await prisma.paymentTransaction.count()).toBe(1);
    const original = event.movement!.key;
    const lateRefund = capture(payment, { kind: "REFUND", amountMinor: "100", originalMovementKey: original });
    expect((await post("late-refund", lateRefund)).statusCode).toBe(200);
    await runPaymentMaintenance(account, fixture.adapter);
    await runPaymentMaintenance(account, fixture.adapter);
    const facts = await prisma.paymentTransaction.findMany({ select: { kind: true }, orderBy: { kind: "asc" } });
    expect(facts.map(fact => fact.kind)).toEqual(["CAPTURE", "REFUND"]);
    expect(fixture.sent).toHaveLength(1);
  } finally {
    env.PAYMENTS_ENABLED = previousPayments;
    env.MAINTENANCE_MODE = previousMaintenance;
  }
});

it("rejects checkout and payment admission when the configured product cannot be provisioned", async () => {
  const local = await order();
  const previous = env.PAYMENTS_ENABLED;
  try {
    env.PAYMENTS_ENABLED = true;
    expect((await create(local.id)).json().error.code).toBe("PROVISIONING_UNAVAILABLE");
    const checkoutRequest = (key: string) => app.inject({
      method: "POST", url: "/api/orders", cookies: buyer.cookies,
      payload: { offerVersionId: local.offerVersionId }, headers: { origin: env.WEB_ORIGIN, "idempotency-key": key },
    });
    expect((await checkoutRequest(randomUUID())).json().error.code).toBe("PROVISIONING_UNAVAILABLE");
    expect(fixture.sent).toHaveLength(0);
    expect(await prisma.order.count()).toBe(1);
  } finally {
    env.PAYMENTS_ENABLED = previous;
  }
});

it("pauses new admission during an explicit panel scan while replay and settlement continue", async () => {
  const first = await order();
  const second = await order();
  const key = randomUUID();
  const created = await create(first.id, key);
  const attemptId = paymentResponseSchema.parse(created.json()).attempt.id;
  const scan = await prisma.panelInventory.create({ data: {
    panelInstance: "staging-fixture", panelOrigin: "https://panel.example.invalid", status: "RUNNING",
    purchasePauseUntil: new Date(Date.now() + 60_000),
  } });
  await expect(checkout(buyer.userId, randomUUID(), first.offerVersionId!))
    .rejects.toMatchObject({ statusCode: 503, code: "PANEL_RECONCILIATION_ACTIVE" });
  expect((await create(second.id)).json().error.code).toBe("PANEL_RECONCILIATION_ACTIVE");
  expect(paymentResponseSchema.parse((await create(first.id, key)).json()).attempt.id).toBe(attemptId);
  const attempt = await fetchPayment(attemptId);
  expect((await post(randomUUID(), capture(attempt))).statusCode).toBe(200);
  await processInbox(account);
  expect(await prisma.paymentTransaction.count()).toBe(1);
  expect(fixture.sent).toHaveLength(1);
  await prisma.panelInventory.update({ where: { id: scan.id }, data: { purchasePauseUntil: new Date(0) } });
  expect((await create(second.id)).statusCode).toBe(201);
});

it("serializes unlimited admission against checkout and attempt, preserves replay and late capture", async () => {
  const offer = (await order()).offerVersionId!;
  const key = randomUUID();
  const initial = await checkout(buyer.userId, key, offer);
  const other = await order();
  const attemptKey = randomUUID();
  const started = await create(initial.id, attemptKey);
  const payment = await prisma.payment.findUniqueOrThrow({ where: { id: started.json().attempt.id } });
  const url = "/api/orders";
  const buy = () => app.inject({ method: "POST", url, cookies: buyer.cookies, payload: { offerVersionId: offer },
    headers: { origin: env.WEB_ORIGIN, "idempotency-key": randomUUID() } });
  let pending!: Promise<unknown[]>;
  await prisma.$transaction(async db => {
    await lockTerm(db, buyer.userId);
    pending = Promise.all([buy(), create(other.id)].map(async req => (await req).json().error?.code));
    const sub = await db.subscription.create({ data: { userId: buyer.userId } });
    await db.periodGrant.create({ data: { subscriptionId: sub.id, startAt: new Date(), endAt: new Date("2099-02-01Z"),
      serial: 1, calendarVersion: 1, deviceLimit: 3, adminCommandId: randomUUID(), createdAt: new Date() } });
  });
  expect(await pending).toEqual(["SUBSCRIPTION_UNLIMITED", "SUBSCRIPTION_UNLIMITED"]);
  expect((await checkout(buyer.userId, key, offer)).id).toBe(initial.id);
  const replay = (await create(initial.id, attemptKey)).json();
  expect(replay.attempt.id).toBe(payment.id);
  expect(replay.nextAction).toEqual({ type: "WAIT" });
  expect((await app.inject({ url: url + "/" + initial.id + "/payments/" + payment.id, cookies: buyer.cookies }))
    .json().nextAction).toEqual({ type: "WAIT" });
  expect(fixture.sent).toHaveLength(1);
  expect((await app.inject({ url: "/api/me/subscription/renewal?offerVersionId=" + offer, cookies: buyer.cookies }))
    .json().error.code).toBe("SUBSCRIPTION_UNLIMITED");
  expect((await app.inject({ url: url + "/" + other.id, cookies: buyer.cookies })).json().canStartPayment).toBe(false);
  await recordLookup(account, capture(payment));
  const fact = await prisma.paymentTransaction.findFirstOrThrow();
  expect(await allocateCapture(fact.id)).toEqual({ status: "REVIEW", reason: "CAPTURE_NOT_ALLOCATED" });
  await caseExists("CAPTURE_NOT_ALLOCATED");
  expect(await prisma.paymentTransaction.findMany()).toEqual([fact]);
  expect(await prisma.orderAllocation.count()).toBe(0);
  expect(await prisma.periodGrant.count()).toBe(1);
  expect(await prisma.refundIntent.count()).toBe(0);
});

it.each([null, 0, 3])("blocks new incompatible payment and redirect for adopted policy %s without changing capture", async adoptedDeviceLimit => {
  const first = await order();
  const other = await order();
  const key = randomUUID();
  const started = await create(first.id, key);
  const payment = await fetchPayment(started.json().attempt.id);
  const sub = await prisma.subscription.create({ data: { userId: buyer.userId, adoptedProfile: true, adoptedDeviceLimit } });
  await expect(checkout(buyer.userId, randomUUID(), other.offerVersionId!)).rejects.toMatchObject({ code: "RENEWAL_DEVICE_CONFLICT" });
  expect((await create(other.id)).json().error.code).toBe("RENEWAL_DEVICE_CONFLICT");
  expect((await create(first.id, key)).json().nextAction).toEqual({ type: "WAIT" });
  expect(fixture.sent).toHaveLength(1);
  await recordLookup(account, capture(payment));
  const fact = await prisma.paymentTransaction.findFirstOrThrow();
  expect(await allocateCapture(fact.id)).toMatchObject({ status: "ALLOCATED", grant: { deviceLimit: 5 } });
  expect(await prisma.desiredAssignment.findFirst()).toMatchObject({ deviceLimit: adoptedDeviceLimit, internalSquads: [] });
  await prisma.subscription.update({ where: { id: sub.id }, data: { adminDeviceLimit: 5 } });
  expect((await create(other.id)).statusCode).toBe(201);
});

it("commercial checkout defers to current discovery, ignores superseded findings and honors revocation before redirect", async () => {
  const local = await order();
  const { paidScope } = await import("../../test/revision-panel");
  const policy = paidScope();
  const discovery = { ...policy, mode: "AUTO", commandId: randomUUID() };
  await prisma.user.update({ where: { id: buyer.userId }, data: { emailVerifiedAt: new Date() } });
  await prisma.adminOperationalSettings.create({ data: { id: "default", commercialCreation: policy, legacyAdoption: discovery } });
  for (const [key, value] of Object.entries({
    REMNAWAVE_ENABLED: "true", REMNAWAVE_REVISION_MODE: "production", REMNAWAVE_STAGING_ORIGIN: policy.origin,
    REMNAWAVE_STAGING_LINK_ORIGIN: "https://links.example.invalid", REMNAWAVE_STAGING_TOKEN: "synthetic-only",
    REMNAWAVE_STAGING_INSTANCE: policy.instance, REMNAWAVE_STAGING_SQUADS: policy.squad,
    REMNAWAVE_ACCESS_WRITES_ENABLED: "true", REMNAWAVE_CONTACT_WRITES_ENABLED: "true",
  })) vi.stubEnv(key,value);
  await expect(checkout(buyer.userId,randomUUID(),local.offerVersionId!)).rejects.toMatchObject({ code: "PANEL_RECONCILIATION_ACTIVE" });
  expect((await create(local.id)).json().error.code).toBe("PANEL_RECONCILIATION_ACTIVE");
  expect(fixture.sent).toHaveLength(0);
  const run = await prisma.panelInventory.create({ data: { panelInstance: policy.instance, panelOrigin: policy.origin,
    discoveryUserId: buyer.userId, discoveryPolicyId: discovery.commandId } });
  await expect(checkout(buyer.userId,randomUUID(),local.offerVersionId!)).rejects.toMatchObject({ code: "PANEL_RECONCILIATION_ACTIVE" });
  await prisma.panelInventory.update({ where: { id: run.id }, data: { status: "COMPLETED", finishedAt: new Date() } });
  const finding = await prisma.panelInventoryFinding.create({ data: { inventoryId: run.id, userId: buyer.userId,
    remoteUserId: 703n, code: "PANEL_VISIBLE_CANDIDATE", adoptionState: "QUEUED" } });
  expect((await create(local.id)).json().error.code).toBe("PANEL_RECONCILIATION_ACTIVE");
  expect(fixture.sent).toHaveLength(0);
  await prisma.panelInventoryFinding.update({ where: { id: finding.id }, data: { adoptionState: "REVIEW", adoptionCode: "PANEL_CONTACT_SUPERSEDED" } });
  const key = randomUUID();
  expect((await create(local.id,key)).statusCode).toBe(201);
  await prisma.adminOperationalSettings.update({ where: { id: "default" }, data: { commercialCreation: { enabled: false } } });
  expect((await create(local.id,key)).json().nextAction).toEqual({ type: "WAIT" });
  expect(fixture.sent).toHaveLength(1);
});

it("retries a locally deferred capture after financial review without another provider event", async () => {
  const local = await order();
  const payment = await newAttempt(local.id);
  const { paidScope } = await import("../../test/revision-panel");
  await prisma.adminOperationalSettings.create({ data: { id: "default", commercialCreation: paidScope() } });
  await prisma.$transaction(db => noteCase(db, account, "LOOKUP_CONTRADICTION", "order:" + local.id,
    "Fixture review", {}, new Date()));
  await recordLookup(account, capture(payment));
  expect(await prisma.periodGrant.count()).toBe(0);
  expect((await fetchPayment(payment.id)).allocationCheckAt).toBeInstanceOf(Date);
  await prisma.paymentCase.updateMany({ where: { accountId: account.id }, data: { status: "RESOLVED" } });
  await prisma.payment.update({ where: { id: payment.id }, data: { allocationCheckAt: new Date(0) } });
  await Promise.all([reconcileAllocations(account), reconcileAllocations(account)]);
  expect(await prisma.periodGrant.count()).toBe(1);
  expect(await prisma.orderAllocation.count()).toBe(1);
  expect(await prisma.paymentTransaction.count()).toBe(1);
  expect((await fetchPayment(payment.id)).allocationCheckAt).toBeNull();
  expect(await reconcileAllocations(account)).toBe(0);
});

it("separates status, batches, duplicate sources and immutable late proof", async () => {
  const payment = await newAttempt((await order()).id);
  const full = capture(payment);
  const empty = { ...full, movement: null };
  await recordLookup(account, empty);
  expect(await prisma.paymentTransaction.count()).toBe(0);
  const partial = { ...full, merchantReference:null, movement:{...full.movement!,providerTime:null} };
  await acceptWebhook(account,"first",partial);
  await processInbox(account);
  const original = await prisma.paymentTransaction.findFirstOrThrow();
  expect(original).toMatchObject({paymentId:null,providerTime:null});
  await recordLookup(account,full);
  await recordLookup(account,full);
  await acceptWebhook(account,"independent",full);
  await processInbox(account);
  expect(await prisma.movementProof.count()).toBe(3);
  const { orderProjection, listPayments } = await import("../account/projections");
  const summary = () => orderProjection(buyer.userId,payment.orderId,new Date());
  expect((await summary()).moneyStatus).toBe("CAPTURE_RECORDED");
  const list = await listPayments(buyer.userId,payment.orderId,10);
  expect(list.items[0]!.confirmedCaptures).toEqual([expect.objectContaining({
    id:original.id,confirmedAt:full.movement!.providerTime,
  })]);
  expect(await prisma.paymentTransaction.findFirst()).toEqual(original);
  expect(await prisma.periodGrant.count()).toBe(1);
  const fee = {...full.movement!, kind:"FEE" as const,key:"fee",amountMinor:"1"};
  await recordLookup(account,{...empty,movements:[full.movement!,fee]});
  expect(await prisma.paymentTransaction.count()).toBe(2);
  await recordLookup(account,{...full,movement:{...full.movement!,providerTime:new Date(0).toISOString()}});
  await caseExists("MOVEMENT_CONFLICT");
  expect(await prisma.periodGrant.count()).toBe(1);
  expect((await summary()).moneyStatus).toBe("REVIEW");
  await expect(prisma.$executeRaw`UPDATE "MovementProof" SET conflict=false`).rejects.toThrow();
});

it("rejects SQL allocation without time and retries on a qualified supplement",async()=>{
  const p=await newAttempt((await order()).id);
  const a=capture(p);
  await recordLookup(account,{...a,movement:{...a.movement!,providerTime:null}});
  const fact=await prisma.paymentTransaction.findFirstOrThrow();
  await expect(prisma.orderAllocation.create({data:{orderId:p.orderId,captureId:fact.id,createdAt:new Date()}})).rejects.toThrow();
  expect((await allocateCapture(fact.id)).status).toBe("REVIEW");
  await recordLookup(account,a);
  expect(await prisma.orderAllocation.count()).toBe(1);
  expect(await prisma.periodGrant.count()).toBe(1);
});

async function catalog(sameProvider = false) {
  const posts: string[] = [];
  const first: Provider = {
    descriptor: { providerId:"TEST_BANK", adapterVersion:"1", schemaVersion:1, methods:["SBP","CARD"],
      contracts:{createPayment:["1","2"],verifyIncoming:["1"]}, assets:["RUB"],actions:["REDIRECT"],origins:["https://bank.invalid"] },
    ports: {
      async createPayment(ctx,input) {
        posts.push(ctx.accountId);
        expect(input.amount).toEqual({asset:"RUB",scale:2,minor:"15000"});
        return {externalPaymentId:"invoice",action:{type:"REDIRECT",url:"https://bank.invalid/pay"}};
      },
      async verifyIncoming(ctx,{bytes,headers}) {
        if (headers["x-test-account"]!==ctx.merchant || bytes[0]!==32) throw new AppError(401,"UNVERIFIED_EVENT");
        const {paid,...data}=JSON.parse(bytes.toString());
        return {eventKey:"event",observation:{...data,status:paid?"CONFIRMED":"PROCESSING"}};
      },
    },
  };
  const second: Provider = {
    descriptor:{providerId:"TEST_TOKEN",adapterVersion:"1",schemaVersion:1,methods:["CARD"],
      contracts:{createPayment:["1"],verifyIncoming:["1"],retrievePayment:["1"]},
      assets:["RUB","XTR"],actions:["NATIVE_INVOICE"],origins:[]},
    ports:{
      async createPayment(ctx) {
        posts.push(ctx.accountId);
        return {externalPaymentId:"invoice",action:{type:"NATIVE_INVOICE",handle:"token"}};
      },
      async retrievePayment() { return null; },
      async verifyIncoming(ctx,{bytes,headers}) {
        if(headers["x-test-account"]!==ctx.merchant) throw new AppError(401,"UNVERIFIED_EVENT");
        const {state,...data}=JSON.parse(bytes.toString());
        return {eventKey:"event",observation:{...data,status:state==="DONE"?"CONFIRMED":"UNKNOWN"}};
      },
    },
  };
  const reg=new ProviderRegistry([first,second]);
  const config: MerchantProfile={adapterVersion:"1",schemaVersion:1,keyVersion:1,secretRef:"fixture:/bank",
    declared:["createPayment","verifyIncoming"],verified:["createPayment","verifyIncoming"],
    api:{createPayment:"1",verifyIncoming:"1"},methods:["SBP","CARD"],assets:["RUB"],sales:["WEB"],
    origins:["https://bank.invalid"],minMinor:1,maxMinor:20000,priority:1,continueExisting:true};
  async function active(provider:Provider,merchant:string,profile:MerchantProfile) {
    const {id}=await reg.provision(provider.descriptor.providerId,merchant);
    await reg.configure(id,0,profile);
    await reg.transition(id,"UNCONFIGURED","READY",1);
    return reg.transition(id,"READY","ACTIVE",1);
  }
  const a=await active(first,"alpha",config);
  const b=await active(sameProvider?first:second,"beta",{...config,priority:2,methods:["CARD"],origins:[],secretRef:"fixture:/beta"});
  await reg.policy(0,true);
  await app.close();
  app=await buildApp({payments:reg});
  return {a,b,reg,config,posts,first,second};
}

it("pins replay across routing, revision, drain, disabled admission and missing adapter",async()=>{
  const {a,b,reg,config,posts}=await catalog();
  const o=await order(), key=randomUUID();
  const response=await create(o.id,key,"CARD");
  expect(response.statusCode,response.body).toBe(201);
  const result=paymentResponseSchema.parse(response.json());
  expect(result.nextAction.type).toBe("REDIRECT");
  const replay=async(type:string)=>{
    const r=await create(o.id,key,"CARD");
    expect(r.json()).toMatchObject({attempt:{id:result.attempt.id},nextAction:{type}});
    if(type==="WAIT") expect(r.body).not.toContain("bank.invalid");
  };
  await reg.policy(1,true,b.id);
  await replay("REDIRECT");
  const other=await create((await order()).id,randomUUID(),"CARD");
  expect(paymentResponseSchema.parse(other.json()).nextAction.type).toBe("NATIVE_INVOICE");
  await reg.configure(a.id,1,{...config,api:{...config.api,createPayment:"2"},priority:9});
  await reg.policy(2,true);
  await replay("REDIRECT");
  await reg.transition(a.id,"ACTIVE","DRAINING",2);
  await replay("REDIRECT");
  await reg.policy(3,false);
  await replay("REDIRECT");
  expect((await create(o.id,key)).statusCode).toBe(409);
  expect((await create(o.id,key,"CARD",await customer())).statusCode).toBe(404);
  await reg.configure(a.id,2,{...config,origins:[],keyVersion:2});
  await replay("WAIT");
  await reg.transition(a.id,"DRAINING","SUSPENDED",3);
  await replay("WAIT");
  await app.close();
  app=await buildApp();
  await replay("WAIT");
  expect(await fetchPayment(result.attempt.id)).toMatchObject({accountId:a.id,configVersion:1,policyVersion:1});
  expect(posts).toEqual([a.id,b.id]);
});

it("rejects unknown identity, capabilities, stale writers and unsafe retries",async()=>{
  const {a,b,reg,first,config}=await catalog();
  await expect(reg.provision("UNKNOWN","merchant")).rejects.toThrow();
  await expect(reg.configure(a.id,1,{...config,verified:["refundFull"]})).rejects.toThrow();
  await expect(reg.configure(a.id,1,{...config,secretRef:"literal"})).rejects.toThrow();
  await expect(reg.select(prisma,"RUB",20001,"CARD","WEB")).rejects.toThrow();
  await expect(reg.select(prisma,"RUB",100,"CARD","BOT")).rejects.toThrow();
  await expect(prisma.merchantAccount.update({where:{id:a.id},data:{environment:"PRODUCTION"}})).rejects.toThrow();
  const writers=await Promise.allSettled([reg.configure(a.id,1,config),reg.configure(a.id,1,config)]);
  expect(writers.filter(w=>w.status==="fulfilled")).toHaveLength(1);
  const send=vi.spyOn(first.ports,"createPayment").mockRejectedValue(new ProviderError("TRANSIENT","POSSIBLE"));
  const o=await order(),key=randomUUID();
  expect((await create(o.id,key,"CARD")).statusCode).toBe(202);
  await reg.policy(1,true,b.id);
  expect((await create(o.id,key,"CARD")).statusCode).toBe(202);
  expect((await create(o.id,randomUUID(),"CARD")).statusCode).toBe(409);
  expect(send).toHaveBeenCalledTimes(1);
});

it.each([true,false])("serializes two accounts with colliding external keys, same provider %s",async same=>{
  const {a,b}=await catalog(same);
  const o=await order();
  const p=await newAttempt(o.id);
  await prisma.payment.update({where:{id:p.id},data:{allocationCheckAt:new Date()}});
  // Model an independently discovered second invoice without bypassing checkout in the application.
  const q=await prisma.payment.create({data:{orderId:o.id,accountId:b.id,provider:b.provider,configVersion:1,
    policyVersion:1,salesChannel:"WEB",externalId:p.externalId,status:"AWAITING_CUSTOMER",merchantReference:randomUUID(),
    amount:p.amount,currency:p.currency,channel:"CARD",expiresAt:p.expiresAt,requestKeyHash:randomUUID(),allocationCheckAt:new Date()}});
  const deliver=(id:string,merchant:string,payload:string)=>app.inject({method:"POST",url:"/webhooks/financial/"+id+"/1",
    headers:{"content-type":"application/json","x-test-account":merchant},payload});
  const bytes=(payment:typeof p)=>" "+JSON.stringify({...capture(payment,{key:"shared"}),paid:true,state:"DONE"});
  const body=bytes(p);
  expect((await deliver(a.id,b.merchant,body)).statusCode).toBe(401);
  expect((await deliver(a.id,a.merchant," ".repeat(16385))).statusCode).toBe(413);
  expect(await prisma.webhookEvent.count()).toBe(0);
  for(const r of await Promise.all([deliver(a.id,a.merchant,body),deliver(b.id,b.merchant,bytes(q)),deliver(a.id,a.merchant,body)]))
    expect(r.statusCode,r.body).toBe(200);
  expect(await prisma.webhookEvent.count({where:{configVersion:1}})).toBe(2);
  let work:Promise<number[]>|undefined;
  await prisma.$transaction(async tx=>{
    await tx.$queryRaw`SELECT id FROM mzt_lock_order(${o.id})`;
    work=Promise.all([processInbox(a),processInbox(b)]);
    for(let i=0;i<100;i++){
      const [r]=await tx.$queryRaw<{n:number}[]>`SELECT count(*)::int n FROM pg_stat_activity WHERE datname=current_database()
        AND usename=current_user AND wait_event_type='Lock' AND query LIKE '%mzt_lock_order%' AND pid<>pg_backend_pid()`;
      if(r!.n>=2) return;
      await tx.$executeRaw`SELECT pg_stat_clear_snapshot()`;
      await new Promise(resolve=>setTimeout(resolve,10));
    }
    throw Error("Order lock overlap not observed");
  });
  expect(await work).toEqual([1,1]);
  expect(await prisma.webhookEvent.count({where:{processedAt:{not:null},attempts:1}})).toBe(2);
  expect(await prisma.paymentTransaction.count({where:{kind:"CAPTURE"}})).toBe(2);
  expect(await prisma.orderAllocation.count()).toBe(1);
  expect(await prisma.periodGrant.count()).toBe(1);
  await caseExists("CAPTURE_NOT_ALLOCATED");
  expect(await Promise.all([processInbox(b),processInbox(a)])).toEqual([0,0]);
});

it("recovers an untimed capture when the later proof only repeats its external identity",async()=>{
  const p=await newAttempt((await order()).id);
  const full=capture(p);
  await recordLookup(account,{...full,movement:{...full.movement!,providerTime:null}});
  await acceptWebhook(account,"time",{...full,merchantReference:null});
  expect(await processInbox(account)).toBe(1);
  const original=await prisma.paymentTransaction.findFirstOrThrow();
  expect(original.providerTime).toBeNull();
  expect(await reconcileAllocations(account)).toBe(1);
  await recordLookup(account,full);
  expect(await prisma.paymentCase.count({where:{kind:"ORDER_STATE_REVIEW"}})).toBe(0);
  expect(await prisma.periodGrant.count()).toBe(1);
});

it("keeps historical lookup in drain, fences revoked credentials and suppresses disputed actions",async()=>{
  const {a,b,reg,config,second}=await catalog();
  const next:MerchantProfile={...config,methods:["CARD"],origins:[],secretRef:"fixture:/beta",
    declared:[...config.declared,"retrievePayment"],verified:[...config.verified,"retrievePayment"],
    api:{...config.api,retrievePayment:"1"}};
  await reg.configure(b.id,1,next);
  await reg.policy(1,true,b.id);
  const o=await order(), key=randomUUID();
  const r=await create(o.id,key,"CARD");
  const p=await fetchPayment(r.json().attempt.id);
  const retrieve=vi.spyOn(second.ports,"retrievePayment").mockResolvedValue({
    status:"AWAITING_CUSTOMER",movement:null,externalPaymentId:p.externalId!,merchantReference:p.merchantReference,dispute:"OPEN",
  });
  await reg.configure(b.id,2,{...next,keyVersion:2});
  await reg.transition(b.id,"ACTIVE","DRAINING",3);
  await reg.policy(2,true,a.id);
  await due(p.id);
  expect(await reconcileAttempts(b,reg)).toBe(1);
  expect(retrieve).toHaveBeenCalledWith(expect.objectContaining({accountId:b.id,revision:2,keyVersion:2}),p.externalId);
  await caseExists("DISPUTED_INVOICE");
  expect((await create(o.id,key,"CARD")).json().nextAction).toEqual({type:"WAIT"});
  expect(await prisma.paymentTransaction.count()).toBe(0);
  expect((await app.inject({method:"POST",url:"/webhooks/financial/"+b.id+"/2",
    headers:{"x-test-account":b.merchant},payload:{}})).statusCode).toBe(401);
  await reg.transition(b.id,"DRAINING","SUSPENDED",3);
  await due(p.id);
  await reconcileAttempts(b,reg);
  expect(retrieve).toHaveBeenCalledTimes(1);
  expect(await prisma.webhookEvent.count()).toBe(0);
});

it("keeps the resolved legacy cause closed on replay and opens one episode for new evidence", async()=>{
  const root=await prisma.paymentCase.create({data:{accountId:account.id,kind:"MOVEMENT_CONFLICT",
    objectKey:"movement:legacy",reason:"CONFLICT",status:"RESOLVED",details:{a:1,b:2}}});
  const report=(a:number)=>prisma.$transaction(db=>noteCase(db,account,root.kind,root.objectKey,root.reason,{b:2,a},new Date()));
  const current=()=>prisma.paymentCase.findUniqueOrThrow({where:{id:root.id}});
  await report(1);
  expect(await current()).toEqual(root);
  await Promise.all([report(2),report(2)]);
  const fresh=await current();
  expect(fresh).toMatchObject({status:"OPEN",episode:2});
  expect(await prisma.caseCause.count()).toBe(2);
  await report(1);
  expect(await current()).toEqual(fresh);
});

it("retires only an empty draining account and processes late verified evidence once",async()=>{
  const {a,b,reg}=await catalog();
  await newAttempt((await order()).id); // Other merchants do not prevent retirement.
  await expect(reg.transition(b.id,"ACTIVE","RETIRED",1)).rejects.toThrow("CHANNEL_UNAVAILABLE");
  await reg.transition(b.id,"ACTIVE","DRAINING",1);
  await expect(reg.transition(b.id,"DRAINING","RETIRED",2)).rejects.toThrow("CHANNEL_UNAVAILABLE");
  const retired=await reg.transition(b.id,"DRAINING","RETIRED",1);
  expect(retired.lifecycle).toBe("RETIRED");
  await expect(reg.transition(b.id,"RETIRED","READY",1)).rejects.toThrow("CHANNEL_UNAVAILABLE");
  await reg.policy(1,true,b.id);
  await expect(reg.select(prisma,"RUB",15000,"CARD","WEB")).rejects.toThrow("CHANNEL_UNAVAILABLE");
  const payload={state:"DONE",externalPaymentId:"late",merchantReference:null,movement:{
    key:"late-capture",kind:"CAPTURE",amountMinor:"15000",currency:"RUB",
    providerTime:new Date().toISOString(),originalMovementKey:null,
  }};
  const postLate=(merchant:string)=>app.inject({method:"POST",url:"/webhooks/financial/"+b.id+"/1",
    headers:{"x-test-account":merchant},payload});
  expect((await postLate(a.merchant)).statusCode).toBe(401);
  expect((await postLate(b.merchant)).statusCode).toBe(200);
  expect(await processInbox(retired)).toBe(1);
  expect((await postLate(b.merchant)).statusCode).toBe(200);
  expect(await processInbox(retired)).toBe(0);
  expect(await prisma.paymentTransaction.count({where:{accountId:b.id,kind:"CAPTURE"}})).toBe(1);
  expect(await prisma.paymentCase.count({where:{accountId:b.id,kind:"PAYMENT_IDENTITY_MISMATCH"}})).toBe(1);
  expect(await prisma.periodGrant.count()).toBe(0);
  expect(await prisma.merchantAccount.findUnique({where:{id:b.id}})).toEqual(retired);
});

it.each(["AWAITING_CUSTOMER","UNKNOWN","SUCCEEDED","EXPIRED"] as const)(
  "blocks retirement without proof of final reconciliation for %s",async status=>{
    const {a,reg}=await catalog();
    const p=await newAttempt((await order()).id);
    await prisma.payment.update({where:{id:p.id},data:{status,nextCheckAt:null,allocationCheckAt:null}});
    await reg.transition(a.id,"ACTIVE","DRAINING",1);
    await expect(reg.transition(a.id,"DRAINING","RETIRED",1)).rejects.toThrow("CHANNEL_UNAVAILABLE");
    expect((await fetchPayment(p.id)).status).toBe(status);
    expect((await prisma.merchantAccount.findUniqueOrThrow({where:{id:a.id}})).lifecycle).toBe("DRAINING");
  });

it.each(["inbox","processed","ledger","case"])("blocks retirement on isolated %s evidence",async source=>{
  const {a,reg}=await catalog();
  await reg.transition(a.id,"ACTIVE","DRAINING",1);
  if (source==="ledger") {
    await prisma.paymentTransaction.create({data:{accountId:a.id,movementKey:"unmatched",externalPaymentId:"unknown",
      kind:"CAPTURE",amountMinor:100n,currency:"RUB",evidence:"LOOKUP"}});
  } else if (source==="case") {
    await prisma.paymentCase.create({data:{accountId:a.id,objectKey:"invoice:unknown",kind:"EVENT_CONFLICT",
      reason:"EVENT_CONFLICT",details:{}}});
  } else {
    const received=await app.inject({method:"POST",url:"/webhooks/financial/"+a.id+"/1",
      headers:{"content-type":"application/json","x-test-account":a.merchant},
      payload:" "+JSON.stringify({paid:false,externalPaymentId:"unknown",merchantReference:null,movement:null})});
    expect(received.statusCode,received.body).toBe(200);
    if (source==="processed") await prisma.webhookEvent.updateMany({where:{accountId:a.id},data:{processedAt:new Date()}});
  }
  await expect(reg.transition(a.id,"DRAINING","RETIRED",1)).rejects.toThrow("CHANNEL_UNAVAILABLE");
});

it("cannot bypass drain or retire with no trusted ingress",async()=>{
  const {a,reg,config}=await catalog();
  await reg.transition(a.id,"ACTIVE","SUSPENDED",1);
  await expect(reg.transition(a.id,"SUSPENDED","RETIRED",1)).rejects.toThrow("CHANNEL_UNAVAILABLE");
  await reg.transition(a.id,"SUSPENDED","READY",1);
  await expect(reg.transition(a.id,"READY","RETIRED",1)).rejects.toThrow("CHANNEL_UNAVAILABLE");
  await reg.transition(a.id,"READY","ACTIVE",1);
  await reg.transition(a.id,"ACTIVE","DRAINING",1);
  await reg.configure(a.id,1,{...config,verified:["createPayment"]});
  await expect(reg.transition(a.id,"DRAINING","RETIRED",2)).rejects.toThrow("CHANNEL_UNAVAILABLE");
});

async function refundFixture(supported=true) {
  const {reg,a,first,config}=await catalog();
  const send=vi.fn<NonNullable<Provider["ports"]["refundPartial"]>>(async()=>null);
  const lookup=vi.fn<NonNullable<Provider["ports"]["retrieveRefund"]>>(async()=>null);
  if (supported) {
    Object.assign(first.descriptor.contracts,{refundPartial:["1"],refundFull:["1"],retrieveRefund:["1"]});
    Object.assign(first.ports,{refundPartial:send,refundFull:send,retrieveRefund:lookup});
    const ops:MerchantProfile["verified"]=[...config.verified,"refundFull","refundPartial","retrieveRefund"];
    await reg.configure(a.id,1,{...config,declared:ops,verified:ops,api:{...config.api,refundFull:"1",refundPartial:"1",retrieveRefund:"1"}});
  }
  const payment=await newAttempt((await order()).id);
  const observed=capture(payment);
  await recordLookup(a,observed);
  const fact=await prisma.paymentTransaction.findFirstOrThrow();
  expect(await allocateCapture(fact.id)).toMatchObject({status:"ALLOCATED"});
  const current=await prisma.order.findUniqueOrThrow({where:{id:payment.orderId}});
  const version=current.updatedAt.toISOString();
  await app.close();
  app=await buildTestAdminApp();
  const owner=as(app,(await createEnrolledAdmin("pay-owner@example.invalid","OWNER")).sessionToken);
  const staff=as(app,(await createEnrolledAdmin("pay-staff@example.invalid","ADMIN")).sessionToken);
  const policy=(epoch:number,enabled:boolean,who=owner)=>who.command("refund.policy","global",epoch,
    {enabled,full:true,partial:true,requests:true});
  const request=(amountMinor:string)=>owner.command("refund.request",current.id,version,{captureId:fact.id,amountMinor,currency:"RUB"});
  async function approve(amount:string) {
    const r=await request(amount);
    expect(r.statusCode,r.body).toBe(200);
    const {refundId}=r.json().result;
    const approval=await staff.command("refund.approve",current.id,version,{refundId});
    expect(approval.statusCode,approval.body).toBe(200);
    return refundId as string;
  }
  const refund=(amountMinor:string,refundReference?:string)=>capture(payment,{key:randomUUID(),kind:"REFUND",
    originalMovementKey:fact.movementKey,amountMinor,refundReference});
  return {reg,a,payment,observed,fact,owner,staff,policy,request,approve,refund,send,lookup,current,version};
}

it("PAY03 retains UNKNOWN across OFF, absorbs only the correlated reserve and adjusts only on full settlement",async()=>{
  const {reg,a,staff,policy,request,approve,refund,send,lookup}=await refundFixture();
  expect((await policy(0,true,staff)).statusCode).toBe(403);
  expect((await policy(0,true)).statusCode).toBe(200);
  expect((await policy(0,false)).statusCode).toBe(409);
  const id=await approve("6000");
  send.mockRejectedValueOnce(new Error("timeout"));
  expect((await dispatchRefund(reg,id))?.state).toBe("UNKNOWN");
  expect((await policy(1,false)).statusCode).toBe(200);
  expect(await dispatchRefund(reg,id)).toBeNull();
  expect(send).toHaveBeenCalledTimes(1);
  expect((await request("9001")).statusCode).toBe(409);
  const result=refund("6000",id);
  lookup.mockResolvedValue({status:"OBSERVED",observation:result});
  expect((await recoverRefund(reg,id))?.state).toBe("SUCCEEDED");
  await recordLookup(a,result);
  const partial=await prisma.paymentTransaction.findFirstOrThrow({where:{kind:"REFUND"}});
  expect(await processReversalWork(partial.id)).toBe("REVIEW");
  expect(await prisma.adjustment.count()).toBe(0);
  expect(await prisma.refundDecision.count({where:{state:"SUCCEEDED"}})).toBe(1);
  expect((await policy(2,true)).statusCode).toBe(200);
  const last=await approve("9000");
  send.mockResolvedValue({status:"OBSERVED",observation:refund("9000",last)});
  expect((await dispatchRefund(reg,last))?.state).toBe("SUCCEEDED");
  const final=await prisma.paymentTransaction.findFirstOrThrow({where:{kind:"REFUND",amountMinor:9000n}});
  expect(await processReversalWork(final.id)).toBe("ADJUSTED");
  expect(await processReversalWork(final.id)).toBe("ADJUSTED");
  expect(await prisma.adjustment.count()).toBe(1);
  expect((await request("1")).statusCode).toBe(409);
  await expect(prisma.$executeRaw`DELETE FROM "RefundDecision"`).rejects.toThrow();
});

it("PAY03 serializes OFF before and after admission, never posts twice and accepts late verified callbacks",async()=>{
  const {policy,approve,reg,a,send,refund,owner,staff,current,version}=await refundFixture();
  const id=await approve("15000");
  expect(await dispatchRefund(reg,id)).toBeNull();
  expect(send).not.toHaveBeenCalled();
  expect((await policy(0,true)).statusCode).toBe(200);
  const resume={refundId:id,version:3,action:"RESUME"};
  expect((await owner.command("refund.control",current.id,version,resume)).statusCode).toBe(409);
  expect((await staff.command("refund.control",current.id,version,resume)).statusCode).toBe(200);
  let entered!:()=>void;
  const started=new Promise<void>(resolve=>{entered=resolve;});
  let release!:()=>void;
  const wait=new Promise<void>(resolve=>{release=resolve;});
  send.mockImplementation(async()=>{entered();await wait;return {status:"PROCESSING",providerRefundId:"rf-1"};});
  const sending=dispatchRefund(reg,id);
  await started;
  try {
    expect((await policy(1,false)).statusCode).toBe(200);
    expect(await dispatchRefund(reg,id)).toBeNull();
  } finally { release(); }
  expect((await sending)?.state).toBe("PROCESSING");
  const event=refund("15000");
  event.movement!.providerRefundId="rf-1";
  const {saveWebhook}=await import("./inbox");
  for (let i=0;i<2;i++) await prisma.$transaction(db=>saveWebhook(db,a,"refund-paid",event,2));
  expect(await processInbox(a)).toBe(1);
  expect(await prisma.refundDecision.count({where:{intentId:id,state:"SUCCEEDED"}})).toBe(1);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0]![1]).toMatchObject({operationKey:"refund:"+id,refundReference:id});
});

it("PAY03 blocks a missing port and never infers correlation from an equal external amount",async()=>{
  const {policy,approve,reg,a,refund,send,request}=await refundFixture(false);
  await policy(0,true);
  const id=await approve("7000");
  await expect(dispatchRefund(reg,id)).rejects.toThrow("CHANNEL_UNAVAILABLE");
  expect(send).not.toHaveBeenCalled();
  await recordLookup(a,refund("7000"));
  expect((await request("1001")).statusCode).toBe(409);
  expect(await prisma.refundDecision.count({where:{state:"SUCCEEDED"}})).toBe(0);
  await recordLookup(a,refund("9000"));
  await caseExists("REFUND_CONFLICT");
  expect(await prisma.paymentTransaction.count({where:{kind:"REFUND"}})).toBe(2);
});

it("PAY03 dispute episodes, distinct debit and release never hold an entire subscription",async()=>{
  const {observed,a,request,payment,fact}=await refundFixture();
  const open:Observation={...observed,movement:null,disputeId:"d",disputeEpisode:"one",disputeRevision:1,dispute:"OPEN"};
  await recordLookup(a,open);
  expect((await request("1")).statusCode).toBe(409);
  expect(await prisma.paymentTransaction.count()).toBe(1);
  const debit=capture(payment,{kind:"CHARGEBACK_DEBIT",originalMovementKey:fact.movementKey,amountMinor:"5000"});
  await recordLookup(a,debit);
  const d=await prisma.paymentTransaction.findFirstOrThrow({where:{kind:"CHARGEBACK_DEBIT"}});
  expect(await processReversalWork(d.id)).toBe("REVIEW");
  expect(await prisma.serviceHold.count()).toBe(0);
  await recordLookup(a,{...open,disputeRevision:2,dispute:"WON"});
  await recordLookup(a,open);
  expect((await request("10001")).statusCode).toBe(409);
  const release=capture(payment,{kind:"CHARGEBACK_REVERSAL",originalMovementKey:d.movementKey,amountMinor:"5000"});
  await recordLookup(a,release);
  await recordLookup(a,release);
  expect((await request("15000")).statusCode).toBe(200);
  await recordLookup(a,{...open,disputeEpisode:"two"});
  expect((await request("1")).json().error.code).toBe("NOT_REFUNDABLE");
  expect(await prisma.disputeEvidence.count()).toBe(3);
  expect(await prisma.paymentTransaction.count()).toBe(3);
  expect(await prisma.periodGrant.count()).toBe(1);
  expect(await prisma.adjustment.count()).toBe(0);
});

it("PAY03 enriches an untimed refund once and freezes the source on conflicting correlation",async()=>{
  const {reg,policy,approve,a,refund,request,send}=await refundFixture();
  await policy(0,true);
  const id=await approve("4000");
  send.mockResolvedValueOnce(null);
  expect((await dispatchRefund(reg,id))?.state).toBe("UNKNOWN");
  const timed=refund("4000");
  const partial={...timed,movement:{...timed.movement!,providerTime:null,refundReference:id}};
  await recordLookup(a,partial);
  expect(await prisma.refundDecision.count({where:{state:"SUCCEEDED"}})).toBe(0);
  expect((await request("1")).statusCode).toBe(409);
  await recordLookup(a,timed);
  const saved=await prisma.paymentTransaction.findFirstOrThrow({where:{kind:"REFUND"}});
  expect(saved.providerTime).toBeNull();
  expect(await prisma.refundDecision.count({where:{movementId:saved.id,intentId:id,state:"SUCCEEDED"}})).toBe(1);
  await recordLookup(a,{...timed,movement:{...timed.movement!,refundReference:randomUUID()}});
  await caseExists("REFUND_CONFLICT");
  expect((await request("1")).statusCode).toBe(409);
  expect(await prisma.paymentTransaction.count({where:{kind:"REFUND"}})).toBe(1);
});

it("PAY03 distinguishes definite refusal, cancellation and stale decisions, and rejects non-test dispatch",async()=>{
  const {reg,policy,approve,request,owner,current,version,send}=await refundFixture();
  expect((await owner.get("/api/settings/refunds")).json()).toMatchObject({enabled:false,version:0});
  await policy(0,true);
  const id=await approve("15000");
  vi.stubEnv("NODE_ENV","production");
  try {
    await expect(dispatchRefund(reg,id)).rejects.toThrow("PAYMENTS_DISABLED");
    expect(send).not.toHaveBeenCalled();
  } finally {vi.unstubAllEnvs();}
  send.mockResolvedValueOnce({status:"NO_EFFECT"});
  expect((await dispatchRefund(reg,id))?.state).toBe("DECLINED");
  const replacement=await approve("15000");
  const control=(v:number)=>owner.command("refund.control",current.id,version,{refundId:replacement,version:v,action:"CANCEL"});
  expect((await control(1)).statusCode).toBe(409);
  expect((await control(2)).statusCode).toBe(200);
  expect(await dispatchRefund(reg,replacement)).toBeNull();
  expect((await request("15000")).statusCode).toBe(200);
  expect(send).toHaveBeenCalledTimes(1);
});

it("PAY03 retains the reservation when negative recovery races the admitted POST",async()=>{
  const {reg,policy,approve,request,send,lookup,refund}=await refundFixture();
  expect((await policy(0,true)).statusCode).toBe(200);
  const id=await approve("15000");
  let entered!:()=>void, release!:()=>void;
  const started=new Promise<void>(resolve=>{entered=resolve;});
  const barrier=new Promise<void>(resolve=>{release=resolve;});
  send.mockImplementationOnce(async()=>{
    entered();
    await barrier; // No external effect yet. The admitted transport can still send.
    return {status:"OBSERVED",observation:refund("15000",id)};
  });
  lookup.mockResolvedValue({status:"NO_EFFECT"});
  const sending=dispatchRefund(reg,id);
  await started;
  try {
    expect((await recoverRefund(reg,id))?.state).toBe("UNKNOWN");
    expect((await recoverRefund(reg,id))?.state).toBe("UNKNOWN");
    expect((await request("1")).json().error.code).toBe("REFUND_LIMIT");
    expect(await dispatchRefund(reg,id)).toBeNull();
    expect(await prisma.refundIntent.count()).toBe(1);
  } finally { release(); }
  expect((await sending)?.state).toBe("SUCCEEDED");
  expect(send).toHaveBeenCalledTimes(1);
  expect(await prisma.refundDecision.count({where:{state:"DECLINED"}})).toBe(0);
  expect(await prisma.paymentTransaction.count({where:{kind:"REFUND"}})).toBe(1);
});

it("PAY03 fences both invoices on conflicting replay of a won dispute without duplicating history",async()=>{
  const {a,payment,observed,owner,fact}=await refundFixture();
  const other=await prisma.payment.create({data:{
    orderId:payment.orderId,accountId:a.id,provider:payment.provider,configVersion:payment.configVersion,
    policyVersion:payment.policyVersion,salesChannel:"WEB",channel:"SBP",amount:payment.amount,currency:payment.currency,
    status:"PROCESSING",expiresAt:payment.expiresAt,merchantReference:randomUUID(),externalId:"other-invoice",requestKeyHash:randomUUID(),
  }});
  const second=capture(other);
  await recordLookup(a,second);
  const extra=await prisma.paymentTransaction.findFirstOrThrow({where:{paymentId:other.id}});
  const won:Observation={...observed,movement:null,dispute:"WON",disputeId:"same",disputeEpisode:"one",disputeRevision:2};
  await recordLookup(a,won);
  const current=await prisma.order.findUniqueOrThrow({where:{id:payment.orderId}});
  const reserve=(captureId:string)=>owner.command("refund.request",current.id,current.updatedAt.toISOString(),
    {captureId,amountMinor:"1",currency:"RUB"});
  for (const row of [fact,extra]) expect((await reserve(row.id)).statusCode).toBe(200);
  const conflict={...won,externalPaymentId:second.externalPaymentId,merchantReference:second.merchantReference};
  await recordLookup(a,conflict);
  const cases=()=>prisma.paymentCase.findMany({where:{accountId:a.id,kind:"DISPUTE_CONFLICT"},orderBy:{objectKey:"asc"}});
  const before=await cases();
  expect(before.map(c=>c.objectKey)).toEqual(["invoice:invoice","invoice:other-invoice"]);
  await recordLookup(a,conflict);
  expect(await cases()).toEqual(before);
  expect(await prisma.disputeEvidence.count()).toBe(1);
  for (const row of [fact,extra]) expect((await reserve(row.id)).json().error.code).toBe("NOT_REFUNDABLE");
});

async function billingPair(reg:ProviderRegistry,ids:string[]) {
  const epoch=randomUUID();
  for(const id of ids) await prisma.$executeRaw`INSERT INTO mzt_finance.scope(account,epoch,revision,dispatch,horizon)
    VALUES (${id},${epoch}::uuid,1,true,interval '48 hours')`;
  const schedule=(id:string,kind:string,subject:string)=>prisma.$queryRaw`SELECT 1 FROM
    mzt_finance.schedule(${id},${kind},${subject},clock_timestamp())`;
  const flights=()=>prisma.$queryRaw<{account:string}[]>`SELECT account FROM mzt_finance.flight`;
  return {one:new Billing(reg,epoch),two:new Billing(reg,epoch),schedule,flights};
}
async function resetBilling() {
  await prisma.$executeRaw`TRUNCATE mzt_finance.flight,mzt_finance.task,mzt_finance.lane,mzt_finance.scope,
    mzt_finance.page,mzt_finance.progress,mzt_finance.manifest`;
}

it("PAY04C holds transport across SUBMITTING deletion, OFF, expiry and a concurrent writer",async()=>{
  const {reg,a,policy,approve,send,request}=await refundFixture();
  const {one,two,schedule,flights}=await billingPair(reg,[a.id,account.id]);
  let release!:()=>void;
  const barrier=new Promise<void>(resolve=>{release=resolve;});
  let sending:Promise<boolean>|undefined;
  try {
    await policy(0,true);
    const id=await approve("15000");
    send.mockImplementationOnce(async()=>{await barrier;return null;});
    await prisma.$executeRaw`UPDATE mzt_finance.task SET due=clock_timestamp()+interval '1 hour' WHERE kind='refund'`;
    await schedule(account.id,"refund",id);
    expect(await two.runOne()).toBe(true);
    expect(send).not.toHaveBeenCalled();
    await schedule(a.id,"refund",id);
    sending=one.runOne();
    await vi.waitFor(()=>expect(send).toHaveBeenCalledTimes(1),{timeout:3000});
    expect(await prisma.$queryRaw`SELECT subject FROM mzt_finance.task WHERE kind='refund'`).toEqual([]);
    expect(await flights()).toEqual([{account:a.id}]);
    await schedule(account.id,"refund","other-writer");
    expect(await two.runOne()).toBe(false);
    expect((await policy(1,false)).statusCode).toBe(200);
    await schedule(a.id,"expire",id);
    expect(await two.runOne()).toBe(true);
    expect(await two.runOne()).toBe(false);
    expect(await prisma.refundDecision.count({where:{intentId:id,state:"EXPIRED"}})).toBe(0);
    await sending; // Scheduler timed out. Transport is still live.
    expect(await flights()).toEqual([{account:a.id}]);
    expect(await two.runOne()).toBe(false);
    release();
    await vi.waitFor(async()=>expect(await flights()).toEqual([]),{timeout:3000});
    expect(await prisma.refundDecision.count({where:{intentId:id,state:"UNKNOWN"}})).toBe(1);
    expect((await request("1")).json().error.code).toBe("REFUND_LIMIT");
    expect(send).toHaveBeenCalledTimes(1);
  } finally { release();await sending;await resetBilling(); }
});

it("PAY04C expiry and OFF before admission never invoke the writer",async()=>{
  const {reg,a,approve,send,policy}=await refundFixture();
  const {one,two}=await billingPair(reg,[a.id]);
  try {
    await policy(0,true);
    const id=await approve("5000");
    await policy(1,false);
    await one.runOne();
    expect(await prisma.refundDecision.count({where:{intentId:id,state:"PAUSED"}})).toBe(1);
    const prior=await prisma.refundIntent.findUniqueOrThrow({where:{id}});
    const [clock]=await prisma.$queryRaw<{past:Date}[]>`SELECT clock_timestamp()-interval '1 minute' AS past`;
    const expired=await prisma.refundIntent.create({data:{...prior,id:randomUUID(),commandId:randomUUID(),
      createdAt:clock!.past,approvedAt:clock!.past,expiresAt:clock!.past}});
    await policy(2,true);
    for (const state of ["REQUESTED","APPROVED"] as const)
      await prisma.refundDecision.create({data:{intentId:expired.id,version:state==="REQUESTED"?1:2,state,
        accountId:a.id,configVersion:2,policyVersion:3,actor:"fixture"}});
    await Promise.all([one.runOne(),two.runOne()]);
    expect(await prisma.refundDecision.count({where:{intentId:expired.id,state:"EXPIRED"}})).toBe(1);
    expect(send).not.toHaveBeenCalled();
  } finally { await resetBilling(); }
});

it("PAY04C two readers survive reschedule, expired lease and real deadline without a third send",async()=>{
  const third=await newAttempt((await order()).id);
  const {a,b,reg}=await catalog();
  const first=await newAttempt((await order()).id);
  await reg.policy(1,true,b.id);
  const response=await create((await order()).id,randomUUID(),"CARD");
  expect(response.statusCode,response.body).toBe(201);
  const second=paymentResponseSchema.parse(response.json()).attempt;
  const {one,two,schedule,flights}=await billingPair(reg,[a.id,b.id,account.id]);
  let release!:()=>void;
  const barrier=new Promise<void>(resolve=>{release=resolve;});
  const lookup=vi.spyOn(reg,"lookup").mockImplementation(async()=>{await barrier;return null;});
  const pending:Promise<boolean>[]=[];
  try {
    await schedule(a.id,"lookup",first.id);
    pending.push(one.runOne());
    await vi.waitFor(()=>expect(lookup).toHaveBeenCalledTimes(1),{timeout:3000});
    await schedule(a.id,"lookup",first.id);
    expect(await two.runOne()).toBe(false);
    await schedule(b.id,"lookup",second.id);
    pending.push(two.runOne());
    await vi.waitFor(()=>expect(lookup).toHaveBeenCalledTimes(2),{timeout:3000});
    await prisma.$executeRaw`UPDATE mzt_finance.task SET leased=clock_timestamp()-interval '1 second' WHERE account=${a.id}`;
    await schedule(account.id,"lookup",third.id);
    expect(await one.runOne()).toBe(false);
    await Promise.all(pending);
    expect(await flights()).toHaveLength(2);
    expect(await prisma.$queryRaw`SELECT failures FROM mzt_finance.task WHERE account=${b.id} AND leased IS NULL`)
      .toEqual([{failures:1}]);
    expect(await two.runOne()).toBe(false);
    expect(lookup).toHaveBeenCalledTimes(2);
    release();
    await vi.waitFor(async()=>expect(await flights()).toHaveLength(0));
    expect(await two.runOne()).toBe(true);
    expect(lookup).toHaveBeenCalledTimes(3);
  } finally { release();await Promise.all(pending);await vi.waitFor(async()=>expect(await flights()).toHaveLength(0));await resetBilling(); }
},20000);

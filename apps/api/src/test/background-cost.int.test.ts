import { appendFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { afterAll, expect, it, vi } from "vitest";
import { prisma } from "../lib/prisma";
import { databaseReady } from "../modules/health/health.routes";
import { deliverCampaignBatch } from "../modules/admin/audience-campaigns";
import { publishDueOffers } from "../modules/commerce/offer-publications";
import { refreshDueAssignments } from "../modules/subscriptions/store";
import { advancePanelAdoption } from "../modules/fulfillment/panel-adoption";
import { scheduleIdentityDiscovery } from "../modules/fulfillment/panel-discovery";
import { advancePanelInventory } from "../modules/fulfillment/panel-inventory";
import { processJob } from "../modules/fulfillment/fulfillment.processor";
import { createFakePanel } from "../modules/remnawave/remnawave.testing";
import { claimNextJob, renewOwnedLease } from "../modules/fulfillment/fulfillment.queue";
import { claimRevision } from "../modules/fulfillment/revision.queue";
import { confirmedPanelContacts } from "../modules/fulfillment/panel-contacts";
import { processRevision } from "../modules/fulfillment/revision.processor";
import { writeWorkerHeartbeat } from "../modules/fulfillment/worker-heartbeat";
import { acceptWebhook, processInbox } from "../modules/payments/inbox";
import { reconcileAllocations, reconcileAttempts, runPaymentMaintenance } from "../modules/payments/reconciliation";
import { mockProvider } from "../modules/payments/provider.mock";
import { mockPanel } from "./revision-panel";
import { resetDatabase } from "./db";
import { createJob, createOrder, createUser } from "./factories";

const diagnostics = vi.hoisted(() => {
  vi.resetModules();
  return { sample: undefined as { sql: number; driverMs: number } | undefined };
});
vi.mock("../lib/prisma", async () => {
  const { PrismaClient } = await import("@prisma/client");
  const client = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
  client.$on("query", event => {
    if (diagnostics.sample) {
      diagnostics.sample.sql++;
      diagnostics.sample.driverMs += event.duration;
    }
  });
  return { prisma: client };
});

type Measurement = { service: string; operation: string; case: string; wallMs: number; cpuMs: number; sql: number; driverMs: number };
const rows: Measurement[] = [];
const past = new Date(0);
const owner = "rte04-worker";

async function measure<T>(service: string, operation: string, scenario: string, run: () => Promise<T>) {
  const start = performance.now();
  const cpu = process.cpuUsage();
  const sample = { sql: 0, driverMs: 0 };
  diagnostics.sample = sample;
  try {
    return await run();
  } finally {
    const delta = process.cpuUsage(cpu);
    rows.push({ service, operation, case: scenario, wallMs: performance.now() - start,
      cpuMs: (delta.user + delta.system) / 1000, ...sample });
    diagnostics.sample = undefined;
  }
}

afterAll(async () => {
  await prisma.$disconnect();
});

// This intentionally profiles isolated operations, never application requests or actual providers.
it("measures scoped background work against the disposable PostgreSQL database", async () => {
  await resetDatabase();
  expect(await databaseReady()).toBe(true);
  const actor = await prisma.user.create({ data: { role: "OWNER" } });
  await prisma.staffCredential.create({ data: { userId: actor.id, username: "research-owner", passwordHash: "unused-fixture" } });
  const plan = await prisma.plan.create({ data: { code: "rte04", name: "Research fixture", deviceLimit: 5 } });
  const payment = mockProvider();
  const account = await prisma.merchantAccount.create({ data: payment.adapter.account });
  const fixture = mockPanel();
  const panel = { ...fixture.panel, discoveryTag: "RESEARCH_ONLY",
    readUsersPage: vi.fn(async () => ({ total: 0, users: [] })),
    findUsersByContact: vi.fn(async () => ({ total: 0, users: [] })),
  };
  const worker = <T>(name: string, scenario: string, run: () => Promise<T>) => measure("worker", name, scenario, run);
  const billing = <T>(name: string, scenario: string, run: () => Promise<T>) => measure("billing", name, scenario, run);
  for (let cycle = 0; cycle < 12; cycle++) {
    expect(await worker("databaseReady", "idle", databaseReady)).toBe(true);
    expect(await billing("periodic.databaseReady", "idle", databaseReady)).toBe(true);
    expect(await billing("http-readiness.databaseReady", "idle", databaseReady)).toBe(true);
    expect(await worker("refreshDueAssignments", "idle", refreshDueAssignments)).toBe(0);
    expect(await worker("publishDueOffers", "idle", publishDueOffers)).toBe(0);
    expect(await worker("deliverCampaignBatch", "idle", deliverCampaignBatch)).toBe(0);
    expect(await worker("claimNextJob", "idle", () => claimNextJob(owner, 5000))).toBeNull();
    expect(await worker("claimRevision", "idle", () => claimRevision(owner, 5000))).toBeNull();
    await worker("heartbeat.write-and-prune", "idle", () => writeWorkerHeartbeat(owner, true));
    await worker("scheduleIdentityDiscovery", "idle", () => scheduleIdentityDiscovery(panel, new Date()));
    expect(await worker("advancePanelInventory", "idle", () => advancePanelInventory(panel))).toBe(0);
    expect(await worker("advancePanelAdoption", "idle", () => advancePanelAdoption(panel))).toBe(0);
    expect(await billing("processInbox", "idle", () => processInbox(account))).toBe(0);
    expect(await billing("reconcileAttempts", "idle", () => reconcileAttempts(account, payment.adapter))).toBe(0);
    expect(await billing("reconcileAllocations", "idle", () => reconcileAllocations(account))).toBe(0);
    expect(await billing("runPaymentMaintenance", "idle", () => runPaymentMaintenance(account, payment.adapter))).toEqual({ inbox: 0, lookups: 0, allocations: 0 });
  }
  const subscribers = await Promise.all(Array.from({ length: 8 }, () => createUser()));
  for (const user of subscribers) {
    await prisma.subscription.create({ data: { userId: user.id, nextBoundaryAt: past } });
  }
  expect(await worker("refreshDueAssignments", "eight-boundaries", refreshDueAssignments)).toBe(8);
  const publications = await Promise.all(Array.from({ length: 8 }, async (_, index) => {
    const draft = await prisma.plan.create({ data: { code: "rte04-plan-" + index, name: plan.name, deviceLimit: 5 } });
    return { planId: draft.id, planRevision: draft.revision, actorId: actor.id, name: draft.name, deviceLimit: 5,
      durationMonths: 1, currency: "RUB" as const, amountMinor: 15000, dueAt: past };
  }));
  await prisma.offerPublication.createMany({ data: publications });
  expect(await worker("publishDueOffers", "eight-publications", publishDueOffers)).toBe(8);
  const audience = await prisma.user.createManyAndReturn({
    data: Array.from({ length: 201 }, (_, index) => ({ email: `audience-${index}@example.invalid` })),
  });
  await prisma.audienceCampaign.create({ data: { id: "rte04-campaign", actorId: actor.id,
    segmentId: "all", segmentRevision: 0, total: audience.length, marketing: false, title: "Research", body: "Research",
    recipients: { create: audience.map(user => ({ userId: user.id, version: user.updatedAt })) } } });
  for (let batch = 0; batch < 4; batch++) {
    expect(await worker("deliverCampaignBatch", "25-of-201-recipients", deliverCampaignBatch)).toBe(25);
  }
  expect(await prisma.customerNotice.count()).toBe(100);
  await prisma.workerHeartbeat.createMany({
    data: subscribers.map(user => ({ id: user.id, observedAt: past, ready: false })),
  });
  await worker("heartbeat.write-and-prune", "eight-stale-rows", () => writeWorkerHeartbeat(owner, true));
  expect(await prisma.workerHeartbeat.count()).toBe(1);
  const where = { id: owner };
  const original = await prisma.workerHeartbeat.findUniqueOrThrow({ where });
  await writeWorkerHeartbeat(owner, true);
  expect((await prisma.workerHeartbeat.findUniqueOrThrow({ where })).readyChangedAt).toEqual(original.readyChangedAt);
  await writeWorkerHeartbeat(owner, false);
  const stopped = await prisma.workerHeartbeat.findUniqueOrThrow({ where });
  expect(stopped.ready).toBe(false);
  expect(stopped.readyChangedAt).toEqual(stopped.observedAt);
  const future = new Date(+stopped.observedAt + 172_800_000);
  await prisma.workerHeartbeat.update({ where, data: { observedAt: future } });
  await writeWorkerHeartbeat(owner, true);
  expect(await prisma.workerHeartbeat.findUniqueOrThrow({ where })).toMatchObject({ ready: false, observedAt: future });
  await prisma.workerHeartbeat.update({ where, data: original });

  const job = await worker("claimRevision", "due", () => claimRevision(owner, 5000));
  expect(job).not.toBeNull();
  if (job) {
    await worker("renewOwnedLease", "leased", () => renewOwnedLease(job, 5000));
    await worker("processRevision", "local-disabled-revision", () => processRevision(job, panel));
  }
  const order = await createOrder(subscribers[0]!.id);
  await createJob(order.id);
  const legacyJob = await worker("claimNextJob", "due", () => claimNextJob(owner, 5000));
  expect(legacyJob).not.toBeNull();
  if (legacyJob) {
    const legacyPanel = createFakePanel();
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    expect(await worker("processJob", "legacy-panel-mock", () => processJob(legacyJob, {
      api: legacyPanel.api, internalSquadUuids: ["11111111-1111-4111-8111-111111111111"], log,
    }))).toBe("done");
    expect(legacyPanel.calls.create).toBe(1);
  }

  await prisma.user.update({ where: { id: subscribers[0]!.id }, data: { emailVerifiedAt: new Date() } });
  const contacts = await worker("confirmedPanelContacts", "transition-before-dispatch",
    () => confirmedPanelContacts(prisma, subscribers[0]!.id, "first-create"));
  expect(contacts.email).toBe(subscribers[0]!.email);
  await worker("scheduleIdentityDiscovery", "verified-identity", () => scheduleIdentityDiscovery(panel, new Date()));
  const inventory = await prisma.panelInventory.findFirstOrThrow();
  expect(await worker("advancePanelInventory", "empty-page-mock", () => advancePanelInventory(panel))).toBe(1);
  await prisma.panelInventoryFinding.create({ data: { inventoryId: inventory.id, remoteUserId: 1, userId: subscribers[0]!.id,
    adoptionActorId: actor.id, adoptionState: "QUEUED", code: "PANEL_CONTACT_CANDIDATE" } });
  expect(await worker("advancePanelAdoption", "candidate-review-mock", () => advancePanelAdoption(panel))).toBe(1);
  for (let index = 0; index < 8; index++) {
    const reference = "rte04-" + index;
    const local = await createOrder(subscribers[index]!.id, { status: "PENDING" });
    await prisma.payment.create({ data: { orderId: local.id, provider: account.provider, accountId: account.id,
      merchantReference: reference, requestKeyHash: randomUUID(), channel: "SBP", amount: local.amount,
      currency: local.currency, expiresAt: local.expiresAt, status: "UNKNOWN", nextCheckAt: past, externalId: reference } });
    await acceptWebhook(account, reference, { externalPaymentId: reference, merchantReference: reference,
      status: "PROCESSING", movement: null });
  }
  expect(await billing("processInbox", "eight-durable-events", () => processInbox(account))).toBe(8);
  await prisma.payment.updateMany({ data: { nextCheckAt: past } });
  expect(await billing("reconcileAttempts", "eight-provider-errors", () => reconcileAttempts(account, {
    ...payment.adapter, getPaymentStatus: async () => { throw new Error("fixture unavailable"); },
  }))).toBe(8);
  expect(await prisma.paymentCase.count({ where: { kind: "LOOKUP_UNAVAILABLE" } })).toBe(8);

  expect(rows.every(row => row.sql > 0)).toBe(true);
  if (process.env.RTE04_OUTPUT) {
    appendFileSync(process.env.RTE04_OUTPUT, rows.map(row => JSON.stringify(row)).join("\n") + "\n");
  }
}, 30_000);

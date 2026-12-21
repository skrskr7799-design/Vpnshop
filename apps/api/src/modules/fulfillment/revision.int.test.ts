import { createServer } from "node:http";
import { once } from "node:events";
import { subscriptionRegistry } from "../admin/subscription-registry";
import { checkout } from "../commerce/orders";
import { publishPlanTerms } from "../commerce/offers";
import { subscriptionOverview } from "../account/projections";
import { currentEnd, renewalBlock } from "../subscriptions/term";
import { independentCustomers, legacyDirectory, subject } from "../../test/legacy-directory";
import { subscriptionLink, subscriptionDevices } from "./subscription-access";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildApp } from "../../app";
import { stagingPanel } from "../../config/staging-panel";
import { env } from "../../config/env";
import { prisma } from "../../lib/prisma";
import { resetDatabase } from "../../test/db";
import { createUser } from "../../test/factories";
import { initialPanel, mockPanel, paidOrder, paidScope, secret } from "../../test/revision-panel";
import { createSession, revokeSessionFamily } from "../auth/session.service";
import { dbNow } from "../commerce/offers";
import { recordObservation, recordLookup } from "../payments/ledger";
import { createFakePanel } from "../remnawave/remnawave.testing";
import { assignmentPanel, type AssignmentPanel } from "../remnawave/remnawave.assignment";
import { RemnawaveClient } from "../remnawave/remnawave.client";
import { panelReadiness } from "../remnawave/remnawave.compat";
import { PANEL_USER } from "../remnawave/remnawave.fixtures";
import { RemnawaveError } from "../remnawave/remnawave.errors";
import { allocateCapture } from "../subscriptions/allocation";
import { placeStaffHold, releaseStaffHold } from "../subscriptions/holds";
import { createSubscription, lockSubscription, projectAssignment, refreshDueAssignments, subscriptionTransaction } from "../subscriptions/store";
import { createFulfillmentWorker } from "./fulfillment.worker";
import { buildAdminApp } from "../admin/admin-app";
import { as, createEnrolledAdmin } from "../admin/admin.test-helpers";
import { advancePanelAdoption, cancelInventoryAdoption, queueInventoryAdoption, queuePanelAdoption, rejectContactCandidate, reopenContactCandidate } from "./panel-adoption";
import { scheduleIdentityDiscovery, knownPanelProfile } from "./panel-discovery";
import { advancePanelInventory } from "./panel-inventory";
import { processRevision } from "./revision.processor";
import { enqueuePanelAccess, processPanelAccess, recheckPanelAccess } from "./panel-access-actions";
import { claimRevision, requestRevisionCheck } from "./revision.queue";

const squad = "11111111-1111-4111-8111-111111111111";
const secondSquad = "22222222-2222-4222-8222-222222222222";


let fixture: ReturnType<typeof mockPanel>;
let user: Awaited<ReturnType<typeof createUser>>;
let admin: Awaited<ReturnType<typeof createUser>>;
beforeEach(async () => {
  await resetDatabase();
  vi.stubEnv("REMNAWAVE_REVISION_MODE", "staging");
  vi.stubEnv("REMNAWAVE_STAGING_ORIGIN", "https://panel.example.invalid");
  vi.stubEnv("REMNAWAVE_STAGING_LINK_ORIGIN", "https://links.example.invalid");
  vi.stubEnv("REMNAWAVE_STAGING_TOKEN", "synthetic-only");
  vi.stubEnv("REMNAWAVE_STAGING_INSTANCE", "staging-test");
  vi.stubEnv("REMNAWAVE_STAGING_SQUADS", squad);
  fixture = mockPanel();
  user = await createUser();
  await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
  admin = await prisma.user.create({ data: { role: "ADMIN" } });
});
afterEach(() => { vi.unstubAllEnvs(); });

async function booking(deviceLimit = 5, withPolicy = true) {
  const { merchant, payment, order, version } = await paidOrder(prisma, user, deviceLimit);
  const capture = async (fixtureWindow?: { startAt: Date; endAt: Date; serial: number }) => {
    const key = randomUUID();
    const observation = {
      externalPaymentId: payment.externalId!, merchantReference: payment.merchantReference, status: "CONFIRMED",
      movement: { key, kind: "CAPTURE", amountMinor: "100", currency: "RUB", providerTime: (await dbNow(prisma)).toISOString(),
        originalMovementKey: null },
    } as const;
    if (withPolicy) await prisma.adminOperationalSettings.createMany({
      data: { id: "default", commercialCreation: paidScope() }, skipDuplicates: true });
    if (fixtureWindow) await prisma.$transaction(db => recordObservation(db, merchant, observation, "LOOKUP"));
    else await recordLookup(merchant, observation);
    const fact = await prisma.paymentTransaction.findUniqueOrThrow({ where: { accountId_movementKey: { accountId: merchant.id, movementKey: key } } });
    if (fixtureWindow) return subscriptionTransaction(async db => {
      const subscription = await lockSubscription(db, user.id);
      if (!subscription) throw new Error("Missing boundary fixture subscription");
      const time = await dbNow(db);
      const allocation = await db.orderAllocation.create({ data: { orderId: order.id, captureId: fact.id, createdAt: time } });
      const grant = await db.periodGrant.create({ data: {
        subscriptionId: subscription.id, orderId: order.id, allocationId: allocation.id,
        ...fixtureWindow, createdAt: time, calendarVersion: 1, deviceLimit,
      } });
      await projectAssignment(db, subscription, time, "BOUNDARY_FIXTURE", true);
      return grant;
    });
    const result = await allocateCapture(fact.id);
    if (result.status !== "ALLOCATED") throw new Error(result.reason);
    return result.grant;
  };
  return { capture, version };
}

const jobFor = async () => prisma.fulfillmentJob.findFirstOrThrow({
  where: { assignment: { subscription: { userId: user.id } } }, orderBy: { assignment: { revision: "desc" } },
});
const binding = () => prisma.panelBinding.findFirstOrThrow({ where: { subscription: { userId: user.id } } });
const due = async () => prisma.fulfillmentJob.update({ where: { id: (await jobFor()).id }, data: { nextAttemptAt: new Date(0) } });
async function tick(owner = "worker") {
  const job = await claimRevision(owner, 5000);
  expect(job).not.toBeNull();
  await processRevision(job!, fixture.panel);
  return job!;
}
async function republishSquads(id: string) {
  vi.stubEnv("REMNAWAVE_STAGING_SQUADS", id);
  return subscriptionTransaction(async db =>
    projectAssignment(db, (await lockSubscription(db, user.id))!, await dbNow(db), "STAGING_POLICY"));
}

async function reviseDeviceLimit(limit: number) {
  return subscriptionTransaction(async db => {
    const subscription = (await lockSubscription(db, user.id))!;
    await db.subscription.update({ where: { id: subscription.id }, data: { adminDeviceLimit: limit } });
    return projectAssignment(db, { ...subscription, adminDeviceLimit: limit }, await dbNow(db), "STAGING_POLICY");
  });
}

it("never selects an arbitrary default from an existing multi-squad installation", async () => {
  vi.stubEnv("REMNAWAVE_STAGING_SQUADS", [secondSquad, squad].join());
  await (await booking()).capture();
  expect((await prisma.desiredAssignment.findFirstOrThrow()).internalSquads).toEqual([squad, secondSquad]);
  await tick();
  expect(await jobFor()).toMatchObject({ status: "NEEDS_REVIEW", lastError: "STAGING_SQUAD_UNAPPROVED", writes: 0 });
  expect(fixture.panel.createUser).not.toHaveBeenCalled();
});

it("creates only for proven rights, verifies identity and shares one lease across concurrent consumers", async () => {
  const purchase = await booking();
  expect(await claimRevision("without-capture", 5000)).toBeNull();
  expect(fixture.panel.createUser).not.toHaveBeenCalled();
  const grant = await purchase.capture();
  const backends = await Promise.all([0, 1].map(() => prisma.$transaction(async db => {
    const [backend] = await db.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid FROM pg_sleep(0.1)`;
    return backend!.pid;
  })));
  expect(new Set(backends).size).toBe(2);
  const leases = await Promise.all([claimRevision("first", 5000), claimRevision("second", 5000)]);
  const job = leases.find(lease => lease !== null)!;
  expect(leases.filter(Boolean)).toHaveLength(1);
  await processRevision(job, fixture.panel);
  expect(await binding()).toMatchObject({ remoteUserId: 922n, confirmedRevision: 1, panelInstance: "staging-test" });
  expect(fixture.current).toMatchObject({ expiresAt: grant.endAt, deviceLimit: 5, squads: [squad] });
  expect((await jobFor()).status).toBe("CONFIRMED");
  expect(fixture.panel.createUser).toHaveBeenCalledTimes(1);
  const renewed = await booking(8);
  const next = await renewed.capture();
  expect(next.startAt).toEqual(grant.endAt);
  await tick();
  expect(fixture.current?.expiresAt).toEqual(grant.endAt);
  expect(fixture.panel.createUser).toHaveBeenCalledTimes(1);
  expect(fixture.panel.findUsersByContact).toHaveBeenCalledExactlyOnceWith("email", user.email);
});

it("reads before retrying an unknown create and survives a crash after an external write", async () => {
  await (await booking()).capture();
  const create = fixture.panel.createUser.getMockImplementation()!;
  fixture.panel.createUser.mockImplementationOnce(async (...args) => {
    await create(...args);
    throw new RemnawaveError("unavailable", null, "Synthetic timeout");
  });
  await tick();
  expect((await jobFor()).status).toBe("VERIFY_PENDING");
  await due();
  // Simulate a new consumer dying after issuing an absolute PATCH and before settling.
  const job = await claimRevision("crash", 5000);
  const user = fixture.current!;
  await fixture.panel.updateAbsoluteProfile(user.id, { ...user, deviceLimit: 2 });
  await prisma.fulfillmentLease.update({ where: { userId: job!.userId }, data: { expiresAt: new Date(0) } });
  const recovered = await tick("restart");
  expect(recovered.generation).toBeGreaterThan(job!.generation);
  expect((await jobFor()).status).toBe("CONFIRMED");
  expect(fixture.panel.createUser).toHaveBeenCalledTimes(1);
  expect(fixture.current?.deviceLimit).toBe(5);
});

it("rejects a stale late writer and rechecks the latest confirmed disable", async () => {
  await (await booking()).capture();
  await tick();
  await reviseDeviceLimit(6);
  const old = (await claimRevision("A", 5000))!;
  let resume!: () => void;
  let started!: () => void;
  const waiting = new Promise<void>(resolve => { started = resolve; });
  const release = new Promise<void>(resolve => { resume = resolve; });
  fixture.panel.updateAbsoluteProfile.mockImplementationOnce(async (_id, profile) => {
    started();
    await release;
    fixture.setProfile(profile);
    // Simulate a remote server that committed the older enable after B's disable.
    fixture.current!.status = "ACTIVE";
  });
  const runOld = processRevision(old, fixture.panel);
  try {
    await waiting;
    await placeStaffHold(user.id, admin.id, "dispute", "FRAUD", "test");
    await prisma.fulfillmentLease.update({ where: { userId: user.id }, data: { expiresAt: new Date(0) } });
    const latest = await tick("B");
    expect(latest.revision).toBeGreaterThan(old.revision);
    expect(fixture.current?.status).toBe("DISABLED");
    expect((await jobFor()).status).toBe("CONFIRMED");
  } finally {
    resume();
    await runOld;
  }
  expect((await jobFor()).status).toBe("VERIFY_PENDING");
  expect((await prisma.fulfillmentJob.findUniqueOrThrow({ where: { id: old.id } })).status).toBe("SUPERSEDED");
  expect(await prisma.panelObservation.count({ where: { revision: old.revision, generation: old.generation } })).toBe(0);
  await tick("C");
  expect(fixture.current?.status).toBe("DISABLED");
  expect((await jobFor()).status).toBe("CONFIRMED");
  // Crash after dispatch would drop the immediate signal. Even CONFIRMED stays in the drift scanner.
  fixture.current!.status = "ACTIVE";
  await due();
  await tick("periodic");
  expect(fixture.current?.status).toBe("DISABLED");
});

it("keeps verified Managed membership independent of default and observes external groups including empty", async () => {
  await (await booking()).capture();
  await tick();
  const original = await jobFor();
  await republishSquads(secondSquad);
  expect((await jobFor()).id).toBe(original.id);
  expect(fixture.current?.squads).toEqual([squad]);
  for (const groups of [[secondSquad, squad].sort(), []]) {
    fixture.change({ ...fixture.current!, squads: groups });
    await due();
    await tick();
    await tick();
    expect((await jobFor()).status).toBe("CONFIRMED");
    expect(await prisma.desiredAssignment.findFirst({ orderBy: { revision: "desc" } })).toMatchObject({ internalSquads: groups });
    expect(await refreshDueAssignments(3, true)).toBe(0);
    expect(fixture.panel.updateAbsoluteProfile).not.toHaveBeenCalled();
  }
  await placeStaffHold(user.id, admin.id, "group-test", "FRAUD", "test");
  await tick();
  expect(fixture.current).toMatchObject({ status: "DISABLED", squads: [] });
  expect((await jobFor()).status).toBe("CONFIRMED");
});

it("records external profile drift and does not issue a corrective write during a periodic read", async () => {
  const grant = await (await booking()).capture();
  await tick();
  const observed = { ...fixture.current!, deviceLimit: 11, expiresAt: new Date(+grant.endAt + 86_400_000), squads: [secondSquad] };
  fixture.change(observed);
  await due();
  await tick();
  expect(fixture.current).toEqual(observed);
  expect(fixture.panel.updateAbsoluteProfile).not.toHaveBeenCalled();
  expect((await jobFor()).lastError).toBe("PANEL_PROFILE_DRIFT");
  expect(await prisma.panelObservation.findFirst({ where: { comparison: "PANEL_PROFILE_DRIFT" } }))
    .toMatchObject({ expiresAt: observed.expiresAt, deviceLimit: 11 });
});

it("does not enable a manual disable", async () => {
  await (await booking()).capture();
  await tick();
  fixture.current!.status = "DISABLED";
  await due();
  await tick();
  expect((await jobFor()).lastError).toBe("MANUAL_DISABLE_REVIEW");
  expect((await binding()).blockedReason).toBe("MANUAL_DISABLE_REVIEW");
  expect(fixture.panel.enableUser).not.toHaveBeenCalled();
});

it("keeps a paid order while a known existing profile is awaiting ownership review", async () => {
  const panel = { ...fixture.panel, discoveryTag: "VERIFIED_SHOP" };
  const scan = await prisma.panelInventory.create({ data: { panelInstance: panel.instance, panelOrigin: panel.origin,
    discoveryTag: panel.discoveryTag, status: "COMPLETED", expectedTotal: 1, offset: 1, finishedAt: await dbNow(prisma),
  } });
  await prisma.panelInventoryFinding.create({ data: { inventoryId: scan.id, remoteUserId: 77n, userId: user.id,
    code: "PANEL_CONTACT_CANDIDATE" } });
  await (await booking()).capture();
  const job = await claimRevision("review", 5000);
  await processRevision(job!, panel);
  expect((await jobFor()).lastError).toBe("PANEL_EXISTING_PROFILE_REVIEW");
  expect((await binding()).remoteUserId).toBeNull();
  expect(fixture.panel.createUser).not.toHaveBeenCalled();
  expect(await prisma.periodGrant.count()).toBe(1);
  expect(await prisma.paymentTransaction.count()).toBe(1);
});

it.each(["unique", "inherited", "unlimited", "external", "changed", "ambiguous", "unavailable", "paid-overlap", "paid-longer", "stale-paid-preview"] as const)("adopts an operator-reviewed existing profile only with %s fresh contact evidence", async mode => {
  const email = "profile-match@example.invalid";
  await prisma.user.update({ where: { id: user.id }, data: { email, emailVerifiedAt: await dbNow(prisma) } });
  const operator = await createEnrolledAdmin("adoption-admin@example.invalid", "ADMIN");
  const paid = mode.startsWith("paid") || mode === "stale-paid-preview" ? await (await booking()).capture() : null;
  const expiry = paid && mode !== "paid-overlap" ? new Date(+paid.endAt - 86400000) :
    new Date(+(paid?.endAt ?? await dbNow(prisma)) + 7 * 86400000);
  const profile = { id: 771, username: "ArtEm_Legacy", marker: "verified-import", status: "ACTIVE" as const,
    tag: "VERIFIED_SHOP", expiresAt: expiry, deviceLimit: mode === "inherited" ? null : mode === "unlimited" ? 0 : 5,
    squads: mode === "inherited" ? [] : mode === "unique" ? [squad] : [secondSquad, randomUUID()].sort(), email, telegramId: null };
  fixture.change(profile);
  const lookup = vi.fn(async () => {
    if (mode === "unavailable") throw new Error("synthetic network outage");
    if (mode === "changed") return { total: 1, users: [{ ...profile, deviceLimit: 8 }] };
    return mode === "ambiguous" ? { total: 2, users: [profile, { ...profile, id: 772 }] } : { total: 1, users: [profile] };
  });
  const panel = { ...fixture.panel, discoveryTag: profile.tag, allowedSquads: [squad], findUsersByContact: lookup,
    ...(paid && { accessWrites: { assertSupported: vi.fn(), rotate: vi.fn(), unlink: vi.fn(), readRotation: vi.fn() } }) };
  const scan = await prisma.panelInventory.create({ data: { panelInstance: panel.instance, panelOrigin: panel.origin,
    discoveryTag: panel.discoveryTag, status: "COMPLETED", expectedTotal: 1, offset: 1, finishedAt: await dbNow(prisma),
  } });
  const finding = await prisma.panelInventoryFinding.create({ data: { inventoryId: scan.id, remoteUserId: BigInt(profile.id),
    userId: user.id, code: "PANEL_CONTACT_CANDIDATE" } });
  await prisma.$transaction(db => queuePanelAdoption(db, panel, finding.id, operator.userId));
  const results = await Promise.all([advancePanelAdoption(panel), advancePanelAdoption(panel)]);
  expect(results.reduce((a,b) => a+b, 0)).toBe(1);
  expect(await advancePanelAdoption(panel)).toBe(0);
  if (paid) {
    const review = await prisma.panelInventoryFinding.findUniqueOrThrow({ where: { id: finding.id } });
    const end = new Date(Math.max(+expiry, +paid.endAt));
    expect(review.adoptionCode).toBe("PANEL_ADOPTION_CONFIRM_REQUIRED");
    expect(review.adoptionPreview).toMatchObject({ panelExpiresAt: expiry.toISOString(), paidEndsAt: paid.endAt.toISOString(), resultEndsAt: end.toISOString() });
    expect(await prisma.panelBinding.count()).toBe(0);
    const { approval } = review.adoptionPreview as { approval: string };
    if (mode === "stale-paid-preview") {
      await (await booking()).capture();
      await prisma.$transaction(db => queuePanelAdoption(db, panel, finding.id, operator.userId, approval));
      await advancePanelAdoption(panel);
      expect(await prisma.panelBinding.count()).toBe(0);
      expect((await prisma.panelInventoryFinding.findUniqueOrThrow({ where: { id: finding.id } })).adoptionPreview).not.toMatchObject({ approval });
      return;
    }
    await prisma.$transaction(db => queuePanelAdoption(db, panel, finding.id, operator.userId, approval));
    await advancePanelAdoption(panel);
    const job = (await claimRevision("accepted", 5000))!;
    await processRevision(job, panel);
    expect((await jobFor()).status).toBe("CONFIRMED");
    expect(await binding()).toMatchObject({ username: profile.username, remoteUserId: BigInt(profile.id) });
    expect(fixture.current).toMatchObject({ expiresAt: end, deviceLimit: profile.deviceLimit, squads: profile.squads });
    expect(await prisma.paymentTransaction.count()).toBe(1);
    expect((await prisma.periodGrant.findUnique({ where: { id: paid.id } }))?.endAt).toEqual(paid.endAt);
    expect(await prisma.periodGrant.count()).toBe(mode === "paid-overlap" ? 2 : 1);
    expect((await (await booking()).capture()).startAt).toEqual(end);
    expect(fixture.panel.createUser).not.toHaveBeenCalled();
    return;
  }
  expect(lookup).toHaveBeenCalledExactlyOnceWith("email", email);
  expect(await prisma.paymentTransaction.count()).toBe(0);
  expect(fixture.panel.createUser).not.toHaveBeenCalled();
  expect(fixture.panel.updateAbsoluteProfile).not.toHaveBeenCalled();
  expect(fixture.panel.disableUser).not.toHaveBeenCalled();
  if (mode === "changed" || mode === "ambiguous" || mode === "unavailable") {
    const code = mode === "changed" ? "PANEL_ADOPTION_PROOF_CHANGED" : mode === "ambiguous" ? "PANEL_CONTACT_AMBIGUOUS" : "PANEL_READ_FAILED";
    expect(await prisma.panelInventoryFinding.findUnique({ where: { id: finding.id } })).toMatchObject({ adoptionState: "REVIEW", adoptionCode: code });
    expect(await prisma.subscription.count()).toBe(0);
    return;
  }
  const adopted = await binding();
  expect(adopted).toMatchObject({ username: profile.username, remoteUserId: BigInt(profile.id), marker: profile.marker });
  expect(await prisma.periodGrant.findFirstOrThrow()).toMatchObject({ endAt: expiry, orderId: null, allocationId: null, deviceLimit: profile.deviceLimit });
  await tick();
  expect((await jobFor()).status).toBe("CONFIRMED");
  expect(fixture.current).toEqual(profile);
  expect(fixture.panel.updateAbsoluteProfile).not.toHaveBeenCalled();
  expect(await prisma.subscription.findFirst()).toMatchObject({ adoptedProfile: true, adoptedSquads: profile.squads,
    adoptedDeviceLimit: profile.deviceLimit, adminDeviceLimit: null, adminDeviceLimitInherited: false });
  expect((await subscriptionOverview(user.id, panel)).subscription?.currentPeriod).toMatchObject({ deviceLimit: profile.deviceLimit });
  expect(await refreshDueAssignments(3, true)).toBe(0);
  const pending = await booking();
  if (profile.deviceLimit === 5) {
    await expect(checkout(user.id, randomUUID(), pending.version.id)).resolves.toMatchObject({ deviceLimit: 5 });
  } else {
    await expect(checkout(user.id, randomUUID(), pending.version.id)).rejects.toMatchObject({ code: "RENEWAL_DEVICE_CONFLICT" });
  }
  if (mode === "external") {
    fixture.change({ ...profile, squads: [] });
    await due();
    await tick();
    await tick();
    expect(await refreshDueAssignments(3, true)).toBe(0);
    expect(fixture.panel.updateAbsoluteProfile).not.toHaveBeenCalled();
  }
  const renewal = await pending.capture();
  expect(renewal).toMatchObject({ startAt: expiry, deviceLimit: 5 });
  const next = await subscriptionTransaction(async db => projectAssignment(db, (await lockSubscription(db, user.id))!,
    renewal.startAt, "PERIOD_BOUNDARY", true));
  expect(next).toMatchObject({ grantId: renewal.id, internalSquads: fixture.current!.squads, deviceLimit: profile.deviceLimit });
});

it.each([null, 0, 7])("adopts via read-only transport with panel policy %s", async deviceLimit => {
  const operator = await createEnrolledAdmin("operator@example.invalid", "ADMIN");
  const { instance, origin } = fixture.panel;
  const profile = { ...PANEL_USER, email: user.email, description: "original", tag: "SHOP",
    expireAt: new Date(Date.now() + 86400000).toISOString(), hwidDeviceLimit: deviceLimit,
    activeInternalSquads: deviceLimit === null ? [] : [{ uuid: secondSquad, name: "External" }] };
  const methods: string[] = [];
  const client = new RemnawaveClient({ baseUrl: origin, token: "fixture", fetchImpl: async (input, init) => {
    methods.push(init?.method ?? "GET");
    const response = String(input).includes("filters") ? { total: 1, users: [profile] } : profile;
    return Response.json({ response });
  } });
  const panel = assignmentPanel(client, { origin, instance, timeoutMs: 100, linkOrigin: origin, allowedSquads: [squad],
    allowAdoption: true, discoveryTag: profile.tag, contactWrites: true });
  const scan = await prisma.panelInventory.create({ data: { panelInstance: instance, panelOrigin: origin,
    discoveryTag: profile.tag, status: "COMPLETED", expectedTotal: 1, offset: 1, finishedAt: await dbNow(prisma) } });
  const finding = await prisma.panelInventoryFinding.create({ data: { inventoryId: scan.id, remoteUserId: BigInt(profile.id),
    userId: user.id, code: "PANEL_CONTACT_CANDIDATE" } });
  await prisma.$transaction(db => queuePanelAdoption(db, panel, finding.id, operator.userId));
  expect(await advancePanelAdoption(panel)).toBe(1);
  const job = await claimRevision("read-only", 5000, true);
  expect(job).not.toBeNull();
  await processRevision(job!, panel);
  expect(await jobFor()).toMatchObject({ status: "CONFIRMED", writes: 0 });
  expect((await subscriptionOverview(user.id, panel)).subscription).toMatchObject({
    rightStatus: "ACTIVE", currentPeriod: { deviceLimit, endAt: profile.expireAt }, delivery: { status: "READY" } });
  expect(methods).toEqual(["GET", "GET", "GET"]);
  if (deviceLimit === null) {
    // Global fallback is not a per-user value and must not be materialized.
    profile.expireAt = new Date(Date.parse(profile.expireAt) + 86400000).toISOString();
    for (const name of ["observe", "repeat"]) {
      await due();
      await processRevision((await claimRevision(name, 5000, true))!, { ...panel, importExtensions: true });
    }
    expect(await prisma.periodGrant.count()).toBe(2);
    expect(await prisma.periodGrant.findFirst({ where: { serial: 2 } })).toMatchObject({ deviceLimit: null });
    expect(methods.every(method => method === "GET")).toBe(true);
    return;
  }
  expect(await prisma.order.count()).toBe(0);
  expect(await prisma.periodGrant.count()).toBe(1);
});

it("applies only eligible findings from a complete preview and cancels uncommitted adoption", async () => {
  const panel = { ...fixture.panel, discoveryTag: "VERIFIED_SHOP", findUsersByContact: vi.fn() };
  const operator = await createEnrolledAdmin("bulk-adoption-admin@example.invalid", "ADMIN");
  const scan = await prisma.panelInventory.create({ data: { panelInstance: panel.instance, panelOrigin: panel.origin,
    discoveryTag: panel.discoveryTag, status: "COMPLETED", expectedTotal: 2, offset: 2, finishedAt: await dbNow(prisma),
  } });
  await prisma.panelInventoryFinding.createMany({ data: [
    { inventoryId: scan.id, remoteUserId: 601n, userId: user.id, code: "PANEL_CONTACT_CANDIDATE" },
    { inventoryId: scan.id, remoteUserId: 602n, userId: user.id, code: "PANEL_CONTACT_AMBIGUOUS" },
  ] });
  const apply = () => prisma.$transaction(db => queueInventoryAdoption(db, panel, scan.id, operator.userId));
  expect(await apply()).toMatchObject({ queued: 1 });
  expect(await apply()).toMatchObject({ queued: 0 });
  expect(await prisma.$transaction(db => cancelInventoryAdoption(db, scan.id))).toMatchObject({ canceled: 1 });
  expect(await advancePanelAdoption(panel)).toBe(0);
  expect(await prisma.subscription.count()).toBe(0);
  expect(panel.findUsersByContact).not.toHaveBeenCalled();
});

it("uses the configured cadence after a successful panel check without delaying initial allocation", async () => {
  await (await booking()).capture();
  const job = await claimRevision("cadence", 5000);
  expect(job).not.toBeNull();
  const before = +await dbNow(prisma);
  await processRevision(job!, { ...fixture.panel, syncIntervalMs: 600_000 });
  const confirmed = await jobFor();
  expect(confirmed.status).toBe("CONFIRMED");
  expect(+confirmed.nextAttemptAt).toBeGreaterThanOrEqual(before + 600_000);
  expect(await claimRevision("early", 5000)).toBeNull();
});

it("imports a verified bound manual extension once, and purchases renew from its end", async () => {
  const paid = await (await booking()).capture();
  await tick();
  const original = fixture.current!;
  const externalExpiry = new Date(+paid.endAt + 7 * 86_400_000);
  fixture.change({ ...original, expiresAt: externalExpiry });
  await due();
  await tick();
  expect(await prisma.periodGrant.count()).toBe(1); // Explicit opt-in is required.
  fixture.panel.importExtensions = true;
  await due();
  await tick();
  const extension = await prisma.periodGrant.findFirstOrThrow({ where: { panelObservationId: { not: null } } });
  expect(extension).toMatchObject({ startAt: paid.endAt, endAt: externalExpiry, orderId: null, allocationId: null });
  await due();
  await tick();
  expect(await prisma.periodGrant.count()).toBe(2);
  expect(await prisma.paymentTransaction.count()).toBe(1);
  expect(await prisma.auditLog.count({ where: { action: "subscription.panel_extension_imported" } })).toBe(1);
  expect(fixture.panel.updateAbsoluteProfile).not.toHaveBeenCalled();
  expect(fixture.current).toMatchObject({ id: original.id, username: original.username, expiresAt: externalExpiry });
  expect((await (await booking()).capture()).startAt).toEqual(externalExpiry);
  expect(await prisma.paymentTransaction.count()).toBe(2);
});

it("records a conflicting remote limit without importing or writing a paid period", async () => {
  const paid = await (await booking()).capture();
  await tick();
  fixture.panel.importExtensions = true;
  fixture.change({ ...fixture.current!, deviceLimit: 8, expiresAt: new Date(+paid.endAt + 86_400_000) });
  await due();
  await tick();
  expect((await jobFor()).lastError).toBe("PANEL_PROFILE_DRIFT");
  expect(await prisma.periodGrant.count()).toBe(1);
  expect(fixture.panel.updateAbsoluteProfile).not.toHaveBeenCalled();
});

it.each(["username", "remote-id", "missing"] as const)("isolates %s conflicts and keeps operator evidence", async scenario => {
  await (await booking()).capture();
  const base = { id: 45, username: "unknown", marker: "foreign", status: "ACTIVE" as const,
    expiresAt: new Date(), deviceLimit: 8, squads: [] };
  if (scenario === "username") fixture.change(base);
  else {
    await tick();
    fixture.change(scenario === "missing" ? null : { ...fixture.current!, id: 16 });
    await due();
  }
  await tick();
  expect((await jobFor()).status).toBe("NEEDS_REVIEW");
  expect((await binding()).blockedReason).toBe(scenario === "missing" ? "BOUND_USER_MISSING" : "PANEL_IDENTITY_CONFLICT");
  expect(fixture.panel.updateAbsoluteProfile).not.toHaveBeenCalled();
});

it("checks ownership and revokes local links across multiple holds, enabling only after all are released", async () => {
  await (await booking()).capture();
  await tick();
  const app = await buildApp({ panel: fixture.panel });
  const token = (await createSession(user, {})).accessToken;
  const other = (await createSession(await createUser(), {})).accessToken;
  const link = (session: string) => app.inject({ method: "POST", url: "/api/me/subscription/access",
    headers: { origin: env.WEB_ORIGIN }, cookies: { vpn_at: session }, payload: {},
  });
  try {
    expect((await link(other)).statusCode).toBe(409);
    const reply = await link(token);
    expect(reply.json()).toEqual({ subscriptionUrl: secret });
    expect(reply.headers["cache-control"]).toBe("private, no-store");

    fixture.panel.getSubscriptionLink.mockImplementationOnce(async () => {
      await placeStaffHold(user.id, admin.id, "A", "ADMIN", "test");
      return { user: fixture.current!, url: secret };
    });
    expect((await link(token)).statusCode).toBe(409); // Hold committed during the read.
    await tick();
    await placeStaffHold(user.id, admin.id, "B", "FRAUD", "test");
    await releaseStaffHold(user.id, admin.id, "A", "test");
    expect((await link(token)).statusCode).toBe(409);
    expect(fixture.current?.status).toBe("DISABLED");
    await releaseStaffHold(user.id, admin.id, "B", "test");
    await tick();
    expect(fixture.panel.enableUser).toHaveBeenCalledTimes(1);
    expect((await link(token)).statusCode).toBe(200);
    const next = await createSession(user, {});
    fixture.panel.getSubscriptionLink.mockImplementationOnce(async () => {
      await revokeSessionFamily(next.refreshToken);
      return { user: fixture.current!, url: secret };
    });
    const revoked = await link(next.accessToken);
    expect(revoked.statusCode).toBe(401);
    expect(revoked.body).not.toContain(secret);
    const history = await prisma.panelObservation.findMany({ select: { comparison: true, status: true, squads: true } });
    expect(JSON.stringify(history)).not.toContain(secret);
  } finally { await app.close(); }
});

it("enforces global and overriding link policies and rechecks the policy after panel I/O", async () => {
  await (await booking()).capture();
  await tick();
  const app = await buildApp({ panel: fixture.panel });
  const { accessToken } = await createSession(user, {});
  const link = () => app.inject({ method: "POST", url: "/api/me/subscription/access", headers: { origin: env.WEB_ORIGIN },
    cookies: { vpn_at: accessToken }, payload: {} });
  const setPolicy = (subscriptionLinkPolicy: "ALLOW" | "DENY" | "INHERIT") =>
    prisma.user.update({ where: { id: user.id }, data: { subscriptionLinkPolicy } });
  try {
    await prisma.adminOperationalSettings.update({ where: { id: "default" }, data: { subscriptionLinkAllowed: false } });
    expect((await link()).json().error.code).toBe("SUBSCRIPTION_LINK_DISABLED");
    expect(fixture.panel.getSubscriptionLink).not.toHaveBeenCalled();

    await setPolicy("ALLOW");
    expect((await link()).json()).toEqual({ subscriptionUrl: secret });
    await prisma.adminOperationalSettings.update({ where: { id: "default" }, data: { subscriptionLinkAllowed: true } });
    fixture.panel.getSubscriptionLink.mockImplementationOnce(async () => {
      await setPolicy("DENY");
      return { user: fixture.current!, url: secret };
    });
    const denied = await link();
    expect(denied.statusCode).toBe(403);
    expect(denied.headers["cache-control"]).toBe("private, no-store");
    expect(denied.body).not.toContain(secret);
    expect((await link()).statusCode).toBe(403);
    expect(fixture.panel.getSubscriptionLink).toHaveBeenCalledTimes(2);
    await setPolicy("INHERIT");
    expect((await link()).statusCode).toBe(200);
  } finally { await app.close(); }
});

it("lists only devices for the confirmed subscription owner without exposing HWIDs or VPN URLs", async () => {
  await (await booking()).capture();
  await tick();
  const dates = { createdAt: new Date(), updatedAt: new Date() };
  const getUserDevices = vi.fn(async () => ({ total: 1, devices: [
    { userId: fixture.current!.id, deviceModel: "Synthetic", platform: "Android", hwid: "private-hwid", ...dates },
  ] }));
  const app = await buildApp({ panel: { ...fixture.panel, getUserDevices } });
  const token = (await createSession(user, {})).accessToken;
  const other = (await createSession(await createUser(), {})).accessToken;
  const devices = (session: string) => app.inject({ url: "/api/me/subscription/devices", cookies: { vpn_at: session } });
  try {
    expect((await devices(other)).statusCode).toBe(409);
    expect(getUserDevices).not.toHaveBeenCalled();
    const result = await devices(token);
    expect(result.json()).toMatchObject({ total: 1, limit: 5, items: [{ model: "Synthetic", platform: "Android" }] });
    expect(result.body).not.toContain("private-hwid");
    expect(result.body).not.toContain(secret);
    expect(result.headers["cache-control"]).toBe("private, no-store");
    expect(getUserDevices).toHaveBeenCalledExactlyOnceWith(fixture.current!.id);
    fixture.change({ ...fixture.current!, marker: "foreign" });
    expect((await devices(token)).statusCode).toBe(409);
    expect(getUserDevices).toHaveBeenCalledTimes(1);
  } finally { await app.close(); }
});

it("projects the boundary and ignores an expired lease before issuing any HTTP", async () => {
  await (await booking()).capture();
  const job = (await claimRevision("old", 5000))!;
  await prisma.fulfillmentLease.update({ where: { userId: job.userId }, data: { expiresAt: new Date(0) } });
  await processRevision(job, fixture.panel);
  expect(fixture.panel.findUser).not.toHaveBeenCalled();
  await tick("new");
  expect(await refreshDueAssignments()).toBe(0);
  expect((await jobFor()).status).toBe("CONFIRMED");
});

it("disables across a real period boundary and applies the new profile only at the future start", async () => {
  await prisma.subscription.create({ data: { userId: user.id } });
  const first = await booking();
  const second = await booking(9);
  const now = await dbNow(prisma);
  const firstEnd = new Date(+now + 2000);
  const secondStart = new Date(+now + 3800);
  await first.capture({ startAt: new Date(+now - 1000), endAt: firstEnd, serial: 1 });
  const future = await second.capture({ startAt: secondStart, endAt: new Date(+secondStart + 86_400_000), serial: 2 });
  await tick();
  expect(fixture.current).toMatchObject({ status: "ACTIVE", deviceLimit: 5, expiresAt: firstEnd });
  await vi.waitFor(async () => { expect(+await dbNow(prisma)).toBeGreaterThanOrEqual(+firstEnd); }, { timeout: 4000 });
  expect(await refreshDueAssignments()).toBe(1);
  await tick();
  expect(fixture.current?.status).toBe("DISABLED");
  await vi.waitFor(async () => { expect(+await dbNow(prisma)).toBeGreaterThanOrEqual(+secondStart); }, { timeout: 4000 });
  expect(await refreshDueAssignments()).toBe(1);
  await tick();
  expect(fixture.current).toMatchObject({ status: "ACTIVE", deviceLimit: 9, expiresAt: future.endAt });
});

it("keeps a verification request delivered during a newer worker's lease and drains safely", async () => {
  await (await booking()).capture();
  await tick();
  await reviseDeviceLimit(6);
  const newer = (await claimRevision("active", 5000))!;
  await requestRevisionCheck(newer);
  await processRevision(newer, fixture.panel);
  expect((await jobFor()).status).toBe("VERIFY_PENDING");

  let entered!: () => void;
  let allow!: () => void;
  const pending = new Promise<void>(resolve => { entered = resolve; });
  const release = new Promise<void>(resolve => { allow = resolve; });
  fixture.panel.readBack.mockImplementationOnce(async () => {
    entered();
    await release;
    return fixture.current;
  });
  const worker = createFulfillmentWorker({
    panel: fixture.panel, api: createFakePanel().api, internalSquadUuids: [squad],
    leaseMs: 5000, log: { info() {}, warn() {}, error() {} },
  });
  worker.start();
  try {
    await pending;
    const stopping = worker.stop();
    expect(worker.status().draining).toBe(true);
    allow();
    await stopping;
    expect(worker.status().ready).toBe(false);
    expect((await jobFor()).status).toBe("CONFIRMED");
    expect(await prisma.fulfillmentLease.count({ where: { jobId: { not: null } } })).toBe(0);
  } finally {
    allow();
    await worker.stop();
  }
});

it("continues local maintenance and keeps external leases untouched while the contract is unavailable", async () => {
  const grant = await (await booking()).capture();
  const local = vi.fn(async () => 2);
  const panelReady = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
  const worker = createFulfillmentWorker({
    panel: fixture.panel, internalSquadUuids: [squad], maintenance: local, panelReady,
    leaseMs: 5000, log: { info() {}, warn() {}, error() {} },
  });
  expect(await worker.tick()).toBe(2);
  expect(local).toHaveBeenCalledTimes(1);
  expect(worker.status().ready).toBe(true);
  expect(await jobFor()).toMatchObject({ attempts: 0 });
  expect(fixture.panel.createUser).not.toHaveBeenCalled();
  expect(await worker.tick()).toBeGreaterThan(2);
  expect(local).toHaveBeenCalledTimes(2);
  expect(await jobFor()).toMatchObject({ status: "CONFIRMED" });
  expect(fixture.current?.expiresAt).toEqual(grant.endAt);
  expect(await prisma.paymentTransaction.count()).toBe(1);
});

it("finds a paused assignment on scheduled startup without relying on a delivered wake", async () => {
  vi.stubEnv("REMNAWAVE_ENABLED", "false");
  await (await booking()).capture();
  vi.stubEnv("REMNAWAVE_ENABLED", "true");
  const worker = createFulfillmentWorker({ scheduled: true, panel: fixture.panel,
    panelReady: async () => false, internalSquadUuids: [squad], log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } });
  expect(await worker.tick()).toBe(1);
  expect(await worker.tick()).toBe(0);
  expect(await prisma.desiredAssignment.count()).toBe(2);
  expect(await prisma.periodGrant.count()).toBe(1);
  expect(fixture.panel.createUser).not.toHaveBeenCalled();
});

it("retains a paid obligation while the panel is paused and recovers its squad profile on resume", async () => {
  vi.stubEnv("REMNAWAVE_ENABLED", "false");
  vi.stubEnv("REMNAWAVE_STAGING_TOKEN", "");
  const grant = await (await booking()).capture();
  const before = await jobFor();
  const assignment = await prisma.desiredAssignment.findUniqueOrThrow({ where: { id: before.assignmentId! } });
  expect(assignment).toMatchObject({ enabled: true, internalSquads: [] });
  expect(await refreshDueAssignments()).toBe(0);
  expect(await claimRevision("resume", 5000, true)).toBeNull();
  expect(before.attempts).toBe(0);
  expect(fixture.panel.createUser).not.toHaveBeenCalled();

  vi.stubEnv("REMNAWAVE_ENABLED", "true");
  vi.stubEnv("REMNAWAVE_STAGING_TOKEN", "synthetic-only");
  expect(await refreshDueAssignments(20, true)).toBe(1);
  await tick();
  expect(await jobFor()).toMatchObject({ status: "CONFIRMED" });
  expect(fixture.current).toMatchObject({ expiresAt: grant.endAt, squads: [squad] });
  expect(await prisma.paymentTransaction.count()).toBe(1);
  expect(await prisma.periodGrant.count()).toBe(1);
});

it("allows a new route before first use but requires proof for outstanding work", async () => {
  vi.stubEnv("REMNAWAVE_BINDING_ORIGIN", fixture.panel.origin);
  vi.stubEnv("REMNAWAVE_STAGING_ORIGIN", "http://private:3100");
  const read = vi.fn(async () => Response.json({ response: { version: "3.4.11" } }));
  vi.stubGlobal("fetch", read);
  const probe = () => stagingPanel(1000)!.client.getMetadata();
  const blocked = async () => {
    await expect(probe()).rejects.toThrow("PANEL_IDENTITY_UNVERIFIED");
    expect(read).not.toHaveBeenCalled();
  };
  try {
    await expect(probe()).resolves.toEqual({ version: "3.4.11" });
    read.mockClear();
    const action = await prisma.panelAccessAction.create({ data: {
      userId: user.id, requestKey: randomUUID(), kind: "ROTATE", customerRequested: true,
      subscriptionId: randomUUID(), revision: 1, targetHash: "fixture",
    } });
    for (const status of ["QUEUED", "DISPATCHED", "REVIEW"] as const) {
      await prisma.panelAccessAction.update({ where: { id: action.id }, data: { status } });
      await blocked();
    }
    await prisma.panelAccessAction.update({ where: { id: action.id }, data: { status: "CANCELED" } });
    const scan = await prisma.panelInventory.create({ data: {
      panelInstance: fixture.panel.instance, panelOrigin: fixture.panel.origin,
    } });
    await blocked();
    await prisma.panelInventory.update({ where: { id: scan.id }, data: { status: "COMPLETED" } });
    await expect(probe()).resolves.toEqual({ version: "3.4.11" });
    read.mockClear();
    const finding = await prisma.panelInventoryFinding.create({ data: {
      inventoryId: scan.id, remoteUserId: 7n, userId: user.id, code: "PANEL_CONTACT_CANDIDATE", adoptionState: "QUEUED",
    } });
    await blocked();
    await prisma.panelInventoryFinding.delete({ where: { id: finding.id } });
    const pending = await booking();
    await blocked();
    const grant = await pending.capture();
    await blocked();
    expect(await prisma.periodGrant.findUnique({ where: { id: grant.id } })).toEqual(grant);
  } finally { vi.unstubAllGlobals(); }
});

it("requires identity for an unconfirmed binding even without jobs", async () => {
  vi.stubEnv("REMNAWAVE_BINDING_ORIGIN", fixture.panel.origin);
  vi.stubEnv("REMNAWAVE_STAGING_ORIGIN", "http://private:3100");
  const subscription = await subscriptionTransaction(db => createSubscription(db, user.id));
  await prisma.panelBinding.create({ data: {
    subscriptionId: subscription.id, panelInstance: fixture.panel.instance, origin: fixture.panel.origin,
    username: "fixture_user", marker: randomUUID(), createDispatched: true,
  } });
  const read = vi.fn();
  vi.stubGlobal("fetch", read);
  try {
    await expect(stagingPanel(1000)!.client.getMetadata()).rejects.toThrow("PANEL_IDENTITY_UNVERIFIED");
    expect(read).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
});

it("atomically reserves two customer rotations and reconciles a lost response without writing twice", async () => {
  await (await booking()).capture();
  await tick();
  let shortUuid = "before";
  const rotate = vi.fn(async (_id: number, replacement: string) => {
    shortUuid = replacement;
    throw new Error("Lost response after applying write");
  });
  const panel = { ...fixture.panel, getUserDevices: async () => ({ total: 0, devices: [] }), accessWrites: {
    assertSupported: async () => {},
    rotate, unlink: vi.fn(),
    readRotation: async () => ({ user: fixture.current!, shortUuid }),
  } };
  const app = await buildApp({ panel });
  const { accessToken } = await createSession(user, {});
  const base = { cookies: { vpn_at: accessToken }, headers: { origin: env.WEB_ORIGIN } };
  const management = "/api/me/subscription/management";
  const enqueue = (key: string) => app.inject({ ...base, method: "POST", url: management,
    headers: { ...base.headers, "idempotency-key": key }, payload: { kind: "ROTATE" } });
  const dueAccess = () => prisma.panelAccessAction.updateMany({ where: { status: "DISPATCHED" }, data: { checkAt: new Date(0) } });
  try {
    const key = randomUUID();
    const [a, b] = await Promise.all([enqueue(key), enqueue(key)]);
    expect([a.statusCode, b.statusCode]).toEqual([202, 202]);
    expect(a.json().id).toBe(b.json().id);
    expect((await enqueue(randomUUID())).json().error.code).toBe("PANEL_ACCESS_PENDING");
    expect((await app.inject({ ...base, method: "POST", url: "/api/me/subscription/access", payload: {} })).json().error.code)
      .toBe("PANEL_ROTATION_PENDING");
    await Promise.all([processPanelAccess(panel), processPanelAccess(panel)]);
    expect(rotate).toHaveBeenCalledTimes(1);
    expect((await app.inject({ ...base, url: management })).body).not.toContain(shortUuid);
    await dueAccess();
    // Reconcile the original target after switching the management route.
    vi.stubEnv("REMNAWAVE_BINDING_ORIGIN", panel.origin);
    vi.stubEnv("REMNAWAVE_STAGING_ORIGIN", "http://private:3100");
    vi.stubEnv("REMNAWAVE_ACCESS_WRITES_ENABLED", "true");
    const remote = fixture.current!;
    const read = vi.fn(async (url: string) => Response.json({ response: String(url).endsWith("/metadata")
      ? { version: "3.4.11" }
      : { ...PANEL_USER, id: remote.id, username: remote.username, description: remote.marker, shortUuid } }));
    vi.stubGlobal("fetch", read);
    try {
      await processPanelAccess(stagingPanel(1000)!.panel);
      expect(read).toHaveBeenCalledTimes(3);
      expect(await prisma.panelBinding.count()).toBe(1);
    } finally { vi.unstubAllGlobals(); }
    expect(rotate).toHaveBeenCalledTimes(1);
    expect(await prisma.panelAccessAction.findUnique({ where: { id: a.json().id } })).toMatchObject({ status: "CONFIRMED" });

    rotate.mockImplementationOnce(async () => { throw new Error("Disconnected before remote application"); });
    const second = await enqueue(randomUUID());
    expect(second.statusCode).toBe(202);
    await processPanelAccess(panel);
    await dueAccess();
    await processPanelAccess(panel);
    expect(await prisma.panelAccessAction.findUnique({ where: { id: second.json().id } })).toMatchObject({ status: "REVIEW" });
    await recheckPanelAccess(prisma, user.id, second.json().id, new Date(0));
    await processPanelAccess(panel);
    expect(rotate).toHaveBeenCalledTimes(2);
    // Complete delayed matching evidence, with no additional HTTP mutation.
    shortUuid = rotate.mock.calls[1]![1];
    await recheckPanelAccess(prisma, user.id, second.json().id, new Date(0));
    await processPanelAccess(panel);

    expect((await enqueue(randomUUID())).json().error.code).toBe("PANEL_ROTATION_LIMIT");
    expect((await app.inject({ ...base, url: management })).json().remaining).toBe(0);
  } finally { await app.close(); }
});

it("unlinks only the observed registration and keeps device actions outside the rotation budget", async () => {
  await (await booking()).capture();
  await tick();
  const createdAt = new Date();
  let devices = ["private-hwid-one", "private-hwid-two"].map(hwid => ({
    hwid, userId: fixture.current!.id, deviceModel: "Synthetic", platform: "Android", createdAt, updatedAt: createdAt,
  }));
  const unlink = vi.fn(async (_id: number, hwid?: string) => {
    devices = hwid ? devices.filter(device => device.hwid !== hwid) : [];
  });
  const panel = { ...fixture.panel, getUserDevices: async () => ({ total: devices.length, devices }), accessWrites: {
    assertSupported: async () => {}, rotate: vi.fn(), unlink, readRotation: vi.fn(),
  } };
  const app = await buildApp({ panel });
  const token = (await createSession(user, {})).accessToken;
  const management = "/api/me/subscription/management";
  const cookies = { vpn_at: token };
  const enqueue = (payload: object) => app.inject({ method: "POST", url: management, cookies,
    headers: { origin: env.WEB_ORIGIN, "idempotency-key": randomUUID() }, payload });
  async function work() {
    await processPanelAccess(panel);
    await prisma.panelAccessAction.updateMany({ where: { status: "DISPATCHED" }, data: { checkAt: new Date(0) } });
    await processPanelAccess(panel);
  }
  try {
    const list = await app.inject({ url: "/api/me/subscription/devices", cookies });
    expect(list.body).not.toContain("private-hwid");
    expect((await enqueue({ kind: "UNLINK_ONE", selector: "a".repeat(64) })).statusCode).toBe(202);
    await work();
    expect(unlink).not.toHaveBeenCalled();
    expect((await enqueue({ kind: "UNLINK_ONE", selector: list.json().items[0].selector })).statusCode).toBe(202);
    await work();
    expect(unlink).toHaveBeenCalledExactlyOnceWith(922, "private-hwid-one");
    expect(devices).toHaveLength(1);
    expect((await enqueue({ kind: "UNLINK_ALL" })).statusCode).toBe(202);
    await work();
    expect(unlink).toHaveBeenLastCalledWith(922, undefined);
    expect(devices).toHaveLength(0);
    expect((await app.inject({ url: management, cookies })).json().remaining).toBe(2);
  } finally { await app.close(); }
});

it("discards a previous link if a rotation completes during the panel read", async () => {
  await (await booking()).capture();
  await tick();
  const target = await binding();
  fixture.panel.getSubscriptionLink.mockImplementationOnce(async () => {
    await prisma.panelAccessAction.create({ data: {
      userId: user.id, requestKey: randomUUID(), kind: "ROTATE", status: "CONFIRMED", customerRequested: false,
      subscriptionId: target.subscriptionId, revision: target.confirmedRevision!, targetHash: "fixture",
    } });
    return { user: fixture.current!, url: secret };
  });
  const app = await buildApp({ panel: fixture.panel });
  try {
    const { accessToken } = await createSession(user, {});
    const reply = await app.inject({ method: "POST", url: "/api/me/subscription/access",
      headers: { origin: env.WEB_ORIGIN }, cookies: { vpn_at: accessToken }, payload: {} });
    expect(reply.statusCode).toBe(409);
    expect(reply.body).not.toContain(secret);
  } finally { await app.close(); }
});


it("only sends verified contact fields and fills a missing contact through revision read-back", async () => {
  await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: null } });
  const telegramId = 536728913;
  await prisma.authIdentity.create({ data: { userId: user.id, provider: "TELEGRAM",
    providerId: String(telegramId), verifiedAt: new Date() } });
  const updateContacts = vi.fn(async (_id: number, patch: { email?: string; telegramId?: number }) => {
    fixture.change({ ...fixture.current!, ...patch });
  });
  const panel = { ...fixture.panel, updateContacts };
  await (await booking()).capture();
  await processRevision((await claimRevision("initial-contacts", 5000))!, panel);
  expect(fixture.current).toMatchObject({ telegramId, email: null });
  expect(updateContacts).not.toHaveBeenCalled();
  await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
  await due();
  await processRevision((await claimRevision("bound-contacts", 5000))!, panel);
  expect(updateContacts).toHaveBeenCalledExactlyOnceWith(922, { email: user.email });
  expect(fixture.current?.email).toBe(user.email);
  fixture.change({ ...fixture.current!, email: "conflicting@example.invalid" });
  await due();
  await processRevision((await claimRevision("contact-conflict", 5000))!, panel);
  expect(updateContacts).toHaveBeenCalledTimes(1);
  expect(fixture.current?.email).toBe("conflicting@example.invalid");
  expect(await prisma.panelObservation.count({ where: { comparison: "PANEL_CONTACT_CONFLICT" } })).toBe(1);
  expect(JSON.stringify(await prisma.panelObservation.findMany({ select: { comparison: true, status: true } }))).not.toContain("conflicting@example.invalid");
});


it("observes a manual extension without issuing a credit or disabling it at a natural period boundary", async () => {
  const start = new Date(Date.now() - 10_000);
  const end = new Date(Date.now() + 60_000);
  await subscriptionTransaction(db => createSubscription(db, user.id));
  const purchase = await booking();
  await purchase.capture({ startAt: start, endAt: end, serial: 1 });
  await tick();
  const externalExpiry = new Date(+end + 86_400_000);
  fixture.change({ ...fixture.current!, expiresAt: externalExpiry });
  await due();
  await tick();
  expect((await jobFor()).status).toBe("CONFIRMED");
  expect(await prisma.panelObservation.count({ where: { comparison: "PANEL_EXTENSION_OBSERVED" } })).toBe(1);
  expect(fixture.panel.updateAbsoluteProfile).not.toHaveBeenCalled();
  const originalMoneyFacts = await prisma.paymentTransaction.count();
  await subscriptionTransaction(async db =>
    projectAssignment(db, (await lockSubscription(db, user.id))!, new Date(+end + 1), "PERIOD_BOUNDARY", true));
  await due();
  await tick();
  expect((await jobFor()).lastError).toBe("PANEL_EXTENSION_RETAINED");
  expect(fixture.panel.disableUser).not.toHaveBeenCalled();
  expect(fixture.current?.expiresAt).toEqual(externalExpiry);
  expect(await prisma.periodGrant.count()).toBe(1);
  expect(await prisma.paymentTransaction.count()).toBe(originalMoneyFacts);
});

it("resumes a read-only panel inventory after lease loss and persists sanitized findings", async () => {
  await (await booking()).capture();
  await tick();
  const bound = fixture.current!;
  const external = (id: number) => ({ ...bound, id, email: "not-in-report@example.invalid" });
  const scan = await prisma.panelInventory.create({ data: { panelInstance: fixture.panel.instance, panelOrigin: fixture.panel.origin } });
  const readUsersPage = vi.fn(async (offset: number, limit: number) => ({
    total: 51, users: offset === 0 ? Array.from({ length: limit }, (_, index) => external(2000 - index)) : [bound],
  }));
  const panel = { ...fixture.panel, readUsersPage };
  expect((await Promise.all([advancePanelInventory(panel), advancePanelInventory(panel)])).reduce((a, b) => a + b)).toBe(1);
  expect(readUsersPage).toHaveBeenCalledExactlyOnceWith(0, 50);
  expect(await prisma.panelInventory.findUnique({ where: { id: scan.id } })).toMatchObject({ status: "RUNNING", offset: 50 });
  await prisma.panelInventory.update({ where: { id: scan.id }, data: {
    leaseId: "terminated-worker", leaseUntil: new Date(0), dueAt: new Date(0),
  } });
  await advancePanelInventory(panel);
  expect(readUsersPage).toHaveBeenLastCalledWith(50, 50);
  expect(await prisma.panelInventory.findUnique({ where: { id: scan.id } }))
    .toMatchObject({ status: "COMPLETED", offset: 51, matched: 1, unbound: 50 });
  expect(await prisma.panelInventoryFinding.count({ where: { inventoryId: scan.id, code: "UNBOUND_PANEL_USER" } })).toBe(50);
  expect(fixture.panel.updateAbsoluteProfile).not.toHaveBeenCalled();
  expect(fixture.panel.disableUser).not.toHaveBeenCalled();
});

it("discards a page received after cancellation and stops an unstable remote inventory without a destructive action", async () => {
  const create = () => prisma.panelInventory.create({ data: { panelInstance: fixture.panel.instance, panelOrigin: fixture.panel.origin } });
  const canceled = await create();
  const readUsersPage = vi.fn(async () => {
    await prisma.panelInventory.update({ where: { id: canceled.id }, data: { status: "CANCELED", leaseId: null } });
    return { users: [], total: 0 };
  });
  await advancePanelInventory({ ...fixture.panel, readUsersPage });
  expect(await prisma.panelInventory.findUnique({ where: { id: canceled.id } })).toMatchObject({ status: "CANCELED", offset: 0 });
  const unstable = await create();
  readUsersPage.mockResolvedValue({ users: [], total: 50 });
  await advancePanelInventory({ ...fixture.panel, readUsersPage });
  expect(await prisma.panelInventory.findUnique({ where: { id: unstable.id } }))
    .toMatchObject({ status: "FAILED", errorCode: "PANEL_INVENTORY_CHANGED", offset: 0 });
  expect(await prisma.panelInventoryFinding.count()).toBe(0);
});

it("discovers trusted contact candidates once per cadence and classifies duplicates without importing access", async () => {
  const trusted = await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
  const telegramOnly = await createUser({ email: null });
  await prisma.authIdentity.create({ data: { userId: telegramOnly.id, provider: "TELEGRAM",
    providerId: "312345678", verifiedAt: new Date() } });
  const unverified = await createUser();
  const remote = (id: number, email?: string | null, telegramId?: number) => ({
    id, username: "discovery-" + id, marker: "source-profile-" + id,
    status: "ACTIVE" as const, expiresAt: new Date(Date.now() + 3600_000), squads: [squad], deviceLimit: 1,
    tag: "VERIFIED_SHOP", email, telegramId,
  });
  const items = [
    remote(6, trusted.email), remote(5, trusted.email),
    remote(4, null, 312345678), remote(3, unverified.email),
    remote(2, trusted.email, 312345678), { ...remote(1, null, 312345678), tag: "UNTRUSTED" },
  ];
  const readUsersPage = vi.fn(async () => ({ users: items, total: items.length }));
  const panel = { ...fixture.panel, readUsersPage, discoveryTag: "VERIFIED_SHOP" };
  await Promise.all([scheduleIdentityDiscovery(panel, new Date()), scheduleIdentityDiscovery(panel, new Date())]);
  expect(await prisma.panelInventory.count()).toBe(1);
  await advancePanelInventory(panel);
  await scheduleIdentityDiscovery(panel, new Date());
  expect(await prisma.panelInventory.count()).toBe(1);
  expect(await prisma.panelInventoryFinding.count({ where: { userId: trusted.id, code: "PANEL_CONTACT_AMBIGUOUS" } })).toBe(2);
  expect(await prisma.panelInventoryFinding.count({ where: { userId: telegramOnly.id, code: "PANEL_CONTACT_AMBIGUOUS" } })).toBe(2);
  expect(await prisma.panelInventoryFinding.findFirst({ where: { remoteUserId: 3n } }))
    .toMatchObject({ code: "UNBOUND_PANEL_USER", userId: null });
  expect(await prisma.panelInventoryFinding.findFirst({ where: { remoteUserId: 2n } }))
    .toMatchObject({ code: "PANEL_CONTACT_AMBIGUOUS", userId: null });
  expect(await prisma.panelBinding.count()).toBe(0);
  expect(await prisma.periodGrant.count()).toBe(0);
  expect(await prisma.paymentTransaction.count()).toBe(0);
});

it("persists the selected MZT username and refuses to adopt a foreign profile with the same name", async () => {
  await prisma.mztName.create({ data: { userId: user.id, key: "roman", name: "Roman" } });
  await (await booking()).capture();
  fixture.change({ id: 78, username: "MZT_Roman", marker: "foreign", status: "ACTIVE", expiresAt: new Date(),
    deviceLimit: 5, squads: [squad] });
  await tick();
  expect(await binding()).toMatchObject({ username: "MZT_Roman", remoteUserId: null, createDispatched: false,
    blockedReason: "PANEL_IDENTITY_CONFLICT" });
  expect(fixture.panel.createUser).not.toHaveBeenCalled();
  expect(fixture.panel.updateAbsoluteProfile).not.toHaveBeenCalled();
});

it.each([false, true])("rechecks renewed expired bindings without bypassing profile conflicts (%s)", async conflict => {
  await prisma.subscription.create({ data: { userId: user.id } });
  const start = await dbNow(prisma);
  const end = new Date(+start + 2000);
  await (await booking()).capture({ startAt: start, endAt: end, serial: 1 });
  await tick();
  await vi.waitFor(async () => expect(+await dbNow(prisma)).toBeGreaterThan(+end), { timeout: 4500 });
  await refreshDueAssignments();
  await tick();
  expect(fixture.current?.status).toBe("DISABLED");
  const expiry = new Date(+end + 86400000);
  fixture.change({ ...fixture.current!, status: "ACTIVE", expiresAt: expiry, ...(conflict && { deviceLimit: 9 }) });
  fixture.panel.importExtensions = true;
  await due();
  await tick();
  expect(await prisma.paymentTransaction.count()).toBe(1);
  if (conflict) {
    expect(await prisma.periodGrant.count()).toBe(1);
    expect((await jobFor()).lastError).toBe("PANEL_EXTENSION_RETAINED");
    return;
  }
  await tick();
  expect(await prisma.periodGrant.count()).toBe(2);
  expect(await prisma.panelObservation.count({ where: { comparison: "PANEL_EXPIRED_EXTENSION_OBSERVED" } })).toBe(1);
  expect((await (await booking()).capture()).startAt).toEqual(expiry);
  expect(fixture.panel.enableUser).not.toHaveBeenCalled();
});

it("applies confirmed staff extension, shortening and device limit without rewriting purchase history", async () => {
  const paid = await (await booking()).capture();
  await tick();
  const operator = await createEnrolledAdmin("subscription-admin@example.invalid", "ADMIN");
  const panel = { ...fixture.panel, accessWrites: { assertSupported: vi.fn(), rotate: vi.fn(), unlink: vi.fn(), readRotation: vi.fn() } };
  const app = await buildAdminApp({ panel: { getMetadata: async () => ({ version: "3.4.9" }) }, assignmentPanel: panel, allowedCidrs: [], logger: false });
  const client = as(app, operator.sessionToken);
  const end = new Date(+paid.endAt + 60 * 86400000);
  const run = async () => processRevision((await claimRevision("staff-operation", 5000))!, panel);
  try {
    const extension = await client.command("subscription.change", user.id, 1, { kind: "EXTEND", expiresAt: end.toISOString() });
    expect(extension.statusCode, extension.body).toBe(200);
    await run();
    expect(fixture.current?.expiresAt).toEqual(end);
    const shortened = new Date(+paid.endAt - 86400000);
    expect((await client.command("subscription.change", user.id, 2, { kind: "SHORTEN", expiresAt: shortened.toISOString() })).statusCode).toBe(200);
    expect((await client.command("subscription.change", user.id, 3, { kind: "DEVICES", deviceLimit: 8 })).statusCode).toBe(200);
    await run();
    expect((await jobFor()).status).toBe("CONFIRMED");
    expect(fixture.current).toMatchObject({ expiresAt: shortened, deviceLimit: 8 });
    expect(await prisma.periodGrant.findUnique({ where: { id: paid.id } })).toMatchObject({ endAt: paid.endAt, adminEndAt: shortened, orderId: paid.orderId });
    expect(await prisma.paymentTransaction.count()).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "subscription.change" } })).toBe(3);
    for (const [index, deviceLimit] of [null, 0, 8].entries()) {
      const result = await client.command("subscription.change", user.id, 4 + index, { kind: "DEVICES", deviceLimit });
      expect(result.statusCode, result.body).toBe(200);
      await run();
      expect(fixture.current?.deviceLimit).toBe(deviceLimit);
      expect(await prisma.subscription.findFirst()).toMatchObject({ adminDeviceLimit: deviceLimit,
        adminDeviceLimitInherited: deviceLimit === null, adoptedProfile: false });
    }
    expect((await (await booking()).capture()).startAt).toEqual(shortened);
    const current = await prisma.subscription.findUniqueOrThrow({ where: { userId: user.id } });
    const stop = await client.command("subscription.change", user.id, current.revision, { kind: "SHORTEN", expiresAt: new Date().toISOString() });
    expect(stop.statusCode, stop.body).toBe(200);
    await run();
    expect((await jobFor()).status).toBe("CONFIRMED");
    expect(fixture.current).toMatchObject({ status: "DISABLED", expiresAt: new Date(stop.json().result.expiresAt) });
  } finally { await app.close(); }
});

it("wakes on a captured assignment and detects a stuck handler despite live lease renewals", async () => {
  const bookingFixture = await booking();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let started!: () => void;
  const entered = new Promise<void>(resolve => { started = resolve; });
  fixture.panel.findUser.mockImplementationOnce(async () => {
    started();
    await gate;
    return null;
  });
  const worker = createFulfillmentWorker({
    scheduled: true, panel: fixture.panel, internalSquadUuids: [squad],
    leaseMs: 3000, log: { info() {}, warn() {}, error() {} },
  });
  worker.start();
  try {
    await vi.waitFor(() => expect(worker.status().ready).toBe(true), { timeout: 2000 });
    await bookingFixture.capture();
    await entered;
    const heartbeat = worker.status().lastHeartbeat!;
    expect(worker.status().ready).toBe(true);
    await vi.waitFor(() => expect(worker.status().ready).toBe(false), { timeout: 4500 });
    expect(worker.status().lastHeartbeat!).toBeGreaterThan(heartbeat);
    expect(await prisma.fulfillmentLease.count({ where: { owner: worker.status().owner } })).toBe(1);
    const drain = worker.stop();
    expect(worker.status().draining).toBe(true);
    release();
    await drain;
    expect((await jobFor()).status).toBe("CONFIRMED");
    expect(await prisma.paymentTransaction.count()).toBe(1);
  } finally {
    release();
    await worker.stop();
  }
});

it.each([
  ["other username", "PANEL_EXISTING_PROFILE_REVIEW"],
  ["duplicates", "PANEL_CONTACT_CONFLICT"],
  ["truncated", "PANEL_LOOKUP_INCOMPLETE"],
  ["unproven empty", "PANEL_LOOKUP_INCOMPLETE"],
  ["wrong scope", "PANEL_LOOKUP_INCOMPLETE"],
  ["ignored filter", "PANEL_LOOKUP_INCOMPLETE"],
  ["unverified", "PANEL_IDENTITY_UNVERIFIED"],
  ["unsafe Telegram subject", "PANEL_IDENTITY_UNVERIFIED"],
  ["identity changed", "PANEL_IDENTITY_UNVERIFIED"],
  ["binding changed", "PANEL_BINDING_CHANGED"],
  ["unavailable", "PANEL_UNAVAILABLE"],
])("retains the paid right without a first dispatch on %s", async (scenario, code) => {
  const grant = await (await booking()).capture();
  if (scenario === "unverified") await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: null } });
  if (scenario === "unsafe Telegram subject") await prisma.authIdentity.create({ data: {
    userId: user.id, provider: "TELEGRAM", providerId: "9007199254740993", verifiedAt: new Date(),
  } });
  const lookup = fixture.panel.findUsersByContact;
  const search = lookup.getMockImplementation()!;
  lookup.mockImplementationOnce(async (field, value) => {
    const page = await search(field, value);
    const profile = { id: 99, username: "OtherName", marker: "legacy", email: value, status: "ACTIVE" as const,
      expiresAt: grant.endAt, deviceLimit: 5, squads: [squad] };
    switch (scenario) {
      case "other username": return { ...page, total: 1, users: [profile] };
      case "duplicates": return { ...page, total: 2, users: [profile, { ...profile, id: 100 }] };
      case "truncated": return { ...page, total: 11 };
      case "unproven empty": return { total: 0, users: [] };
      case "wrong scope": return { ...page, evidence: { ...page.evidence!, origin: "https://other.invalid" } };
      case "ignored filter": return { ...page, total: 1, users: [{ ...profile, email: "other@example.invalid" }] };
      case "unavailable": throw new RemnawaveError("unavailable", 503, "Synthetic outage");
      case "identity changed":
        await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: null } });
        break;
      case "binding changed":
        await prisma.panelBinding.update({ where: { subscriptionId: grant.subscriptionId }, data: { blockedReason: "PANEL_IDENTITY_CONFLICT" } });
        break;
    }
    return page;
  });
  await tick();
  if (scenario === "unverified") expect(lookup).not.toHaveBeenCalled();
  expect(fixture.panel.createUser).not.toHaveBeenCalled();
  expect(await binding()).toMatchObject({ createDispatched: false, remoteUserId: null });
  expect(await jobFor()).toMatchObject({ status: scenario === "unavailable" ? "RETRY_WAIT" : "NEEDS_REVIEW", lastError: code, writes: 0 });
  expect(await prisma.periodGrant.findUnique({ where: { id: grant.id } })).toEqual(grant);
  expect(await prisma.orderAllocation.count()).toBe(1);
  expect(await prisma.paymentTransaction.count()).toBe(1);
});

it("checks all verified identifiers and stops on competing profile owners", async () => {
  await prisma.authIdentity.create({ data: { userId: user.id, provider: "TELEGRAM", providerId: "123456", verifiedAt: new Date() } });
  await (await booking()).capture();
  const search = fixture.panel.findUsersByContact.getMockImplementation()!;
  fixture.panel.findUsersByContact.mockImplementation(async (field, value) => ({
    ...await search(field, value), total: 1, users: [{
      ...(field === "email" ? { email: value, id: 1 } : { telegramId: Number(value), id: 2 }),
      username: "other", marker: null, status: "ACTIVE", deviceLimit: 5, squads: [squad], expiresAt: new Date(),
    }],
  }));
  await tick();
  expect(fixture.panel.findUsersByContact).toHaveBeenCalledTimes(2);
  expect(await jobFor()).toMatchObject({ status: "NEEDS_REVIEW", lastError: "PANEL_CONTACT_CONFLICT" });
  expect(fixture.panel.createUser).not.toHaveBeenCalled();
});

it("cannot dispatch a stale revision after lookup I/O", async () => {
  await (await booking()).capture();
  const search = fixture.panel.findUsersByContact.getMockImplementation()!;
  fixture.panel.findUsersByContact.mockImplementationOnce(async (field, value) => {
    await republishSquads(secondSquad);
    return search(field, value);
  });
  const job = await tick();
  expect(await prisma.fulfillmentJob.findUnique({ where: { id: job.id } })).toMatchObject({ status: "SUPERSEDED", writes: 0 });
  expect(fixture.panel.createUser).not.toHaveBeenCalled();
});

it("verifies a lost create across empty reads and restart without repeating lookup or dispatch", async () => {
  await (await booking()).capture();
  const create = fixture.panel.createUser.getMockImplementation()!;
  fixture.panel.createUser.mockImplementationOnce(async (...args) => {
    await create(...args);
    throw new RemnawaveError("unavailable", null, "Response lost");
  });
  await tick();
  fixture.panel.findUser.mockResolvedValueOnce(null);
  fixture.panel.findUsersByContact.mockRejectedValue(new Error("Lookup unavailable"));
  await due();
  await tick("restart");
  expect(await jobFor()).toMatchObject({ status: "VERIFY_PENDING", writes: 1 });
  expect(await binding()).toMatchObject({ createDispatched: true, remoteUserId: null });
  await due();
  await tick("verify");
  expect(await binding()).toMatchObject({ remoteUserId: 922n });
  expect(await jobFor()).toMatchObject({ status: "CONFIRMED" });
  expect(fixture.panel.findUsersByContact).toHaveBeenCalledTimes(1);
  expect(fixture.panel.createUser).toHaveBeenCalledTimes(1);
});

it("cannot use inventory absence when contact lookup is not exposed", async () => {
  await (await booking()).capture();
  const job = await claimRevision("no-contact-capability", 5000);
  await processRevision(job!, { ...fixture.panel, findUsersByContact: undefined });
  expect(await jobFor()).toMatchObject({ status: "NEEDS_REVIEW", lastError: "PANEL_LOOKUP_INCOMPLETE", writes: 0 });
  expect(fixture.panel.createUser).not.toHaveBeenCalled();
});

it("does not reserve a create when a second worker takes the lease during lookup", async () => {
  await (await booking()).capture();
  const search = fixture.panel.findUsersByContact.getMockImplementation()!;
  fixture.panel.findUsersByContact.mockImplementationOnce(async (field, value) => {
    await prisma.fulfillmentLease.update({ where: { userId: user.id }, data: { expiresAt: new Date(0) } });
    await tick("new-owner");
    return search(field, value);
  });
  await tick("old-owner");
  expect(fixture.panel.createUser).toHaveBeenCalledTimes(1);
  expect(await jobFor()).toMatchObject({ status: "CONFIRMED", writes: 1 });
  expect(await binding()).toMatchObject({ remoteUserId: 922n });
});

it.each([
  ["visible empty", "PANEL_LOOKUP_INCOMPLETE"],
  ["expired", "PANEL_EXISTING_PROFILE_REVIEW"],
  ["duplicates", "PANEL_CONTACT_CONFLICT"],
  ["identity changed", "PANEL_IDENTITY_UNVERIFIED"],
  ["revision changed", "SUPERSEDED"],
  ["covered fixture", "CONFIRMED"],
] as const)("guards first create through Users Stream: %s", async (scenario, expected) => {
  const grant = await (await booking()).capture();
  const job = (await claimRevision("stream-worker", 5000))!;
  const { origin, instance, timeoutMs } = fixture.panel;
  const queries: string[] = [];
  const client = new RemnawaveClient({ baseUrl: origin, token: "fixture", fetchImpl: async input => {
    const url = new URL(String(input));
    if (url.pathname === "/api/system/metadata") return Response.json({ response: { version: "3.4.11" } });
    queries.push(url.search);
    if (scenario === "identity changed")
      await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: null } });
    if (scenario === "revision changed") await republishSquads(secondSquad);
    const hasMore = scenario === "identity changed" || scenario === "revision changed";
    const row = { ...PANEL_USER, status: "EXPIRED", email: user.email, expireAt: "2020-01-01T00:00:00Z" };
    const users = hasMore || scenario === "duplicates" ? [row, { ...row, id: 8, username: "another" }]
      : scenario === "expired" ? [row] : [];
    return Response.json({ response: { users, hasMore, nextCursor: hasMore ? "8" : null } });
  } });
  const stream = assignmentPanel(client, { origin, instance, timeoutMs, linkOrigin: origin });
  const panel: AssignmentPanel = { ...fixture.panel, async openIdentitySearch(guard) {
    const search = await stream.openIdentitySearch!(guard);
    if (!search || scenario !== "covered fixture") return search;
    // Only the isolated directory has independent proof of complete visibility and coverage.
    return async (field, value) => ({ ...await search(field, value),
      evidence: { scope: "complete-exact-identity", instance, origin, field, value } });
  } };
  await processRevision(job, panel);
  expect(queries).toEqual(["?email=" + encodeURIComponent(user.email!) + "&size=2"]);
  expect(fixture.panel.findUsersByContact).not.toHaveBeenCalled();
  const result = await prisma.fulfillmentJob.findUniqueOrThrow({ where: { id: job.id } });
  if (expected === "CONFIRMED") {
    expect(result.status).toBe("CONFIRMED");
    expect(fixture.panel.createUser).toHaveBeenCalledTimes(1);
    expect(await binding()).toMatchObject({ remoteUserId: 922n, confirmedRevision: 1 });
  } else {
    expect(result).toMatchObject(expected === "SUPERSEDED" ? { status: expected, writes: 0 }
      : { status: "NEEDS_REVIEW", lastError: expected, writes: 0 });
    expect(fixture.panel.createUser).not.toHaveBeenCalled();
    expect(await binding()).toMatchObject({ createDispatched: false, remoteUserId: null });
  }
  expect(await prisma.periodGrant.findUnique({ where: { id: grant.id } })).toEqual(grant);
});

it("verifies a dispatched create after a panel downgrade without repeating creation or lookup", async () => {
  const grant = await (await booking()).capture();
  const create = fixture.panel.createUser.getMockImplementation()!;
  fixture.panel.createUser.mockImplementationOnce(async (...args) => {
    await create(...args);
    throw new RemnawaveError("unavailable", null, "Lost response");
  });
  let version = "3.4.11";
  const readiness = panelReadiness({ getMetadata: async () => ({ version }),
    listInternalSquads: async () => [{ uuid: squad, name: "test" }] }, [squad]);
  const log = { warn() {}, info() {}, error() {} };
  const worker = createFulfillmentWorker({ panel: { ...fixture.panel, contractCurrent: readiness.current },
    panelReady: () => readiness.check(log), internalSquadUuids: [squad], leaseMs: 5000, log });
  await worker.tick();
  expect(await binding()).toMatchObject({ createDispatched: true, remoteUserId: null });
  await due();
  version = "3.4.9";
  readiness.observe(version);
  expect(readiness.current()).toBe(false);
  await worker.tick();
  expect(await binding()).toMatchObject({ remoteUserId: 922n });
  expect(await jobFor()).toMatchObject({ status: "CONFIRMED", writes: 1 });
  expect(fixture.panel.createUser).toHaveBeenCalledTimes(1);
  expect(fixture.panel.findUsersByContact).toHaveBeenCalledTimes(1);
  expect(fixture.panel.updateAbsoluteProfile).not.toHaveBeenCalled();
  expect(fixture.current?.expiresAt).toEqual(grant.endAt);
});

it.each(["unknown", "unavailable"])("maintains period boundaries with an %s panel contract", async mode => {
  const grant = await (await booking()).capture();
  // Project the paid grant immediately before its start, then cross the real boundary.
  const before = await subscriptionTransaction(async db =>
    projectAssignment(db, (await lockSubscription(db, user.id))!, new Date(+grant.startAt - 1), "BOUNDARY_FIXTURE", true));
  expect(before).toMatchObject({ enabled: false, nextBoundaryAt: grant.startAt });
  const readiness = panelReadiness({ async getMetadata() {
    if (mode === "unavailable") throw new RemnawaveError("unavailable", 503, "Synthetic outage");
    return { version: "3.4.12" };
  }, listInternalSquads: async () => [{ uuid: squad, name: "test" }] }, [squad]);
  const log = { warn() {}, info() {}, error() {} };
  const worker = createFulfillmentWorker({ scheduled: true, panel: fixture.panel,
    panelReady: () => readiness.check(log), internalSquadUuids: [squad], leaseMs: 5000, log });
  expect(await worker.tick()).toBeGreaterThan(0);
  expect(await prisma.subscription.findUniqueOrThrow({ where: { id: grant.subscriptionId } }))
    .toMatchObject({ revision: before.revision + 1, nextBoundaryAt: grant.endAt });
  expect(await jobFor()).toMatchObject({ attempts: 0, writes: 0 });
  expect(fixture.panel.findUser).not.toHaveBeenCalled();
  expect(await prisma.periodGrant.findUnique({ where: { id: grant.id } })).toEqual(grant);
  expect(await prisma.paymentTransaction.count()).toBe(1);
  expect(await prisma.orderAllocation.count()).toBe(1);
});

it("proves a rerouted Legacy profile through its original verified owner without touching the profile", async () => {
  const { panel, profile, prepare, mutations } = legacyDirectory();
  await prepare(prisma, user.id);
  await advancePanelInventory(panel);
  await advancePanelAdoption(panel);
  const target = await binding();
  const grants = await prisma.periodGrant.findMany();
  vi.stubEnv("REMNAWAVE_BINDING_ORIGIN", panel.origin);
  vi.stubEnv("REMNAWAVE_STAGING_ORIGIN", "http://private:3100");
  const original = { ...PANEL_USER, id: profile.id, username: profile.username, telegramId: subject,
    createdAt: profile.createdAt!.toISOString(), description: "owner notes" };
  let remote = original;
  const read = vi.fn(async (url: string, init: RequestInit) => {
    expect(init.method).toBe("GET");
    return Response.json({ response: String(url).endsWith("/metadata") ? { version: "3.4.11" } : remote });
  });
  vi.stubGlobal("fetch", read);
  try {
    const probe = () => stagingPanel(1000)!.client.getMetadata();
    await expect(probe()).resolves.toMatchObject({ version: "3.4.11" });
    for (const change of [{ telegramId: subject + 1 }, { createdAt: new Date(0).toISOString() },
      { username: "another" }, { id: profile.id + 1 }]) {
      remote = { ...original, ...change };
      await expect(probe()).rejects.toThrow("PANEL_IDENTITY_MISMATCH");
    }
    remote = original;
    await prisma.authIdentity.updateMany({ where: { userId: user.id }, data: { verifiedAt: null } });
    await expect(probe()).rejects.toThrow("PANEL_IDENTITY_MISMATCH");
    expect(await binding()).toEqual(target);
    expect(await prisma.periodGrant.findMany()).toEqual(grants);
    expect(mutations()).toEqual([0, 0, 0, 0, 0, 0, 0]);
  } finally { vi.unstubAllGlobals(); }
});

it.each([null, "Owner note, not a technical marker"])("imports Legacy %j once, observes without writes, then serves an independent purchase", async marker => {
  const directory = legacyDirectory();
  const { panel, profile, mutations } = directory;
  profile.marker = marker;
  await directory.prepare(prisma, user.id);
  expect(await advancePanelInventory(panel)).toBe(1);
  await Promise.all([advancePanelAdoption(panel), advancePanelAdoption(panel)]);
  expect(await binding()).toMatchObject({ legacyCreatedAt: profile.createdAt, remoteUserId: 901n,
    username: profile.username, origin: panel.origin, panelInstance: panel.instance, createDispatched: false });
  expect((await binding()).marker).toMatch(/^legacy:v1:/);
  expect(await prisma.periodGrant.count()).toBe(1);
  expect(await prisma.periodGrant.findFirst()).toMatchObject({ orderId: null, allocationId: null,
    deviceLimit: 3, endAt: profile.expiresAt });
  expect(await prisma.subscription.findFirst()).toMatchObject({ adoptedSquads: profile.squads });
  expect(await prisma.order.count()).toBe(0);
  expect(await prisma.paymentTransaction.count()).toBe(0);
  expect(await prisma.auditLog.findFirst({ where: { action: "subscription.panel_profile_adopted" } })).toMatchObject({
    actorId: null, data: { actor: "SYSTEM", policyCommandId: directory.policy.commandId, policyVersion: 1 },
  });
  await prisma.adminOperationalSettings.deleteMany();
  const restart = async () => {
    const worker = createFulfillmentWorker({ panel, internalSquadUuids: [squad], leaseMs: 5000,
      log: { warn() {}, info() {}, error() {} } });
    await worker.tick();
  };
  panel.readBack.mockRejectedValueOnce(new RemnawaveError("unavailable", 503, "Offline"));
  await restart();
  expect((await jobFor()).status).toBe("RETRY_WAIT");
  profile.marker = "Updated notes";
  await due();
  await restart();
  expect(await jobFor()).toMatchObject({ status: "CONFIRMED", writes: 0 });
  await due();
  await restart();
  expect(await subscriptionLink(user.id, panel)).toEqual({ subscriptionUrl: secret });
  expect(await subscriptionDevices(user.id, panel)).toMatchObject({ total: 0, limit: 3 });
  expect(mutations()).toEqual([0, 0, 0, 0, 0, 0, 0]);
  expect(await prisma.periodGrant.count()).toBe(1);
  const paid = await (await booking(5)).capture();
  expect(paid.startAt).toEqual(profile.expiresAt);
  await restart();
  expect(mutations()).toEqual([0, 0, 0, 0, 0, 0, 0]);
  // Cross the imported period boundary in the existing projection.
  await subscriptionTransaction(async db => projectAssignment(db, (await lockSubscription(db, user.id))!,
    paid.startAt, "PERIOD_BOUNDARY", true));
  expect((await prisma.desiredAssignment.findFirstOrThrow({ orderBy: { revision: "desc" } }))).toMatchObject({
    grantId: paid.id, internalSquads: profile.squads, deviceLimit: profile.deviceLimit });
  expect(paid.deviceLimit).toBe(5);
});

it.each(["duplicate", "email conflict", "no telegram", "incomplete", "no provenance", "unavailable", "incompatible",
  "expired", "disabled", "unknown squad", "empty squads", "null limit", "zero limit", "invalid date", "no creation date",
  "policy off", "policy revoked", "identity drift", "stale lease", "stale contract", "new generation", "paid",
  "dispatch", "binding", "held"] as const)("keeps unsafe legacy evidence unbound: %s", async mode => {
  const directory = legacyDirectory();
  const { panel, profile, state, mutations } = directory;
  const scan = await directory.prepare(prisma, user.id);
  switch (mode) {
    case "duplicate": state.duplicate = true; break;
    case "email conflict": profile.email = "somebody@example.invalid"; break;
    case "no telegram": await prisma.authIdentity.updateMany({ data: { verifiedAt: null } }); break;
    case "incomplete": state.complete = false; break;
    case "no provenance": state.provenance = false; break;
    case "unavailable": panel.readBack.mockRejectedValueOnce(new Error("Offline")); break;
    case "incompatible": state.version = "3.4.10"; break;
    case "expired": profile.expiresAt = new Date(0); break;
    case "disabled": profile.status = "DISABLED"; break;
    case "unknown squad": profile.squads = [secondSquad]; break;
    case "empty squads": profile.squads = []; break;
    case "null limit": profile.deviceLimit = null; break;
    case "zero limit": profile.deviceLimit = 0; break;
    case "invalid date": profile.expiresAt = new Date(NaN); break;
    case "no creation date": delete profile.createdAt; break;
    case "policy off": await prisma.adminOperationalSettings.deleteMany(); break;
  }
  await advancePanelInventory(panel);
  if (mode === "policy revoked") await prisma.adminOperationalSettings.deleteMany();
  panel.readBack.mockImplementation(async () => {
    if (mode === "identity drift") await prisma.authIdentity.updateMany({ data: { verifiedAt: null } });
    if (mode === "stale lease") await prisma.panelInventoryFinding.updateMany({ data: { adoptionLeaseUntil: new Date(0) } });
    if (mode === "stale contract") state.ready = false;
    if (mode === "new generation") profile.createdAt = new Date();
    if (mode === "paid") await (await booking()).capture();
    if (["dispatch", "binding", "held"].includes(mode)) {
      const sub = await prisma.subscription.create({ data: { userId: user.id } });
      if (mode === "held") await placeStaffHold(user.id, admin.id, "review", "ADMIN", "test");
      else await prisma.panelBinding.create({ data: { subscriptionId: sub.id, panelInstance: panel.instance, origin: panel.origin,
        username: "prior", marker: "existing", createDispatched: mode === "dispatch", remoteUserId: mode === "binding" ? 999n : null } });
    }
    return profile;
  });
  await advancePanelAdoption(panel);
  expect(await prisma.panelInventoryFinding.findFirst({ where: { inventoryId: scan.id, adoptionState: "ADOPTED" } })).toBeNull();
  expect(await prisma.panelBinding.count({ where: { legacyCreatedAt: { not: null } } })).toBe(0);
  expect(await prisma.periodGrant.count()).toBe(mode === "paid" ? 1 : 0);
  expect(mutations()).toEqual([0, 0, 0, 0, 0, 0, 0]);
});

it.each(["recreated", "username", "telegram", "email", "local identity", "missing", "origin", "instance"] as const)(
  "rejects legacy takeover on links, devices and reconciliation: %s", async mode => {
    const directory = legacyDirectory();
    const { panel, fixture: remote, profile } = directory;
    await directory.prepare(prisma, user.id);
    await advancePanelInventory(panel);
    await advancePanelAdoption(panel);
    await processRevision((await claimRevision("verify", 5000))!, panel);
    expect((await jobFor()).status).toBe("CONFIRMED");
    if (mode === "recreated") profile.createdAt = new Date();
    if (mode === "username") profile.username = "replacement";
    if (mode === "telegram") profile.telegramId = subject + 1;
    if (mode === "email") profile.email = "conflict@example.invalid";
    if (mode === "local identity") await prisma.authIdentity.updateMany({ data: { verifiedAt: null } });
    if (mode === "missing") remote.change(null);
    if (mode === "origin") panel.origin = "https://other.invalid";
    if (mode === "instance") panel.instance = "staging-other";
    await expect(subscriptionLink(user.id, panel)).rejects.toThrow();
    await expect(subscriptionDevices(user.id, panel)).rejects.toThrow();
    await due();
    await processRevision((await claimRevision("verify-again", 5000))!, panel);
    expect((await jobFor()).status).toBe("NEEDS_REVIEW");
    expect(directory.mutations()).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

it("limits legacy policy to OWNER commands and serializes revocation against an in-flight import", async () => {
  const directory = legacyDirectory();
  const { panel, policy } = directory;
  const app = await buildAdminApp({ panel: { getMetadata: async () => ({ version: "3.4.11" }) },
    assignmentPanel: panel, logger: false });
  try {
    const owner = await createEnrolledAdmin("legacy-owner@example.org", "OWNER");
    const api = as(app, owner.sessionToken);
    const operation = "settings.legacy_adoption";
    const enable = { enabled: true, instance: panel.instance, origin: panel.origin, squads: squad };
    expect((await api.get("/api/operations/settings")).json().legacyAdoption).toBeFalsy();
    for (const role of ["ADMIN", "SUPPORT"] as const) {
      const staff = await createEnrolledAdmin(role.toLowerCase() + "@example.org", role);
      expect((await as(app, staff.sessionToken).command(operation, "default", 0, enable)).statusCode).toBe(403);
    }
    const unconfirmed = await app.inject({ method: "POST", url: "/api/commands/" + operation + "/default",
      cookies: { vpn_admin: owner.sessionToken }, headers: { origin: env.ADMIN_ORIGIN, "idempotency-key": randomUUID() },
      payload: { expectedVersion: 0, reason: "Fixture approval", command: enable } });
    expect(unconfirmed.json().error.code).toBe("STEP_UP_REQUIRED");
    expect((await api.command(operation, "default", 0, { ...enable, origin: "https://wrong.invalid" })).statusCode).toBe(409);
    const key = randomUUID();
    const result = await api.command(operation, "default", 0, enable, { key });
    expect(result.statusCode).toBe(200);
    const commandId = result.json().commandId;
    expect((await api.command(operation, "default", 0, enable, { key })).json().commandId).toBe(commandId);
    expect((await api.command(operation, "default", 0, enable)).json().error.code).toBe("VERSION_CONFLICT");
    expect(await prisma.auditLog.count({ where: { action: operation, actorId: owner.userId, commandId } })).toBe(1);
    policy.commandId = commandId;
    await prisma.authIdentity.create({ data: { userId: user.id, provider: "TELEGRAM", providerId: String(subject), verifiedAt: new Date() } });
    await prisma.panelInventory.create({ data: { panelOrigin: policy.origin, panelInstance: policy.instance } });
    await advancePanelInventory(panel);
    let revoked = false;
    panel.readBack.mockImplementationOnce(async () => {
      const cancel = await api.command(operation, "default", 1, { enabled: false });
      revoked = cancel.statusCode === 200;
      return directory.profile;
    });
    await advancePanelAdoption(panel);
    expect(revoked).toBe(true);
    expect(await prisma.panelInventoryFinding.findFirst()).toMatchObject({ adoptionState: "REVIEW" });
    expect(await prisma.periodGrant.count()).toBe(0);
    expect(await prisma.panelBinding.count()).toBe(0);
  } finally { await app.close(); }
});

it("uses the same legacy binding for an independent paid renewal after the imported grant", async () => {
  const directory = legacyDirectory();
  const { panel, profile } = directory;
  await directory.prepare(prisma, user.id);
  profile.expiresAt = new Date(+(await dbNow(prisma)) + 4000);
  profile.email = user.email;
  await advancePanelInventory(panel);
  await advancePanelAdoption(panel);
  await processRevision((await claimRevision("initial", 5000))!, panel);
  expect((await jobFor()).status).toBe("CONFIRMED");
  expect(directory.mutations()).toEqual([0, 0, 0, 0, 0, 0, 0]);
  const paid = await (await booking(5)).capture();
  expect(paid.startAt).toEqual(profile.expiresAt);
  await new Promise(resolve => setTimeout(resolve, Math.max(0, +paid.startAt - +(new Date())) + 50));
  await refreshDueAssignments();
  await processRevision((await claimRevision("purchased", 5000))!, panel);
  expect((await jobFor()).status).toBe("CONFIRMED");
  expect(panel.createUser).not.toHaveBeenCalled();
  expect(panel.updateAbsoluteProfile).toHaveBeenCalledExactlyOnceWith(901, {
    expiresAt: paid.endAt, deviceLimit: 3, squads: profile.squads }, false);
  expect(paid.deviceLimit).toBe(5);
  expect(await prisma.paymentCase.count({ where: { kind: "COMMERCIAL_DEVICE_CONFLICT", objectKey: "grant:" + paid.id,
    status: "OPEN" } })).toBe(1);
  expect(await prisma.periodGrant.count()).toBe(2);
  expect(await prisma.paymentTransaction.count()).toBe(1);
});

it("imports one observed legacy extension without contact writes and rejects settings drift", async () => {
  const directory = legacyDirectory();
  const { panel, profile } = directory;
  await directory.prepare(prisma, user.id);
  await advancePanelInventory(panel);
  await advancePanelAdoption(panel);
  await processRevision((await claimRevision("first", 5000))!, panel);
  profile.expiresAt = new Date(+profile.expiresAt + 86400000);
  for (const owner of ["extension", "restart"]) {
    await due();
    await processRevision((await claimRevision(owner, 5000))!, panel);
    expect((await jobFor()).status).toBe("CONFIRMED");
    expect(await prisma.periodGrant.count()).toBe(2);
  }
  expect(await prisma.periodGrant.findFirst({ where: { serial: 2 } })).toMatchObject({ endAt: profile.expiresAt });
  expect(await prisma.order.count()).toBe(0);
  profile.deviceLimit = 7;
  await due();
  await processRevision((await claimRevision("drift", 5000))!, panel);
  expect((await jobFor()).status).toBe("NEEDS_REVIEW");
  expect(directory.mutations()).toEqual([0, 0, 0, 0, 0, 0, 0]);
});

it.each([true, false])("checks the original legacy generation before explicit rotation, replaced=%s", async replaced => {
  const directory = legacyDirectory();
  const { panel, profile } = directory;
  await directory.prepare(prisma, user.id);
  await advancePanelInventory(panel);
  await advancePanelAdoption(panel);
  await processRevision((await claimRevision("confirmed", 5000))!, panel);
  expect(directory.mutations()).toEqual([0, 0, 0, 0, 0, 0, 0]);
  await prisma.$transaction(db => enqueuePanelAccess(db, user.id, randomUUID(), { kind: "ROTATE" }, true, panel));
  profile.marker = "a normal note";
  if (replaced) profile.createdAt = new Date();
  await processPanelAccess(panel);
  expect(panel.accessWrites.rotate).toHaveBeenCalledTimes(replaced ? 0 : 1);
  expect((await prisma.panelAccessAction.findFirstOrThrow()).status).toBe(replaced ? "CANCELED" : "DISPATCHED");
});

it("adopts independent customers one per routine tick and reconciles both without writes", async () => {
  const { panel, mutations, ids, policy } = await independentCustomers(prisma, user.id);
  const worker = () => createFulfillmentWorker({ panel, internalSquadUuids: [squad], leaseMs: 5000,
    log: { warn() {}, info() {}, error() {} } });
  await worker().tick();
  expect(await prisma.periodGrant.count()).toBe(1);
  expect(await prisma.panelInventoryFinding.count({ where: { adoptionState: "QUEUED" } })).toBe(1);
  await worker().tick();
  expect(await prisma.periodGrant.count()).toBe(2);
  await worker().tick();
  await prisma.fulfillmentJob.updateMany({ data: { nextAttemptAt: new Date(0) } });
  await worker().tick();
  expect(await prisma.subscription.findMany({ select: { userId: true } })).toEqual(
    expect.arrayContaining(ids.map(userId => ({ userId }))));
  expect(await prisma.panelBinding.count()).toBe(2);
  expect(await prisma.periodGrant.count()).toBe(2);
  expect(await prisma.fulfillmentJob.count({ where: { status: "CONFIRMED", writes: 0 } })).toBe(2);
  const logs = await prisma.auditLog.findMany({ where: { action: "subscription.panel_profile_adopted" } });
  expect(logs).toHaveLength(2);
  for (const log of logs) expect(log).toMatchObject({ actorId: null, data: { actor: "SYSTEM", policyCommandId: policy.commandId } });
  expect(await prisma.order.count()).toBe(0);
  expect(await prisma.paymentTransaction.count()).toBe(0);
  expect(panel.readUsersPage).toHaveBeenCalledTimes(1);
  expect(mutations()).toEqual([0, 0, 0, 0, 0, 0, 0]);
});

it.each(["same page", "next page", "failed page"] as const)("isolates ambiguous customers: %s", async mode => {
  const { panel, rows, scan, ids, mutations } = await independentCustomers(prisma, user.id, 4);
  if (mode !== "same page") {
    while (rows.length < 50) rows.push({ ...rows[0]!, id: 901 - rows.length, telegramId: null });
  }
  rows.push({ ...rows[2]!, id: 800, username: "duplicate" });
  await advancePanelInventory(panel);
  if (mode !== "same page") {
    expect(await advancePanelAdoption(panel)).toBe(0);
    expect(await prisma.panelInventoryFinding.count({ where: { adoptionState: "QUEUED" } })).toBe(0);
    await prisma.panelInventory.update({ where: { id: scan.id }, data: { dueAt: new Date(0) } });
    if (mode === "failed page") rows.pop();
    await advancePanelInventory(panel);
  }
  if (mode === "failed page") {
    expect(await prisma.panelInventory.findUnique({ where: { id: scan.id } })).toMatchObject({ status: "FAILED" });
    expect(await advancePanelAdoption(panel)).toBe(0);
    expect(panel.findUsersByContact).not.toHaveBeenCalled();
    return;
  }
  expect(await prisma.panelInventoryFinding.count({ where: {
    userId: ids[2]!, code: "PANEL_CONTACT_AMBIGUOUS", adoptionState: null,
  } })).toBe(2);
  expect(await prisma.panelInventoryFinding.count({ where: { adoptionState: "QUEUED" } })).toBe(3);
  for (let i = 0; i < 3; i++) expect(await advancePanelAdoption(panel)).toBe(1);
  expect(await advancePanelAdoption(panel)).toBe(0);
  const imported = await prisma.subscription.findMany({ select: { userId: true } });
  expect(imported.map(row => row.userId).sort()).toEqual([ids[0], ids[1], ids[3]].sort());
  expect(mutations()).toEqual([0, 0, 0, 0, 0, 0, 0]);
});

it("never bulk imports strangers or cross-owner matches from a full inventory page", async () => {
  const { panel, rows } = await independentCustomers(prisma, user.id);
  rows[1]!.email = user.email;
  rows.shift();
  while (rows.length < 50) rows.push({ ...rows[0]!, id: 900 - rows.length, email: null, telegramId: subject + 100 + rows.length });
  const before = await prisma.user.count();
  await advancePanelInventory(panel);
  expect(await prisma.panelInventoryFinding.count({ where: { userId: null, code: "PANEL_CONTACT_AMBIGUOUS" } })).toBe(1);
  expect(await prisma.panelInventoryFinding.count({ where: { code: "UNBOUND_PANEL_USER" } })).toBe(49);
  expect(await advancePanelAdoption(panel)).toBe(0);
  expect(panel.findUsersByContact).not.toHaveBeenCalled();
  expect(await prisma.user.count()).toBe(before);
  expect(await prisma.periodGrant.count()).toBe(0);
});

it.each(["revoked", "replaced", "expired waiting", "expired reading", "newer scan"] as const)(
  "revalidates each pending customer after partial adoption: %s", async mode => {
    const { panel, policy, scan, rows, mutations } = await independentCustomers(prisma, user.id);
    await advancePanelInventory(panel);
    await advancePanelAdoption(panel);
    const first = await prisma.panelBinding.findFirstOrThrow();
    const expire = () => prisma.panelInventory.update({ where: { id: scan.id },
      data: { finishedAt: new Date(Date.now() - 30 * 60_000) } });
    if (mode === "expired waiting") await expire();
    if (mode === "revoked") await prisma.adminOperationalSettings.deleteMany();
    if (mode === "replaced") await prisma.adminOperationalSettings.update({ where: { id: "default" },
      data: { version: 2, legacyAdoption: { ...policy, version: 2, commandId: randomUUID() } } });
    if (mode === "expired reading" || mode === "newer scan") panel.readBack.mockImplementationOnce(async id => {
      if (mode === "expired reading") await expire();
      else {
        await prisma.panelInventory.create({ data: { panelInstance: panel.instance, panelOrigin: panel.origin } });
        await advancePanelInventory(panel);
      }
      return rows.find(row => row.id === id)!;
    });
    expect(await advancePanelAdoption(panel)).toBe(1);
    expect(panel.readBack).toHaveBeenCalledTimes(mode === "expired reading" || mode === "newer scan" ? 2 : 1);
    expect(await prisma.panelInventoryFinding.count({ where: { inventoryId: scan.id, adoptionState: "REVIEW" } })).toBe(1);
    expect(await prisma.panelBinding.findMany()).toEqual([first]);
    expect(await prisma.periodGrant.count()).toBe(1);
    if (mode === "newer scan") {
      expect(await advancePanelAdoption(panel)).toBe(1);
      expect(await advancePanelAdoption(panel)).toBe(0);
      expect(await prisma.panelBinding.count()).toBe(2);
      expect(await prisma.periodGrant.count()).toBe(2);
      expect(await prisma.paymentTransaction.count()).toBe(0);
    }
    expect(mutations()).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

it("isolates a failed read and a concurrent paid grant while another customer succeeds", async () => {
  const { panel, rows, mutations } = await independentCustomers(prisma, user.id, 3);
  await advancePanelInventory(panel);
  panel.readBack.mockImplementation(async id => {
    if (id === 901) await (await booking()).capture();
    if (id === 900) throw new Error("Offline");
    return rows.find(row => row.id === id)!;
  });
  for (let i = 0; i < 3; i++) expect(await advancePanelAdoption(panel)).toBe(1);
  expect(await prisma.panelInventoryFinding.count({ where: { adoptionState: "REVIEW" } })).toBe(2);
  expect(await prisma.panelBinding.findMany()).toMatchObject([{ remoteUserId: 899n }]);
  expect(await prisma.periodGrant.count()).toBe(2);
  expect(await prisma.periodGrant.count({ where: { orderId: { not: null } } })).toBe(1);
  expect(await prisma.paymentTransaction.count()).toBe(1);
  expect(mutations()).toEqual([0, 0, 0, 0, 0, 0, 0]);
});

it("skips customers imported from the previous scan between pages of the next inventory", async () => {
  const { panel, scan, rows, mutations } = await independentCustomers(prisma, user.id);
  await advancePanelInventory(panel);
  while (rows.length < 51) rows.push({ ...rows[0]!, id: 901 - rows.length, telegramId: null });
  const next = await prisma.panelInventory.create({ data: { panelInstance: panel.instance, panelOrigin: panel.origin } });
  await advancePanelInventory(panel);
  expect(await advancePanelAdoption(panel)).toBe(1);
  const first = await prisma.panelInventoryFinding.findFirstOrThrow({ where: { inventoryId: scan.id, adoptionState: "ADOPTED" } });
  await prisma.panelInventory.update({ where: { id: next.id }, data: { dueAt: new Date(0) } });
  await advancePanelInventory(panel);
  const queued = await prisma.panelInventoryFinding.findMany({ where: { inventoryId: next.id, adoptionState: "QUEUED" } });
  expect(queued).toHaveLength(1);
  expect(queued[0]!.userId).not.toBe(first.userId);
  expect(await advancePanelAdoption(panel)).toBe(1);
  expect(await prisma.panelInventoryFinding.count({ where: { inventoryId: scan.id, adoptionState: "REVIEW" } })).toBe(1);
  expect(await advancePanelAdoption(panel)).toBe(1);
  expect(await advancePanelAdoption(panel)).toBe(0);
  expect(await prisma.periodGrant.count()).toBe(2);
  expect(panel.readBack).toHaveBeenCalledTimes(2);
  expect(mutations()).toEqual([0, 0, 0, 0, 0, 0, 0]);
});

it.each([0, 1])("projects unlimited only across continuous coverage, gap %i ms", async gap => {
  const now = await dbNow(prisma);
  const finite = new Date(+now + 3600000);
  const end = new Date("2100-01-01T00:00:00Z");
  const sub = await prisma.subscription.create({ data: { userId: user.id } });
  const grant = { subscriptionId: sub.id, deviceLimit: 2, createdAt: now, calendarVersion: 1 };
  await prisma.periodGrant.createMany({ data: [
    { ...grant, startAt: now, endAt: finite, serial: 1, adminCommandId: randomUUID() },
    { ...grant, startAt: new Date(+finite + gap), endAt: end, serial: 2, adminCommandId: randomUUID() },
  ] });
  const expected = { termType: gap ? "FINITE" : "UNLIMITED", coverageEndsAt: (gap ? finite : end).toISOString() };
  expect((await subscriptionOverview(user.id)).subscription).toMatchObject({ ...expected, delivery: { status: "WAITING" } });
  expect(await renewalBlock(prisma, user.id, now)).toBe(gap ? "TAIL" : "UNLIMITED");
  expect(await currentEnd(prisma, user.id, finite)).toEqual(gap ? null : end);
  expect(await currentEnd(prisma, user.id, end)).toBeNull();
  await placeStaffHold(user.id, admin.id, "review", "ADMIN", "test");
  expect((await subscriptionOverview(user.id)).subscription).toMatchObject({ ...expected, rightStatus: "HELD" });
});

it("imports mixed finite and unlimited Legacy profiles once with the original dates and no writes", async () => {
  const { panel, rows, ids, mutations } = await independentCustomers(prisma, user.id, 3);
  rows[1]!.expiresAt = new Date("2099-01-01T00:00:00.000Z");
  rows[2]!.expiresAt = new Date("2101-09-12T18:03:02.111Z");
  await advancePanelInventory(panel);
  for (const id of ids) expect(await advancePanelAdoption(panel), id).toBe(1);
  for (const phase of ["first", "restart"]) {
    await prisma.fulfillmentJob.updateMany({ data: { nextAttemptAt: new Date(0) } });
    for (const id of ids) await processRevision((await claimRevision(phase + id, 5000))!, panel);
  }
  for (const [index, id] of ids.entries()) {
    const remote = rows[index]!;
    expect((await subscriptionOverview(id, panel)).subscription).toMatchObject({
      termType: index ? "UNLIMITED" : "FINITE", coverageEndsAt: remote.expiresAt.toISOString(),
      delivery: { status: "READY" }, currentPeriod: { deviceLimit: remote.deviceLimit },
    });
    expect(await prisma.subscription.findUnique({ where: { userId: id }, include: { panelBinding: true } }))
      .toMatchObject({ adoptedSquads: remote.squads, panelBinding: { username: remote.username, remoteUserId: BigInt(remote.id) } });
  }
  const list = () => prisma.$transaction(async db =>
    subscriptionRegistry(db, await dbNow(db), panel, { limit: 25 }, () => null));
  expect((await list()).items.filter(r => r.delivery === "READY")).toHaveLength(3);
  await prisma.authIdentity.updateMany({ where: { userId: user.id, provider: "TELEGRAM" }, data: { verifiedAt: null } });
  expect((await list()).items.filter(r => r.delivery === "READY")).toHaveLength(2);
  expect((await subscriptionOverview(user.id, panel)).subscription?.delivery.status).toBe("WAITING");
  expect(await prisma.periodGrant.count()).toBe(3);
  expect(await prisma.paymentTransaction.count()).toBe(0);
  expect(mutations()).toEqual([0, 0, 0, 0, 0, 0, 0]);
});

it("changes an existing paid term to unlimited and back with version, replay and paid floor", async () => {
  const paid = await (await booking()).capture();
  await tick();
  const operator = await createEnrolledAdmin("term-admin@example.invalid", "ADMIN");
  const panel = { ...fixture.panel, accessWrites: { assertSupported: vi.fn(), rotate: vi.fn(), unlink: vi.fn(), readRotation: vi.fn() } };
  const app = await buildAdminApp({ panel: { getMetadata: async () => ({ version: "3.4.11" }) }, assignmentPanel: panel, logger: false });
  const client = as(app, operator.sessionToken);
  const change = (revision: number, kind: string, expiresAt: string, key = randomUUID()) =>
    client.command("subscription.change", user.id, revision, { kind, expiresAt }, { key });
  try {
    const first = "2099-01-01T00:00:00.000Z";
    const key = randomUUID();
    const result = await change(1, "EXTEND", first, key);
    expect(result.statusCode, result.body).toBe(200);
    expect((await change(1, "EXTEND", first, key)).json().commandId).toBe(result.json().commandId);
    expect((await change(1, "EXTEND", first)).json().error.code).toBe("VERSION_CONFLICT");
    expect((await subscriptionOverview(user.id)).subscription?.termType).toBe("UNLIMITED");
    const allocation = await prisma.orderAllocation.findUniqueOrThrow({ where: { orderId: paid.orderId! } });
    expect(await allocateCapture(allocation.captureId)).toEqual({ status: "ALLOCATED", grant: paid });
    expect((await change(2, "EXTEND", "2100-02-01T00:00:00.000Z")).statusCode).toBe(200);
    await processRevision((await claimRevision("unlimited", 5000))!, panel);
    expect(fixture.current?.expiresAt).toEqual(new Date("2100-02-01Z"));
    expect((await change(3, "SHORTEN", new Date(+paid.endAt - 1).toISOString())).json().error.code).toBe("PAID_TERM_PROTECTED");
    expect((await change(3, "SHORTEN", paid.endAt.toISOString())).statusCode).toBe(200);
    await processRevision((await claimRevision("finite", 5000))!, panel);
    expect(fixture.current).toMatchObject({ expiresAt: paid.endAt, deviceLimit: paid.deviceLimit });
    expect((await subscriptionOverview(user.id)).subscription?.termType).toBe("FINITE");
    expect(await prisma.periodGrant.findUnique({ where: { id: paid.id } })).toEqual(paid);
    expect(await prisma.periodGrant.count()).toBe(3);
    expect(await prisma.auditLog.count({ where: { action: "subscription.change" } })).toBe(3);
  } finally { await app.close(); }
});

async function initialCase(manual: boolean) {
  if (manual) await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: null } });
  const panel = initialPanel(fixture, squad);
  const owner = await createEnrolledAdmin("initial@example.invalid", "OWNER");
  const app = await buildAdminApp({ panel: { getMetadata: async () => ({ version: "3.4.11" }) }, assignmentPanel: panel, logger: false });
  const client = as(app, owner.sessionToken);
  const detail = () => client.get("/api/users/" + user.id);
  const offer = (await detail()).json().initialOffer;
  const data = manual ? { term: "UNLIMITED", expiresAt: offer?.preset, deviceLimit: 4, manual }
    : { term: "FINITE", durationMonths: 3, deviceLimit: 4, manual };
  const issue = (key = randomUUID()) => client.command("subscription.initial", user.id, offer.version, data, { key });
  return { app, client, detail, owner, offer, data, issue, panel };
}

it.each([false, true])("OWNER initial grant, exact scope, atomic replay and recovery manual=%s", async manual => {
  const { app, client, detail, offer, data, issue, panel } = await initialCase(manual);
  try {
    expect(offer).toMatchObject({ manual });
    const operation = "subscription.initial";
    const attempt = (cmd: object, reason = "Initial subscription verified") =>
      client.command(operation, user.id, offer.version, cmd, { reason });
    expect((await attempt({ ...data, manual: !manual })).statusCode).toBe(409);
    expect((await attempt(data, ".....")).statusCode).toBe(400);
    expect((await client.command(operation, user.id, offer.version, data, { expired: true })).statusCode).toBe(403);
    for (const role of ["ADMIN", "SUPPORT"] as const) {
      const other = as(app, (await createEnrolledAdmin(role.toLowerCase()+"@example.invalid", role)).sessionToken);
      expect((await other.get("/api/users/" + user.id)).json().initialOffer).toBeUndefined();
      expect((await other.command(operation, user.id, offer.version, data)).statusCode).toBe(403);
    }
    expect((await as(app, "no-admin-session").post("/api/commands/subscription.initial/" + user.id, {})).statusCode).toBe(401);
    const keys = [randomUUID(), randomUUID()];
    const results = await Promise.all(keys.map(key => issue(key)));
    expect(results.map(r => r.statusCode).sort(), results.map(r => r.body).join()).toEqual([200, 409]);
    const winner = results.findIndex(r => r.statusCode === 200);
    const receipt = results[winner]!.json();
    expect(receipt.result.status).toBe("WAITING_EXTERNAL");
    expect((await issue(keys[winner])).json()).toEqual(receipt);
    expect((await detail()).json().initialOffer).toBeUndefined();
    const grant = await prisma.periodGrant.findFirstOrThrow();
    expect(grant).toMatchObject({ adminCommandId: receipt.commandId, deviceLimit: 4, orderId: null,
      initialAuthority: { manual } });
    expect(await prisma.auditLog.count({ where: { action: operation } })).toBe(1);
    expect(await prisma.fulfillmentJob.count()).toBe(1);
    expect(await prisma.order.count() + await prisma.payment.count() + await prisma.paymentTransaction.count()).toBe(0);
    expect(fixture.panel.createUser).not.toHaveBeenCalled();
    if (manual) {
      const create = fixture.panel.createUser.getMockImplementation()!;
      fixture.panel.createUser.mockImplementationOnce(async (...args) => {
        await create(...args);
        throw new RemnawaveError("unavailable", null, "Lost response");
      });
    }
    await processRevision((await claimRevision("issue", 5000))!, panel);
    if (manual) {
      expect((await jobFor()).status).toBe("VERIFY_PENDING");
      await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
      await prisma.fulfillmentJob.updateMany({ data: { nextAttemptAt: new Date(0) } });
      await processRevision((await claimRevision("restart", 5000))!, { ...panel, accessWrites: undefined });
    }
    expect(await jobFor()).toMatchObject({ status: "CONFIRMED", writes: 1 });
    expect(fixture.panel.createUser).toHaveBeenCalledTimes(1);
    expect(fixture.current).toMatchObject({ expiresAt: grant.endAt, deviceLimit: 4, squads: [squad] });
    expect(await prisma.periodGrant.count()).toBe(1);
    if (manual) expect(grant.endAt.toISOString()).toBe(offer.preset);
    else expect((await (await booking()).capture()).startAt).toEqual(grant.endAt);
  } finally { await app.close(); }
});

it.each(["identity", "revocation", "unknown", "unavailable", "compatibility", "revision", "found"])
("OWNER initial grant rejects stale or unsafe dispatch: %s", async mode => {
  const { app, issue, owner, panel } = await initialCase(true);
  try {
    expect((await issue()).statusCode).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).emailVerifiedAt).toBeNull();
    if (mode === "identity") await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
    if (mode === "revocation") await prisma.staffCredential.update({ where: { userId: owner.userId }, data: { deactivatedAt: new Date() } });
    if (mode === "unknown") panel.findUser = async () => null;
    if (mode === "unavailable") fixture.panel.findUser.mockRejectedValueOnce(new RemnawaveError("unavailable", null, "offline"));
    if (mode === "compatibility") panel.contractCurrent = () => false;
    if (mode === "found") fixture.change({ username: "legacy", id: 12, marker: null, status: "ACTIVE",
      expiresAt: new Date("2099-01-01Z"), squads: [squad], deviceLimit: 1 });
    const job = (await claimRevision("first", 5000))!;
    if (mode === "revision") await prisma.subscription.updateMany({ data: { revision: 2 } });
    await processRevision(job, panel);
    expect(fixture.panel.createUser).not.toHaveBeenCalled();
    expect(await prisma.panelBinding.count({ where: { createDispatched: true } })).toBe(0);
  } finally { await app.close(); }
});

it("OWNER initial grant validates explicit terms, eligibility and audit rollback", async () => {
  const { app, client, offer, issue, detail, panel, owner } = await initialCase(true);
  try {
    const date = (expiresAt: string, deviceLimit = 3) => client.command("subscription.initial", user.id, offer.version,
      { term: "FINITE", expiresAt, deviceLimit, manual: true });
    expect((await date("2099-01-01T00:00:00Z")).statusCode).toBe(409);
    expect((await date("2000-01-01T00:00:00Z")).statusCode).toBe(409);
    const direct = (command: object) => app.inject({ method: "POST", url: "/api/commands/subscription.initial/" + user.id,
      headers: { origin: env.ADMIN_ORIGIN, "idempotency-key": randomUUID() }, cookies: { vpn_admin: owner.sessionToken },
      payload: { expectedVersion: offer.version, reason: "Manual verification", command } });
    const draft = { term: "FINITE", expiresAt: "2089-01-01T00:00:00Z", deviceLimit: 1 };
    expect((await direct({ ...draft, manual: true, deviceLimit: 0 })).statusCode).toBe(400);
    expect((await direct(draft)).statusCode).toBe(400);
    expect((await direct({ ...draft, manual: true })).statusCode).toBe(403);
    expect((await client.command("subscription.initial", user.id, offer.version,
      { term: "FINITE", durationMonths: 1, deviceLimit: 1, manual: true }, { reason: "fixture audit insert failure" })).statusCode).toBe(500);
    expect(await prisma.adminCommand.count() + await prisma.subscription.count() + await prisma.periodGrant.count() +
      await prisma.desiredAssignment.count() + await prisma.fulfillmentJob.count()).toBe(0);
    const unavailable = async () => {
      expect((await detail()).json().initialOffer).toBeFalsy();
      expect((await issue()).statusCode).toBe(409);
    };
    panel.allowedSquads = [secondSquad];
    await unavailable();
    panel.allowedSquads = [squad];
    for (const data of [{ status: "BLOCKED" as const }, { status: "ACTIVE" as const, activationRequired: true }]) {
      await prisma.user.update({ where: { id: user.id }, data });
      await unavailable();
    }
    await prisma.user.update({ where: { id: user.id }, data: { activationRequired: false } });
    expect((await issue()).json().error.code).toBe("VERSION_CONFLICT");
    const subscription = await prisma.subscription.create({ data: { userId: user.id } });
    await unavailable();
    await prisma.subscription.update({ where: { id: subscription.id }, data: { legacyUnverified: true } });
    await unavailable();
  } finally { await app.close(); }
});

it("serializes initial unlimited grant against first checkout without touching a winning order", async () => {
  const { app, issue } = await initialCase(true);
  try {
    const plan = await prisma.plan.create({ data: { name: "Test", code: randomUUID(), deviceLimit: 3 } });
    const version = await publishPlanTerms(prisma, plan, { name: plan.name, deviceLimit: 3,
      amountMinor: 100, currency: "RUB", durationMonths: 1 }, await dbNow(prisma));
    const [result, purchase] = await Promise.all([issue(), checkout(user.id, randomUUID(), version.id)
      .then(() => "ordered").catch((e: unknown) => (e as { code: string }).code)]);
    const won = result.statusCode === 200;
    expect([result.statusCode, purchase]).toEqual(won ? [200, "SUBSCRIPTION_UNLIMITED"] : [409, "ordered"]);
    expect(await prisma.periodGrant.count()).toBe(won ? 1 : 0);
    expect(await prisma.order.count()).toBe(won ? 0 : 1);
  } finally { await app.close(); }
});

it("serializes automatic adoption and initial grant for the same verified customer", async () => {
  const directory = legacyDirectory();
  await directory.prepare(prisma, user.id);
  const { app, issue } = await initialCase(false);
  try {
    expect(await advancePanelInventory(directory.panel)).toBe(1);
    const [result, imported] = await Promise.all([issue(), advancePanelAdoption(directory.panel)]);
    expect(result.statusCode).toBe(409);
    expect(imported).toBe(1);
    expect(await prisma.periodGrant.count()).toBe(1);
    expect(await prisma.periodGrant.count({ where: { adminCommandId: { not: null } } })).toBe(0);
    expect(directory.mutations()).toEqual([0, 0, 0, 0, 0, 0, 0]);
  } finally { await app.close(); }
});

it.each([0, 1, 2])("standard initial grant requires complete identity absence, veto rows=%i", async count => {
  const { app, client, offer, panel } = await initialCase(false);
  try {
    const expiresAt = "2088-12-31T23:59:59.123Z";
    const result = await client.command("subscription.initial", user.id, offer.version,
      { term: "FINITE", expiresAt, deviceLimit: 5, manual: false });
    expect(result.statusCode).toBe(200);
    expect(result.json().result.expiresAt).toBe(expiresAt);
    fixture.panel.findUsersByContact.mockImplementationOnce(async (field, value) => ({
      users: Array.from({ length: count }, (_, i) => ({ id: 888+i, username: "other"+i,
        email: value, status: "EXPIRED" as const, expiresAt: new Date(0), marker: null, squads: [], deviceLimit: 2 })),
      total: count, ...(count && { evidence: { scope: "complete-exact-identity" as const, field, value,
        instance: panel.instance, origin: panel.origin } }),
    }));
    await processRevision((await claimRevision("first", 5000))!, panel);
    expect(fixture.panel.createUser).not.toHaveBeenCalled();
    expect((await jobFor()).status).toBe("NEEDS_REVIEW");
    expect(await prisma.periodGrant.count()).toBe(1);
  } finally { await app.close(); }
});

it("initial grant persists and projects under production mzt_admin grants without privileged SQL", async () => {
  // Reuse the disposable grants database that already permits mzt_admin connections.
  const { passkeyTestDatabase } = await import("../passkeys/passkey.integration-fixture");
  const { initialOffer, initialGrant } = await import("../admin/initial-grant");
  const { staff } = passkeyTestDatabase();
  const panel = initialPanel(fixture, squad);
  const rollback = new Error("end isolated transaction");
  try {
    await staff.$transaction(async db => {
      expect(await db.$queryRaw`SELECT current_user::text AS role`).toEqual([{ role: "mzt_admin" }]);
      const customer = await db.user.create({ data: { email: randomUUID()+"@example.invalid" } });
      const actor = await db.user.create({ data: { role: "OWNER" } });
      const offer = await initialOffer(db, customer.id, panel);
      const commandId = randomUUID();
      const receipt = await initialGrant(panel).run({
        db, targetId: customer.id, expectedVersion: offer!.version, reason: "Standalone role contract",
        now: await dbNow(db), commandId, transient: {}, actor: { role: "OWNER", userId: actor.id,
          email: null, username: "test", requiresTotp: true, enrolled: true, credentialVersion: 1, sessionId: randomUUID() },
      }, { term: "FINITE", manual: true, durationMonths: 1, deviceLimit: 2 });
      expect(receipt.status).toBe("WAITING_EXTERNAL");
      expect(await db.periodGrant.findUnique({ where: { adminCommandId: commandId } })).toMatchObject({ serial: 1 });
      const registry = await subscriptionRegistry(db, await dbNow(db), panel, { limit: 1, userId: customer.id }, () => null);
      expect(registry.items).toMatchObject([{ right: "ACTIVE", delivery: "WAITING", deviceLimit: 2 }]);
      const { scheduleRevisionVerification } = await import("./revision.queue");
      expect(await scheduleRevisionVerification(db, customer.id, 1)).toMatchObject({ status: "VERIFY_PENDING", revision: 1 });
      throw rollback;
    });
  } catch (error) { if (error !== rollback) throw error; }
  finally { await staff.$disconnect(); }
});

it("projects the same local delivery evidence in registry, admin detail and owner API without panel reads", async () => {
  await (await booking()).capture();
  await tick();
  const panel = fixture.panel;
  const before = [panel.findUser.mock.calls.length, panel.readBack.mock.calls.length];
  const actor = await createEnrolledAdmin("registry@example.invalid");
  const adminApp = await buildAdminApp({ panel: { getMetadata: async () => ({ version: "3.4.11" }) }, assignmentPanel: panel, logger: false });
  const api = as(adminApp, actor.sessionToken);
  const app = await buildApp({ panel });
  const { accessToken } = await createSession(user, {});
  const b = await binding();
  const job = await jobFor();
  async function verify(status: string) {
    const own = await app.inject({ url: "/api/me/subscription", cookies: { vpn_at: accessToken } });
    expect(own.statusCode, own.body).toBe(200);
    const sub = own.json().subscription;
    expect(sub.delivery.status).toBe(status);
    const detail = (await api.get("/api/users/" + user.id)).json();
    const list = (await api.get("/api/subscriptions?userId=" + user.id)).json();
    expect(detail.coverage.delivery).toBe(status);
    expect(list.items[0]).toMatchObject({ right: sub.rightStatus, delivery: status,
      observationFresh: sub.delivery.observationFresh, deviceLimit: sub.currentPeriod?.deviceLimit ?? null });
    expect(list.counts.REVIEW).toBe(Number(status === "REVIEW"));
  }
  try {
    await verify("READY");
    expect((await subscriptionOverview(user.id)).subscription?.delivery.status).toBe("WAITING");
    const original = { instance: panel.instance, origin: panel.origin, syncIntervalMs: (panel as AssignmentPanel).syncIntervalMs };
    for (const change of [{ instance: "other" }, { origin: "https://other.invalid" }, { syncIntervalMs: 1 }]) {
      Object.assign(panel, change);
      await verify("WAITING");
      Object.assign(panel, original);
    }
    for (const status of ["PENDING", "FAILED", "NEEDS_REVIEW", "CONFIRMED"] as const) {
      await prisma.fulfillmentJob.update({ where: { id: job.id }, data: { status } });
      await verify(status === "CONFIRMED" ? "READY" : status === "NEEDS_REVIEW" ? "REVIEW" : "WAITING");
    }
    // A new confirmed job alone cannot replace the binding's confirmation or the active grant.
    const previous = await prisma.desiredAssignment.findUniqueOrThrow({ where: { id: job.assignmentId! } });
    const revision = previous.revision + 1;
    const next = await prisma.periodGrant.create({ data: { subscriptionId: b.subscriptionId, serial: 2, deviceLimit: 5,
      startAt: previous.expiresAt!, endAt: new Date(+previous.expiresAt! + 86400000), createdAt: new Date(),
      calendarVersion: 1, adminCommandId: randomUUID() } });
    await prisma.subscription.update({ where: { id: b.subscriptionId }, data: { revision } });
    const desired = await prisma.desiredAssignment.create({ data: { ...previous, id: randomUUID(), revision, grantId: next.id } });
    await prisma.fulfillmentJob.create({ data: { assignmentId: desired.id, status: "CONFIRMED" } });
    await verify("WAITING");
    await prisma.panelBinding.update({ where: { subscriptionId: b.subscriptionId }, data: { confirmedRevision: revision } });
    await verify("WAITING");
    await placeStaffHold(user.id, admin.id, "registry", "ADMIN", "fixture");
    await verify("HELD");
    expect([panel.findUser.mock.calls.length, panel.readBack.mock.calls.length]).toEqual(before);
  } finally { await adminApp.close(); await app.close(); }
});

it.each(["verified","manual","lost","lost-revoked","lost-legacy","existing","race","denied","partial","duplicate","late","revoked","drift","stale","later","offline"])
("managed creation through the HTTP adapter: %s", async mode => {
  const { app, issue, client, owner, panel: scope } = await initialCase(mode === "manual");
  let armed = false;
  let writes = 0;
  let remote: Record<string, unknown> | undefined;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, "http://localhost");
    const send = (response: unknown, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(status === 404 ? { errorCode: "A063" } : { response }));
    };
    if (url.pathname.endsWith("/metadata")) return send({ version: "3.4.11" });
    if (url.pathname.endsWith("/internal-squads/")) return send({ internalSquads: [{ uuid: squad, name: "tests" }] });
    if (url.pathname.endsWith("/stream")) {
      if (armed && mode === "offline") return res.destroy();
      if (armed && mode === "denied") return send(null, 403);
      const other = { ...PANEL_USER, id: 123, email: url.searchParams.get("email") };
      const users = armed && mode === "duplicate" ? [other, { ...other, id: 124 }]
        : remote ? (mode === "late" ? [remote, other] : [remote]) : [];
      return send({ users, hasMore: armed && mode === "partial", nextCursor: null });
    }
    if (req.method === "GET") {
      if (armed && mode === "existing") return send(PANEL_USER);
      return remote ? send(remote) : send(null, 404);
    }
    writes++;
    if (req.method !== "POST" || url.pathname !== "/api/users/") return send(null, 405);
    let body = "";
    for await (const part of req) body += part;
    remote = { ...PANEL_USER, ...JSON.parse(body) as Record<string, unknown>, activeInternalSquads: PANEL_USER.activeInternalSquads };
    if (mode === "race") {
      remote.description = "foreign";
      return send(null, 409);
    }
    if (mode === "drift") remote.hwidDeviceLimit = 123;
    if (["lost","lost-revoked","lost-legacy"].includes(mode)) return res.destroy();
    send(remote);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No TCP listener");
    const baseUrl = "http://127.0.0.1:" + address.port;
    const transport = new RemnawaveClient({ baseUrl, token: "synthetic", strictErrors: true, readRetries: 0,
      installation: { instance: scope.instance, squads: [squad], bindingOrigin: scope.origin }, verifyRoute: async () => {} });
    expect(await transport.readiness!.check({ warn: vi.fn() })).toBe(true);
    const panel = assignmentPanel(transport, { instance: scope.instance, origin: scope.origin, linkOrigin: scope.origin,
      timeoutMs: 1000, allowedSquads: [squad], accessWrites: true, contactWrites: true });
    expect((await issue()).statusCode).toBe(200);
    const grant = await prisma.periodGrant.findFirstOrThrow();
    const run = async () => processRevision((await claimRevision("controlled", 15000))!, panel);
    await run();
    const job = await jobFor();
    expect(job).toMatchObject({ status: "NEEDS_REVIEW", lastError: "PANEL_LOOKUP_INCOMPLETE", writes: 0 });
    const offer = (await client.get("/api/jobs/" + job.id)).json().managedOffer;
    expect(offer.policy).toBe(mode === "manual" ? "NO_CONTACTS_V1" : "VISIBLE_CONTACTS_V1");
    const approve = (policy = offer.policy) => client.command("job.managed_create", job.id, offer.version, { policy });
    expect((await approve(mode === "manual" ? "VISIBLE_CONTACTS_V1" : "NO_CONTACTS_V1")).statusCode).toBe(409);
    if (mode === "verified") {
      const other = as(app, (await createEnrolledAdmin("operator@example.invalid", "ADMIN")).sessionToken);
      expect((await other.get("/api/jobs/" + job.id)).json().managedOffer).toBeUndefined();
      expect((await other.command("job.managed_create", job.id, offer.version, { policy: offer.policy })).statusCode).toBe(403);
      expect((await client.command("job.managed_create", job.id, offer.version, { policy: offer.policy }, { expired: true })).statusCode).toBe(403);
    }
    const result = await approve();
    expect(result.statusCode, result.body).toBe(200);
    const command = await prisma.adminCommand.findUniqueOrThrow({ where: { id: result.json().commandId } });
    expect(command.managedCredentialVersion).toBeGreaterThan(0);
    const proof = await prisma.adminConfirmation.findUniqueOrThrow({ where: { id: command.managedConfirmationId! } });
    expect(proof.fingerprint).toBe(command.fingerprint);
    expect(proof.consumedAt).not.toBeNull();
    if (mode === "stale") await client.command("job.requeue", job.id, "1", {});
    if (mode === "revoked") await prisma.staffCredential.update({ where: { userId: owner.userId }, data: { deactivatedAt: new Date() } });
    armed = true;
    await run();
    if (["lost","lost-revoked","lost-legacy","race"].includes(mode)) {
      expect((await jobFor()).status).toBe("VERIFY_PENDING");
      if (mode === "lost-revoked") await prisma.staffCredential.update({ where: { userId: owner.userId }, data: { deactivatedAt: new Date() } });
      if (mode === "lost-legacy") await prisma.adminCommand.update({ where: { id: command.id },
        data: { managedConfirmationId: null, managedCredentialVersion: null } });
      await due();
      await run();
    }
    const ok = ["verified","manual","lost","lost-revoked","lost-legacy","later"].includes(mode);
    expect(await jobFor()).toMatchObject({ id: job.id, status: ok ? "CONFIRMED" : mode === "offline" ? "RETRY_WAIT" : "NEEDS_REVIEW" });
    expect(writes).toBe(ok || ["late","race","drift"].includes(mode) ? 1 : 0);
    expect((await prisma.panelBinding.findFirstOrThrow()).remoteUserId).toBe(ok ? 7n : null);
    if (mode === "later") {
      remote!.email = "conflict@example.invalid";
      await due();
      await run();
      expect(await jobFor()).toMatchObject({ status: "NEEDS_REVIEW", lastError: "PANEL_CONTACT_CONFLICT" });
      expect(writes).toBe(1);
    }
    expect(await prisma.periodGrant.findMany()).toEqual([grant]);
    expect(await prisma.subscription.count()).toBe(1);
  } finally {
    server.close();
    await app.close();
  }
});

it.each(["email","telegram","both","manual","manual-expired","manual-expired-changed","missing","duplicate","conflict","changed","revoked","restart","retry","order","bound","concurrent","incomplete","known","inactive"] as const)(
  "adaptive discovery and positive-only adoption: %s", async mode => {
    const email = "existing@example.org";
    const subjectId = 317001;
    const { instance, origin } = fixture.panel;
    const policy = { mode: mode.startsWith("manual") ? "MANUAL" : "AUTO", interval: "manual", instance, origin,
      commandId: randomUUID(), version: 1, checked: true, since: new Date().toISOString() };
    await prisma.adminOperationalSettings.create({ data: { id: "default", legacyAdoption: policy } });
    const telegram = ["both","telegram","conflict"].includes(mode);
    if (mode !== "telegram")
      await prisma.user.update({ where: { id: user.id }, data: { email, emailVerifiedAt: new Date() } });
    else await prisma.user.update({ where: { id: user.id }, data: { email: null, emailVerifiedAt: null } });
    if (telegram) await prisma.authIdentity.create({ data: { userId: user.id, provider: "TELEGRAM",
      providerId: String(subjectId), verifiedAt: new Date() } });
    const profile = { ...PANEL_USER, status: mode === "inactive" ? "DISABLED" : "ACTIVE", id: 5001, username: "unchanged", email: mode === "telegram" ? null : email.toUpperCase(),
      telegramId: telegram ? subjectId : null, tag: null, description: null, createdAt: "2024-01-02T00:00:00Z",
      expireAt: mode === "both" ? "2100-01-01T00:00:00Z" : new Date(Date.now()+86400000).toISOString(),
      hwidDeviceLimit: mode === "email" ? null : mode === "both" ? 0 : 4,
      activeInternalSquads: mode === "email" ? [] : [secondSquad, randomUUID()].map(uuid => ({ uuid, name: "Other" })) };
    const methods: string[] = [];
    let offline = mode === "retry";
    const client = new RemnawaveClient({ baseUrl: origin, token: "test", readRetries: 0, fetchImpl: async (input, init) => {
      methods.push(init?.method ?? "GET");
      const url = new URL(String(input));
      if (offline) return new Response("", { status: 503 });
      if (url.pathname.endsWith("/metadata")) return Response.json({ response: { version: "3.4.11" } });
      if (url.searchParams.has("filters")) {
        const row = mode === "conflict" && url.searchParams.get("filters")!.includes("email") ? { ...profile, id: 9 } : profile;
        const users = mode === "missing" ? [] : mode === "duplicate" ? [row,{ ...row,id: 1 }] : [row];
        return Response.json({ response: { users, total: mode === "incomplete" ? 42 : users.length } });
      }
      if (mode === "revoked") await prisma.adminOperationalSettings.update({ where: { id: "default" },
        data: { legacyAdoption: { ...policy, mode: "OFF", commandId: randomUUID() } } });
      if (mode === "concurrent") await prisma.subscription.create({ data: { userId: user.id } });
      return Response.json({ response: mode === "changed" || mode === "manual-expired-changed" ? { ...profile, vlessUuid: randomUUID() } : profile });
    } });
    const panel = assignmentPanel(client, { instance, origin, linkOrigin: new URL(profile.subscriptionUrl).origin,
      timeoutMs: 200, allowedSquads: [squad], contactWrites: true });
    if (mode === "order") await booking();
    if (mode === "bound") {
      const other = await createUser();
      await prisma.subscription.create({ data: { userId: other.id, panelBinding: { create: { panelInstance: instance,
        origin, username: profile.username, marker: "managed", remoteUserId: BigInt(profile.id) } } } });
    }
    const run = await prisma.panelInventory.findFirstOrThrow({ where: { discoveryUserId: user.id } });
    if (mode === "restart") await prisma.panelInventory.update({ where: { id: run.id }, data: {
      status: "RUNNING", leaseId: randomUUID(), leaseUntil: new Date(0) } });
    expect(await advancePanelInventory(panel)).toBe(1);
    if (offline) {
      expect(await prisma.panelInventory.findUnique({ where: { id: run.id } })).toMatchObject({ failures: 1, errorCode: "PANEL_READ_FAILED" });
      offline = false;
      await prisma.panelInventory.update({ where: { id: run.id }, data: { dueAt: new Date(0) } });
      await advancePanelInventory(panel);
    }
    if (mode === "known") await prisma.panelInventory.create({ data: {
      panelInstance: instance, panelOrigin: origin, discoveryPolicyId: policy.commandId, status: "COMPLETED",
      finishedAt: new Date(), findings: { create: { userId: user.id, remoteUserId: 888n, code: "PANEL_CONTACT_AMBIGUOUS" } },
    } });
    const prior = methods.length;
    await createSession(user, {});
    await createSession(user, {});
    if (mode !== "telegram") await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
    await scheduleIdentityDiscovery(panel, new Date());
    expect(await advancePanelInventory(panel)).toBe(0);
    expect(methods.length).toBe(prior);
    expect(await prisma.panelInventory.count({ where: { discoveryUserId: user.id } })).toBe(1);
    if (mode.startsWith("manual")) {
      expect(await advancePanelAdoption(panel)).toBe(0);
      const actor = await createEnrolledAdmin("manual-test@example.org", "ADMIN");
      const finding = await prisma.panelInventoryFinding.findFirstOrThrow({ where: { inventoryId: run.id } });
      if (mode.startsWith("manual-expired")) await prisma.panelInventoryFinding.update({ where: { id: finding.id },
        data: { createdAt: new Date(Date.now() - 3600000) } });
      await prisma.$transaction(db => queuePanelAdoption(db, panel, finding.id, actor.userId));
      expect((await prisma.panelInventoryFinding.findUniqueOrThrow({ where: { id: finding.id } })).adoptionRequestedAt).toBeInstanceOf(Date);
    }
    await Promise.all([advancePanelAdoption(panel),advancePanelAdoption(panel)]);
    expect(await advancePanelAdoption(panel)).toBe(0);
    expect(methods.every(method => method === "GET")).toBe(true);
    const denied: Record<string,string> = { inactive: "PANEL_INACTIVE_PROFILE", known: "PANEL_CONTACT_AMBIGUOUS", missing: "PANEL_NO_VISIBLE_MATCH", duplicate: "PANEL_CONTACT_AMBIGUOUS",
      conflict: "PANEL_CONTACT_AMBIGUOUS", incomplete: "PANEL_LOOKUP_INCOMPLETE", order: "PANEL_ADOPTION_LOCAL_RIGHTS",
      bound: "PANEL_IDENTITY_CONFLICT", changed: "PANEL_ADOPTION_PROOF_CHANGED", "manual-expired-changed": "PANEL_ADOPTION_PROOF_CHANGED", revoked: "PANEL_ADOPTION_PROOF_CHANGED",
      concurrent: "PANEL_ADOPTION_LOCAL_RIGHTS" };
    const inventory = await prisma.panelInventory.findUniqueOrThrow({ where: { id: run.id }, include: { findings: true } });
    if (denied[mode]) {
      expect(inventory.errorCode ?? inventory.findings[0]?.adoptionCode).toEqual(denied[mode]);
      expect(await prisma.periodGrant.count()).toBe(0);
      return;
    }
    expect(inventory.findings[0]?.adoptionState).toBe("ADOPTED");
    expect(await prisma.periodGrant.count()).toBe(1);
    expect(await prisma.order.count()).toBe(0);
    expect(await binding()).toMatchObject({ username: profile.username, remoteUserId: BigInt(profile.id),
      marker: expect.stringMatching(telegram ? /^legacy:v1:/ : /^legacy:email:/) });
    await processRevision((await claimRevision("verify",5000,true))!,panel);
    expect(await jobFor()).toMatchObject({ status: "CONFIRMED", writes: 0 });
    expect((await subscriptionOverview(user.id,panel)).subscription?.currentPeriod).toMatchObject({ deviceLimit: profile.hwidDeviceLimit });
    expect(await subscriptionLink(user.id, panel)).toEqual({ subscriptionUrl: profile.subscriptionUrl });
    expect(methods.every(method => method === "GET")).toBe(true);
    await prisma.user.update({ where: { id: user.id }, data: { email: "changed@example.org", emailVerifiedAt: new Date() } });
    expect(await advancePanelInventory(panel)).toBe(0);
    if (!telegram) await expect(subscriptionLink(user.id, panel)).rejects.toMatchObject({ code: "ACCESS_NOT_READY" });
  });

it("adaptive discovery requires owner attestation and schedules existing customers independently of login", async () => {
  const directory = legacyDirectory();
  const panel = { ...directory.panel, searchVisibleContacts: vi.fn(async () => []) };
  const app = await buildAdminApp({ panel: { getMetadata: async () => ({ version: "3.4.11" }) },
    assignmentPanel: panel, logger: false });
  try {
    await prisma.user.update({ where: { id: user.id }, data: { email: "existing@example.org", emailVerifiedAt: new Date() } });
    Object.assign(directory.profile, { email: "Existing@example.org", telegramId: null });
    const owner = await createEnrolledAdmin("owner-test@example.org", "OWNER");
    const staff = await createEnrolledAdmin("staff-test@example.org", "ADMIN");
    const api = as(app, owner.sessionToken);
    const op = "settings.legacy_adoption";
    const input = { instance: panel.instance, origin: panel.origin, mode: "AUTO", interval: "24", checked: true };
    expect((await as(app, staff.sessionToken).command(op, "default", 0, input)).statusCode).toBe(403);
    await expect(api.command(op, "default", 0, { ...input, checked: false })).rejects.toMatchObject({ name: "ZodError" });
    const key = randomUUID();
    const result = await api.command(op, "default", 0, input, { key });
    expect(result.statusCode).toBe(200);
    expect((await api.command(op, "default", 0, input, { key })).json().commandId).toBe(result.json().commandId);
    expect((await api.command(op, "default", 0, input)).json().error.code).toBe("VERSION_CONFLICT");
    await scheduleIdentityDiscovery(panel, new Date());
    expect(await advancePanelInventory(panel)).toBe(1);
    expect(await prisma.panelInventory.count({ where: { discoveryUserId: user.id } })).toBe(1);
    expect(await advancePanelInventory(panel)).toBe(1);
    expect((await api.command("inventory.start", "panel", 0, { userId: user.id })).statusCode).toBe(200);
    await scheduleIdentityDiscovery(panel, new Date(Date.now()+23*3600000));
    expect(await prisma.panelInventory.count({ where: { discoveryUserId: null } })).toBe(1);
    await scheduleIdentityDiscovery(panel, new Date(Date.now()+25*3600000));
    expect(await prisma.panelInventory.count({ where: { discoveryUserId: null } })).toBe(2);
  } finally { await app.close(); }
});

it.each(["negative","incomplete","positive"] as const)("fresh targeted discovery supersedes history only on a successful result: %s", async mode => {
  const directory = legacyDirectory();
  const { instance, origin } = directory.panel;
  const policy = { mode: "MANUAL", interval: "manual", instance, origin,
    commandId: randomUUID(), version: 1, checked: true, since: new Date().toISOString() };
  await prisma.adminOperationalSettings.create({ data: { id: "default", legacyAdoption: policy } });
  const old = await prisma.panelInventory.create({ data: {
    panelInstance: instance, panelOrigin: origin, discoveryUserId: user.id, discoveryPolicyId: policy.commandId,
    status: "FAILED", createdAt: new Date(Date.now() - 3600000), finishedAt: new Date(),
    findings: { create: { userId: user.id, remoteUserId: 123n, code: "PANEL_CONTACT_AMBIGUOUS",
      adoptionState: "REVIEW", adoptionCode: "PANEL_CONTACT_AMBIGUOUS" } },
  } });
  const email = "resolved@example.org";
  await prisma.user.update({ where: { id: user.id }, data: { email, emailVerifiedAt: new Date() } });
  const panel = { ...directory.panel, searchVisibleContacts: vi.fn(async () => {
    if (mode === "incomplete") throw new RemnawaveError("invalid_response", null, "Incomplete fixture");
    return mode === "positive" ? [{ ...directory.profile, email, telegramId: null, adoptionDigest: "fixture" }] : [];
  }) };
  expect(await knownPanelProfile(prisma, panel, user.id, true)).toBe(true);
  expect(await advancePanelInventory(panel)).toBe(1);
  const finding = await prisma.panelInventoryFinding.findFirstOrThrow({ where: { inventoryId: old.id } });
  expect(finding.adoptionCode).toBe(mode === "incomplete" ? "PANEL_CONTACT_AMBIGUOUS" : "PANEL_CONTACT_SUPERSEDED");
  expect(finding.code).toBe("PANEL_CONTACT_AMBIGUOUS");
  expect(await knownPanelProfile(prisma, panel, user.id, true)).toBe(mode !== "negative");
  expect(await prisma.auditLog.count({ where: { action: "inventory.contact_superseded" } })).toBe(mode === "incomplete" ? 0 : 1);
  expect(await prisma.periodGrant.count()).toBe(0);
});

it.each(["off","paid","lost","throttled","refunded","revoked","duplicate","forbidden","truncated","race","mismatch","discovery","offline"])
("commercial creation through the HTTP adapter: %s", async mode => commercialFixture(mode));

// Opt-in lab only. Same disposable suite, captures, HTTP adapter and assertions.
if (process.env.RM02_PAID_LAB === "1") {
  for (const round of [1, 2, 3]) for (const latency of [10, 50, 100, 250, 500]) {
    for (const mode of ["paid", "lost"]) {
      it(`RM02 ${round} ${latency}ms ${mode}`, () => commercialFixture(mode, latency));
    }
  }
}

async function commercialFixture(mode: string, latency = 0) {
  let requests = 0;
  const { origin, instance } = fixture.panel;
  let posts = 0;
  let remote: Record<string, unknown> | undefined;
  let outage = mode === "offline";
  const server = createServer(async (req, res) => {
    requests++;
    if (latency) await new Promise(resolve => setTimeout(resolve, latency));
    const url = new URL(req.url!, "http://localhost");
    const send = (response: unknown, status = 200) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(status === 404 ? { errorCode: "A063" } : { response }));
    };
    if (url.pathname.endsWith("/metadata")) return send({ version: "3.4.11" });
    if (url.pathname.endsWith("/internal-squads/")) return send({ internalSquads: [{ uuid: squad, name: "tests" }] });
    if (req.method === "GET" && url.searchParams.has("filters")) {
      if (outage) return send(null, 503);
      if (mode === "forbidden") return send(null, 403);
      if (mode === "revoked") await prisma.adminOperationalSettings.update({ where: { id: "default" },
        data: { commercialCreation: { enabled: false, commandId: randomUUID(), version: 2 } } });
      if (mode === "discovery") await prisma.panelInventory.create({ data: { panelInstance: instance, panelOrigin: origin,
        discoveryUserId: user.id, status: "COMPLETED", findings: { create: { userId: user.id,
          code: "PANEL_VISIBLE_CANDIDATE", remoteUserId: 456n, adoptionState: "QUEUED" } } } });
      const users = mode === "duplicate" ? [{ ...PANEL_USER, email: user.email!.toUpperCase() }] : remote ? [remote] : [];
      return send({ users, total: mode === "truncated" ? 2 : users.length });
    }
    if (req.method === "GET") return remote ? send(remote) : send(null, 404);
    posts++;
    if (req.method !== "POST" || url.pathname !== "/api/users/") return send(null, 405);
    let body = "";
    for await (const part of req) body += part;
    remote = { ...PANEL_USER, ...JSON.parse(body) as Record<string, unknown>, activeInternalSquads: PANEL_USER.activeInternalSquads };
    if (mode === "lost") return res.destroy();
    if (mode === "throttled") {
      res.setHeader("Retry-After", "1");
      return send(null, 429);
    }
    if (mode === "race") { remote.description = "foreign"; return send(null, 409); }
    if (mode === "mismatch") remote.hwidDeviceLimit = 8;
    send(remote);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No listener");
    const transport = new RemnawaveClient({ baseUrl: "http://127.0.0.1:" + address.port, token: "synthetic",
      strictErrors: true, readRetries: 0, installation: { instance, squads: [squad], bindingOrigin: origin }, verifyRoute: async () => {} });
    expect(await transport.readiness!.check({ warn: vi.fn() })).toBe(true);
    const panel = assignmentPanel(transport, { instance, origin, linkOrigin: origin,
      timeoutMs: 500, allowedSquads: [squad], accessWrites: true, contactWrites: true });
    if (mode !== "off") await prisma.adminOperationalSettings.create({ data: { id: "default", commercialCreation: paidScope() } });
    const purchase = await booking(5, false);
    const grant = await purchase.capture();
    if (mode === "refunded") {
      const capture = await prisma.paymentTransaction.findFirstOrThrow();
      await prisma.paymentTransaction.create({ data: { ...capture, id: randomUUID(), kind: "REFUND",
        movementKey: randomUUID(), originalMovementKey: capture.movementKey } });
    }
    const run = async (stage = "first") => {
      const started = performance.now();
      const before = requests;
      await processRevision((await claimRevision(randomUUID(), 15000))!, panel);
      if (latency) console.info("RM02_PAID", JSON.stringify({ mode, latency, stage, requests: requests - before,
        elapsed: Math.round(performance.now() - started) }));
    };
    await run();
    if (mode === "throttled") {
      expect(transport.readiness!.current()).toBe(false);
      const blocked = requests;
      await expect(transport.getMetadata()).rejects.toMatchObject({ status:429 });
      expect(requests).toBe(blocked);
      await new Promise(resolve => setTimeout(resolve, 1100));
      expect(await transport.readiness!.check({ warn: vi.fn() })).toBe(true);
    }
    if (["lost","race","offline","throttled"].includes(mode)) {
      outage = false;
      expect((await jobFor()).status).toBe(mode === "offline" ? "RETRY_WAIT" : "VERIFY_PENDING");
      await due();
      await run("recover");
    }
    const success = ["paid","lost","offline","throttled"].includes(mode);
    expect(posts).toBe(success || mode === "race" || mode === "mismatch" ? 1 : 0);
    expect((await binding()).remoteUserId).toBe(success ? BigInt(PANEL_USER.id) : null);
    expect((await jobFor()).status).toBe(success ? "CONFIRMED" : "NEEDS_REVIEW");
    if (success) {
      expect(remote).toMatchObject({ email: user.email, expireAt: grant.endAt.toISOString(), hwidDeviceLimit: 5 });
      expect((await binding()).commercialReservation).toMatchObject({ assignmentId: (await jobFor()).assignmentId });
    }
    if (latency) {
      await due();
      await run("sync");
      expect(posts).toBe(1);
      expect((await jobFor()).status).toBe("CONFIRMED");
    }
    expect(await prisma.periodGrant.count()).toBe(1);
    expect(await prisma.orderAllocation.count()).toBe(1);
  } finally { server.closeAllConnections(); server.close(); }
}

it("commercial creation policy binds OWNER approval to a version, instance and unique issuance squad", async () => {
  const panel = { ...initialPanel(fixture,squad), searchVisibleContacts: vi.fn(), updateContacts: vi.fn() };
  const app = await buildAdminApp({ panel: { getMetadata: async () => ({ version: "3.4.11" }) }, assignmentPanel: panel, logger: false });
  try {
    const owner = await createEnrolledAdmin("commerce-owner@example.org","OWNER");
    const admin = await createEnrolledAdmin("commerce-admin@example.org","ADMIN");
    const api = as(app, owner.sessionToken);
    const op = "settings.commercial_creation";
    const input = { enabled: true, accepted: true, origin: panel.origin, instance: panel.instance, squad };
    expect((await as(app, admin.sessionToken).command(op, "default", 0, input)).statusCode).toBe(403);
    const unconfirmed = await app.inject({ method: "POST", url: "/api/commands/" + op + "/default",
      cookies: { vpn_admin: owner.sessionToken }, headers: { origin: env.ADMIN_ORIGIN, "idempotency-key": randomUUID() },
      payload: { expectedVersion: 0, reason: "Fixture approval", command: input } });
    expect(unconfirmed.json().error.code).toBe("STEP_UP_REQUIRED");
    expect((await api.command(op,"default",0,{ ...input, squad: secondSquad })).statusCode).toBe(409);
    const key = randomUUID();
    const result = await api.command(op,"default",0,input,{ key });
    expect(result.statusCode).toBe(200);
    expect((await api.command(op,"default",0,input,{ key })).json().commandId).toBe(result.json().commandId);
    expect((await api.command(op,"default",0,input)).json().error.code).toBe("VERSION_CONFLICT");
    expect((await api.command(op,"default",1,{ enabled: false })).statusCode).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: op } })).toBe(2);
    expect(await prisma.adminOperationalSettings.findUnique({ where: { id:"default" } })).toMatchObject({
      commercialCreation: { enabled: false }, legacyAdoption: null });
  } finally { await app.close(); }
});

async function adoptedEmailFixture(duration: number, email = "Email-Only@example.org") {
  const { instance, origin } = fixture.panel;
  const policy = { mode: "AUTO", interval: "manual", instance, origin, checked: true,
    commandId: randomUUID(), version: 1, since: new Date().toISOString() };
  await prisma.adminOperationalSettings.create({ data: { id: "default", legacyAdoption: policy } });
  await prisma.user.update({ where: { id: user.id }, data: { email: email.toLowerCase(), emailVerifiedAt: new Date() } });
  const expires = new Date(Date.now()+duration);
  const existing = { ...PANEL_USER, createdAt: "2024-01-01T00:00:00Z", email,
    expireAt: expires.toISOString(), activeInternalSquads: [{ uuid: secondSquad, name: "external" }] };
  const writes: unknown[] = [];
  const client = new RemnawaveClient({ baseUrl: origin, token: "synthetic", fetchImpl: async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/metadata")) return Response.json({ response: { version: "3.4.11" } });
    if (init?.method !== "GET") {
      const patch = JSON.parse(String(init?.body));
      writes.push([init?.method,patch]);
      if (patch.email) existing.email = patch.email;
      else existing.expireAt = patch.expireAt;
    }
    return Response.json({ response: url.searchParams.has("filters") ? { users: [existing], total: 1 } : existing });
  } });
  const panel = assignmentPanel(client, { instance, origin, linkOrigin: new URL(existing.subscriptionUrl).origin,
    timeoutMs: 100, allowedSquads: [squad], accessWrites: true, contactWrites: true });
  await advancePanelInventory(panel);
  await advancePanelAdoption(panel);
  const run = async () => processRevision((await claimRevision("email-renew",5000))!,panel);
  await run();
  const before = await binding();
  expect(before.marker).toMatch(/^legacy:email:/);
  return { before, existing, writes, run, panel, expires };
}

it("preserves an email-only Legacy anchor through a verified address change without changing the imported grant", async () => {
  const { stageContact } = await import("../auth/contact-transition");
  const { verifyAccessToken } = await import("../auth/jwt");
  const original = "Prior-" + randomUUID() + "@example.org";
  const { before, existing, writes, run, panel } = await adoptedEmailFixture(600_000, original);
  const initial = await prisma.periodGrant.findMany();
  const session = (await verifyAccessToken((await createSession(user, {})).accessToken))!;
  vi.stubEnv("REMNAWAVE_CONTACT_WRITES_ENABLED", "true");
  const email = "changed-legacy@example.invalid";
  const { initialIdentity } = await import("../auth/identity-policy");
  await expect(prisma.$transaction(db => stageContact(db, session, "email", email))).rejects.toMatchObject({ code: "LINK_CONFLICT" });
  await prisma.adminOperationalSettings.update({ where: { id: "default" }, data: { identityRules: { ...initialIdentity, changeEmail: true } } });
  const [forged] = await prisma.$queryRaw<{ ok: boolean }[]>`SELECT mzt_stage_contact(${user.id},${session.sid},
    ${before.subscriptionId},'email',${email},'legacy:email:forged') AS ok`;
  expect(forged?.ok).toBe(false);
  await prisma.$transaction(async db => {
    await stageContact(db, session, "email", email);
    await db.user.update({ where: { id: user.id }, data: { email } });
  });
  expect(await subscriptionLink(user.id, panel)).toEqual({ subscriptionUrl: existing.subscriptionUrl });
  await due();
  await run();
  expect(writes).toEqual([["PATCH", { id: existing.id, email }]]);
  expect(await binding()).toMatchObject({ marker: before.marker, origin: before.origin, remoteUserId: before.remoteUserId,
    contactTransition: { status: "SYNCED" } });
  expect(await prisma.periodGrant.findMany()).toEqual(initial);
  expect(await subscriptionLink(user.id, panel)).toEqual({ subscriptionUrl: existing.subscriptionUrl });
  existing.email = original;
  await expect(createUser({ email: original.toLowerCase() })).rejects.toThrow();
  await expect(subscriptionLink(user.id, panel)).rejects.toThrow();
});

it("commercial renewal of an AUTO email-only binding changes just the expiry with creation off", async () => {
  const { before, existing, writes, run, panel, expires } = await adoptedEmailFixture(3500);
  const grant = await (await booking(5,false)).capture();
  expect(grant.startAt).toEqual(expires);
  expect(writes).toEqual([]);
  await new Promise(resolve => setTimeout(resolve, Math.max(0,+expires-Date.now())+50));
  await refreshDueAssignments();
  await run();
  expect(await jobFor()).toMatchObject({ status: "CONFIRMED" });
  expect(writes).toEqual([["PATCH",{ id: existing.id, expireAt: grant.endAt.toISOString() }]]);
  expect(await binding()).toMatchObject({ marker: before.marker, username: before.username, remoteUserId: before.remoteUserId });
  expect(await subscriptionLink(user.id, panel)).toEqual({ subscriptionUrl: existing.subscriptionUrl });
  expect(await prisma.periodGrant.count()).toBe(2);
});

it("commercial purchases serialize two captures and authorize one first dispatch for the active grant", async () => {
  const first = await booking();
  const second = await booking();
  const grants = await Promise.all([first.capture(),second.capture()]);
  grants.sort((a,b) => a.serial-b.serial);
  expect(grants[1]!.startAt).toEqual(grants[0]!.endAt);
  expect(await prisma.periodGrant.count()).toBe(2);
  expect(await prisma.orderAllocation.count()).toBe(2);
  await tick();
  expect(fixture.panel.createUser).toHaveBeenCalledTimes(1);
  expect(fixture.current?.expiresAt).toEqual(grants[0]!.endAt);
});

it("commercial admission catch-up queues previously verified customers once even with manual inventory", async () => {
  const directory = legacyDirectory();
  const { instance, origin } = directory.panel;
  await prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
  const policy = { mode: "MANUAL", interval: "manual", instance, origin, commandId: randomUUID(),
    version: 1, checked: true, since: new Date().toISOString() };
  await prisma.adminOperationalSettings.create({ data: { id: "default", legacyAdoption: policy,
    commercialCreation: { ...paidScope(), instance, origin } } });
  const panel = { ...directory.panel, searchVisibleContacts: vi.fn(async () => []) };
  await scheduleIdentityDiscovery(panel, new Date());
  await scheduleIdentityDiscovery(panel, new Date());
  expect(await prisma.panelInventory.count({ where: { discoveryUserId: user.id, discoveryPolicyId: policy.commandId } })).toBe(1);
  expect(await advancePanelInventory(panel)).toBe(1);
  expect(await prisma.panelInventory.findFirst({ where: { discoveryUserId: user.id } })).toMatchObject({
    status: "COMPLETED", errorCode: "PANEL_NO_VISIBLE_MATCH" });
  await scheduleIdentityDiscovery(panel, new Date());
  expect(await prisma.panelInventory.count({ where: { discoveryUserId: user.id } })).toBe(1);
});

it("manual rejection survives a fresh lookup and a policy toggle until explicit reconsideration", async () => {
  const directory = legacyDirectory();
  const { instance, origin } = directory.panel;
  const policy = { mode: "MANUAL", interval: "manual", instance, origin, commandId: randomUUID(),
    version: 1, checked: true, since: new Date().toISOString() };
  await prisma.adminOperationalSettings.create({ data: { id: "default", legacyAdoption: policy } });
  const email = "rejected@example.org";
  Object.assign(directory.profile, { email, telegramId: null, adoptionDigest: "fixture-rejected" });
  const panel = { ...directory.panel, searchVisibleContacts: vi.fn(async () => [directory.profile]) };
  await prisma.user.update({ where: { id: user.id }, data: { email, emailVerifiedAt: new Date() } });
  expect((await subscriptionOverview(user.id,panel)).discoveryState).toBe("SEARCHING");
  expect(await advancePanelInventory(panel)).toBe(1);
  expect((await subscriptionOverview(user.id,panel)).discoveryState).toBe("WAITING_REVIEW");
  const actor = await createEnrolledAdmin("reject-owner@example.org","OWNER");
  const first = await prisma.panelInventoryFinding.findFirstOrThrow({ where: { userId: user.id } });
  await prisma.$transaction(db => rejectContactCandidate(db,panel,first.id,actor.userId));
  expect(await knownPanelProfile(prisma,panel,user.id,true)).toBe(true);
  const auto = { ...policy, mode: "AUTO", version: 2, commandId: randomUUID() };
  await prisma.adminOperationalSettings.update({ where: { id: "default" }, data: { legacyAdoption: auto } });
  const again = await prisma.panelInventory.create({ data: { panelInstance: instance, panelOrigin: origin,
    discoveryUserId: user.id, discoveryPolicyId: auto.commandId } });
  expect(await advancePanelInventory(panel)).toBe(1);
  const rejected = await prisma.panelInventoryFinding.findFirstOrThrow({ where: { inventoryId: again.id } });
  expect(rejected).toMatchObject({ adoptionState: "REJECTED", adoptionCode: "PANEL_ADOPTION_REJECTED" });
  expect(await advancePanelAdoption(panel)).toBe(0);
  expect(await knownPanelProfile(prisma,panel,user.id,true)).toBe(true);
  expect(await prisma.periodGrant.count()).toBe(0);
  await prisma.$transaction(db => reopenContactCandidate(db,panel,rejected.id));
  expect(await advancePanelInventory(panel)).toBe(1);
  expect((await subscriptionOverview(user.id,panel)).discoveryState).toBe("ADOPTING");
  expect(await advancePanelAdoption(panel)).toBe(1);
  expect(await prisma.periodGrant.count()).toBe(1);
  expect(directory.mutations().every(count => count === 0)).toBe(true);
});

it("stages a bound address under the live owner, quarantines the old address and verifies a lost PATCH with writes off", async () => {
  const { stageContact } = await import("../auth/contact-transition");
  const { verifyAccessToken } = await import("../auth/jwt");
  const session = (await verifyAccessToken((await createSession(user, {})).accessToken))!;
  await (await booking()).capture();
  await processRevision((await claimRevision("contact-start", 5000))!, { ...fixture.panel, updateContacts: vi.fn() });
  const email = "new-address@example.invalid";
  const { initialIdentity } = await import("../auth/identity-policy");
  const identityRules = { ...initialIdentity, changeEmail: true };
  await prisma.adminOperationalSettings.upsert({ where: { id: "default" },
    create: { id: "default", identityRules }, update: { identityRules } });
  const change = () => prisma.$transaction(async db => {
    await stageContact(db, session, "email", email);
    await db.user.update({ where: { id: user.id }, data: { email } });
  });
  vi.stubEnv("REMNAWAVE_CONTACT_WRITES_ENABLED", "false");
  await expect(change()).rejects.toMatchObject({ code: "LINK_CONFLICT" });
  vi.stubEnv("REMNAWAVE_CONTACT_WRITES_ENABLED", "true");
  await change();
  await expect(createUser({ email: user.email })).rejects.toThrow();
  const searchVisibleContacts = async () => fixture.current?.email === email ? [fixture.current!] : [];
  const updateContacts = vi.fn(async (_id: number, patch: { email?: string }) => {
    fixture.change({ ...fixture.current!, ...patch });
    throw new RemnawaveError("unavailable", null, "lost");
  });
  await due();
  await processRevision((await claimRevision("contact-send", 5000))!, { ...fixture.panel, updateContacts, searchVisibleContacts });
  expect(updateContacts).toHaveBeenCalledExactlyOnceWith(922, { email });
  await due();
  await processRevision((await claimRevision("contact-verify", 5000))!, { ...fixture.panel, updateContacts: undefined, searchVisibleContacts });
  expect((await prisma.panelBinding.findFirstOrThrow()).contactTransition).toMatchObject({ status: "SYNCED" });
  expect(await prisma.periodGrant.count()).toBe(1);
});

it("permits first verified Telegram on an email Legacy binding with CONTACT_WRITES closed without replacing the anchor", async () => {
  const { stageContact } = await import("../auth/contact-transition");
  const { verifyAccessToken } = await import("../auth/jwt");
  const { before, panel, existing, writes } = await adoptedEmailFixture(600_000);
  const session = (await verifyAccessToken((await createSession(user, {})).accessToken))!;
  vi.stubEnv("REMNAWAVE_CONTACT_WRITES_ENABLED", "false");
  await prisma.$transaction(async db => {
    await stageContact(db, session, "telegramId", "739182634");
    await db.authIdentity.create({ data: { userId: user.id, provider: "TELEGRAM", providerId: "739182634", verifiedAt: new Date() } });
  });
  expect(await binding()).toMatchObject({ marker: before.marker, remoteUserId: before.remoteUserId,
    contactTransition: { status: "PENDING", field: "telegramId", oldHash: null, successor: null } });
  expect(await subscriptionLink(user.id, panel)).toEqual({ subscriptionUrl: existing.subscriptionUrl });
  expect(writes).toEqual([]);
  await expect(prisma.$transaction(db => stageContact(db, session, "telegramId", "739182635"))).rejects.toMatchObject({ code: "LINK_CONFLICT" });
});

it("requires fresh OWNER approval after a reserved contact write never reaches the panel", async () => {
  const { stageContact } = await import("../auth/contact-transition");
  const { initialIdentity } = await import("../auth/identity-policy");
  const { verifyAccessToken } = await import("../auth/jwt");
  const session = (await verifyAccessToken((await createSession(user, {})).accessToken))!;
  await (await booking()).capture();
  await processRevision((await claimRevision("contact-review-start", 5000))!, { ...fixture.panel, updateContacts: vi.fn() });
  await prisma.adminOperationalSettings.update({ where: { id: "default" }, data: { identityRules: { ...initialIdentity, changeEmail: true } } });
  vi.stubEnv("REMNAWAVE_CONTACT_WRITES_ENABLED", "true");
  const email = "reviewed-contact@example.invalid";
  await prisma.$transaction(async db => {
    await stageContact(db, session, "email", email);
    await db.user.update({ where: { id: user.id }, data: { email } });
  });
  const original = await binding();
  const searchVisibleContacts = async () => fixture.current?.email === email ? [fixture.current!] : [];
  const updateContacts = vi.fn(async (_id: number, patch: { email?: string }) => { fixture.change({ ...fixture.current!, ...patch }); });
  const failBeforeSend = vi.fn(async () => { throw new RemnawaveError("unavailable", null, "not delivered"); });
  const panel = { ...fixture.panel, updateContacts, searchVisibleContacts };
  const run = async (name: string) => {
    await due();
    await processRevision((await claimRevision(name, 5000))!, panel);
  };
  await due();
  await processRevision((await claimRevision("contact-review-lost", 5000))!, { ...panel, updateContacts: failBeforeSend });
  expect(failBeforeSend).toHaveBeenCalledTimes(1);
  await run("contact-review-read");
  const evidence = (await binding()).contactTransition;
  expect(evidence).toMatchObject({ reviewSinceMs: expect.any(Number) });
  const repeatedSearch = vi.spyOn(panel, "searchVisibleContacts");
  await run("contact-review-stable");
  expect(repeatedSearch).toHaveBeenCalled();
  expect((await binding()).contactTransition).toEqual(evidence);
  expect(updateContacts).not.toHaveBeenCalled();
  const owner = await createEnrolledAdmin("contact-review-owner@example.invalid", "OWNER");
  const staff = await createEnrolledAdmin("contact-review-admin@example.invalid", "ADMIN");
  const app = await buildAdminApp({ panel: { getMetadata: async () => ({ version: "3.4.11" }) }, assignmentPanel: panel, logger: false });
  const api = as(app, owner.sessionToken);
  const path = "/api/users/" + user.id + "/identity-limits";
  try {
    const first = (await api.get(path)).json().contactRecovery;
    expect(first).toMatchObject({ id: expect.any(String), reviewId: expect.any(String), revision: expect.any(Number) });
    const op = "user.contact_review";
    const retry = { decision: "RETRY", transitionId: first.id, reviewId: first.reviewId };
    expect((await as(app, staff.sessionToken).command(op, user.id, first.revision, retry)).statusCode).toBe(403);
    expect((await api.command(op, user.id, first.revision, { decision: "RECHECK", transitionId: first.id })).statusCode).toBe(200);
    await run("contact-review-confirm");
    expect(updateContacts).not.toHaveBeenCalled();
    let latest = (await api.get(path)).json().contactRecovery;
    expect(latest.reviewId).not.toBe(first.reviewId);
    for (const scenario of ["expired", "epoch"]) {
      const previous = latest;
      if (scenario === "expired") {
        await prisma.$executeRaw`UPDATE "PanelBinding" SET "contactTransition" =
          jsonb_set("contactTransition", '{review,expiresAt}', '"2000-01-01T00:00:00.000Z"')
          WHERE "subscriptionId" = ${original.subscriptionId}`;
      } else {
        await prisma.fulfillmentJob.update({ where: { id: (await jobFor()).id }, data: { verificationEpoch: { increment: 1 } } });
      }
      expect((await api.command(op, user.id, previous.revision, { ...retry, reviewId: previous.reviewId })).statusCode).toBe(409);
      await run("contact-review-" + scenario);
      latest = (await api.get(path)).json().contactRecovery;
      expect(latest.reviewId).toEqual(expect.any(String));
      expect(latest.reviewId).not.toBe(previous.reviewId);
      expect(updateContacts).not.toHaveBeenCalled();
    }
    expect((await api.command(op, user.id, first.revision, retry)).statusCode).toBe(409);
    const current = { ...retry, reviewId: latest.reviewId };
    vi.stubEnv("REMNAWAVE_CONTACT_WRITES_ENABLED", "false");
    expect((await api.command(op, user.id, latest.revision, current)).statusCode).toBe(409);
    vi.stubEnv("REMNAWAVE_CONTACT_WRITES_ENABLED", "true");
    expect((await api.command(op, user.id, latest.revision, current, { expired: true })).statusCode).toBe(403);
    expect((await api.command(op, user.id, latest.revision, current)).statusCode).toBe(200);
    expect((await api.command(op, user.id, latest.revision, current)).statusCode).toBe(409);
    await run("contact-review-retry");
    expect(updateContacts).toHaveBeenCalledExactlyOnceWith(922, { email });
    expect(await binding()).toMatchObject({ marker: original.marker, remoteUserId: original.remoteUserId, contactTransition: { status: "SYNCED" } });
    expect(await prisma.periodGrant.count()).toBe(1);
  } finally { await app.close(); }
});

it("recovers every current empty assignment across a locked head, mixed boundaries, lost hints and restart", async () => {
  const now = new Date(), future = new Date(+now + 86_400_000), past = new Date(+now - 60_000);
  const rows = Array.from({ length: 300 }, (_, i) => ({
    id: String(i).padStart(3, "0"), adopted: i < 10, due: i >= 160,
  }));
  await prisma.user.createMany({ data: rows.map(({ id }) => ({ id })) });
  await prisma.subscription.createMany({ data: rows.map(({ id, adopted, due }) => ({
    id, userId: id, revision: 2, adoptedProfile: adopted, nextBoundaryAt: due ? past : future,
  })) });
  await prisma.periodGrant.createMany({ data: rows.map(({ id, due }) => ({
    id, subscriptionId: id, adminCommandId: randomUUID(), serial: 1, calendarVersion: 1,
    deviceLimit: 3, startAt: new Date(+past - 60_000), endAt: due ? past : future, createdAt: now,
  })) });
  await prisma.desiredAssignment.createMany({ data: rows.flatMap(({ id, due }) => [1, 2].map(revision => ({
    id: revision + id, subscriptionId: id, grantId: id, revision, reason: "PERIOD_BOUNDARY",
    enabled: true, internalSquads: due && revision === 2 ? [squad] : [], deviceLimit: 3, createdAt: now,
    expiresAt: due ? past : future, nextBoundaryAt: due ? past : future,
  }))) });
  const start = () => createFulfillmentWorker({ scheduled: true, panel: fixture.panel, panelReady: async () => false,
    internalSquadUuids: [squad], log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } });
  let worker = start();
  // No NOTIFY. A row lock must not cause the rest of the page to be skipped.
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Subscription" WHERE id = '010' FOR UPDATE`;
    expect(await worker.tick()).toBe(19);
    expect(await prisma.subscription.count({ where: { revision: 3, id: { lt: "160" } } })).toBe(9);
    expect(await prisma.subscription.count({ where: { revision: 3, id: { gte: "160" } } })).toBe(10);
  });
  expect(await worker.tick()).toBe(20);
  expect((await prisma.subscription.findUniqueOrThrow({ where: { id: "029" } })).revision).toBe(3);
  worker = start();
  for (let i = 0; i < 14; i++) await worker.tick();
  expect(await worker.tick()).toBe(0);
  expect(await start().tick()).toBe(0);
  expect(await prisma.subscription.count({ where: { revision: 2, adoptedProfile: true, adoptedSquads: { isEmpty: true } } })).toBe(10);
  expect(await prisma.desiredAssignment.count({ where: { revision: 3, internalSquads: { equals: [squad] } } })).toBe(150);
  expect(await prisma.desiredAssignment.count({ where: { revision: 3, enabled: false } })).toBe(140);
  expect(await prisma.desiredAssignment.count()).toBe(890);
  expect(await prisma.periodGrant.count()).toBe(300);
  expect(await prisma.fulfillmentJob.count()).toBe(290);
  expect(fixture.panel.createUser).not.toHaveBeenCalled();
});

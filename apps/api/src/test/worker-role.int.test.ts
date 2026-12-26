import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { initialPanel, mockPanel, paidOrder, paidScope } from "./revision-panel";

// The suite safety check already ran on vpnshop_suite. Use a separate migrated
// template copy, with ops/db/grants.sql, on that same disposable server.
const suite = new URL(process.env.TEST_DATABASE_URL ?? "");
const url = new URL(process.env.TEST_WORKER_DATABASE_URL ?? "");
if (url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" || !url.port || url.port !== suite.port ||
    url.username !== "vpnshop_migrator" || url.pathname !== "/vpnshop_worker" || url.search || url.hash) {
  throw new Error("Worker tests require the disposable production-grants fixture");
}
const setup = new PrismaClient({ datasourceUrl: url.href });
url.username = "mzt_worker";
vi.resetModules();
vi.stubEnv("DATABASE_URL", url.href);
const { prisma } = await import("../lib/prisma");
const { BackgroundWake } = await import("../lib/background");
const { wakeWorker } = await import("../lib/wake");
const { LeaseLost } = await import("../modules/fulfillment/fulfillment.queue");
const { claimRevision, markDispatch, settleRevision, guardedRevision, Superseded } = await import("../modules/fulfillment/revision.queue");
const { processRevision } = await import("../modules/fulfillment/revision.processor");
const { confirmedPanelContacts } = await import("../modules/fulfillment/panel-contacts");
const { lookupFirstProfile } = await import("../modules/fulfillment/panel-discovery");
const { projectAssignment, auditDecision } = await import("../modules/subscriptions/store");
const { RemnawaveError } = await import("../modules/remnawave/remnawave.errors");

beforeAll(async () => {
  const [identity] = await prisma.$queryRaw<unknown[]>`
    SELECT current_user::text AS role, session_user::text AS login, current_database()::text AS db,
      rolsuper, rolbypassrls, row_security_active('"User"') AS users, row_security_active('"Order"') AS orders
    FROM pg_roles WHERE rolname = current_user`;
  expect(identity).toEqual({ role: "mzt_worker", login: "mzt_worker", db: "vpnshop_worker",
    rolsuper: false, rolbypassrls: false, users: true, orders: true });
  console.info("Restricted worker identity", identity);
});
afterAll(async () => {
  await Promise.all([prisma.$disconnect(), setup.$disconnect()]);
  vi.unstubAllEnvs();
});

const squad = "11111111-1111-4111-8111-111111111111";
const contacts = { email: "worker@example.invalid", telegramId: 123456 };
let userId: string;
let subscriptionId: string;
let fixture: ReturnType<typeof mockPanel>;
beforeEach(async () => {
  vi.stubEnv("REMNAWAVE_REVISION_MODE", "staging");
  vi.stubEnv("REMNAWAVE_STAGING_ORIGIN", "https://panel.example.invalid");
  vi.stubEnv("REMNAWAVE_STAGING_LINK_ORIGIN", "https://links.example.invalid");
  vi.stubEnv("REMNAWAVE_STAGING_TOKEN", "synthetic-only");
  vi.stubEnv("REMNAWAVE_STAGING_INSTANCE", "staging-test");
  vi.stubEnv("REMNAWAVE_STAGING_SQUADS", squad);
  fixture = mockPanel();
  await setup.$transaction(async db => {
    await db.$executeRaw`TRUNCATE "FulfillmentLease", "FulfillmentJob", "DesiredAssignment", "ServiceHold",
      "Adjustment", "PeriodGrant", "OrderAllocation", "Subscription", "RefundPolicy", "RefundDecision", "ReversalWork", "DisputeEvidence", "RefundIntent", "MovementProof", "PaymentTransaction",
      "PanelObservation", "PanelBinding", "AuditLog"`;
    await db.payment.deleteMany();
    await db.order.deleteMany();
    await db.user.deleteMany();
    const now = new Date();
    const user = await db.user.create({ data: { email: contacts.email, emailVerifiedAt: now,
      identities: { create: { provider: "TELEGRAM", providerId: String(contacts.telegramId), verifiedAt: now } } } });
    userId = user.id;
    const sub = await db.subscription.create({ data: { userId } });
    subscriptionId = sub.id;
    await db.periodGrant.create({ data: { subscriptionId, serial: 1, startAt: now, createdAt: now,
      endAt: new Date(+now + 86400000), calendarVersion: 1, deviceLimit: 3, adminCommandId: randomUUID() } });
    await projectAssignment(db, sub, now, "PERIOD_BOUNDARY");
  });
});

it("rejects incompatible overrides, unproven non-finite grants and the previous writer", async () => {
  for (const deviceLimit of [0, null]) {
    const now = new Date();
    const data = { id: randomUUID(), subscriptionId, serial: 2, startAt: new Date(+now + 172800000),
      endAt: new Date(+now + 259200000), createdAt: now, calendarVersion: 1, deviceLimit };
    await expect(prisma.periodGrant.create({ data: { ...data, panelObservationId: randomUUID() } }))
      .rejects.toThrow(/matching bound panel observation/);
    await expect(setup.periodGrant.create({ data: { ...data, adminCommandId: randomUUID() } }))
      .rejects.toThrow(/Missing imported device policy/);
  }
  await expect(prisma.subscription.update({ where: { id: subscriptionId },
    data: { adminDeviceLimit: 0, adminDeviceLimitInherited: true } })).rejects.toThrow(/subscription_admin_policy/);
  for (const protocol of ["revision-v1", "revision-v2"]) {
    await expect(prisma.$transaction(async db => {
      await db.$queryRaw`SELECT set_config('vpnshop.fulfillment_writer', ${protocol}, true)`;
      await db.fulfillmentJob.updateMany({ data: { status: "RUNNING", lockedAt: new Date() } });
    })).rejects.toThrow(/revision lease protocol/);
  }
  expect(await prisma.periodGrant.count()).toBe(1);
});

async function claim() {
  const job = await claimRevision(randomUUID(), 15000);
  expect(job).toMatchObject({ subscriptionId, userId, revision: 1 });
  return job!;
}
const binding = () => prisma.panelBinding.findUniqueOrThrow({ where: { subscriptionId } });
const jobState = () => prisma.fulfillmentJob.findFirstOrThrow({ where: { assignment: { subscriptionId, revision: 1 } } });
async function due() {
  await setup.fulfillmentJob.update({ where: { id: (await jobState()).id }, data: { nextAttemptAt: new Date(0) } });
}

it("reads verified references and locks the owner without credential or identity write privileges", async () => {
  expect(await confirmedPanelContacts(prisma, userId, "first-create")).toEqual(contacts);
  expect(await prisma.$queryRaw`SELECT mzt_lock_panel_profile_owner(${userId}) AS eligible`).toEqual([{ eligible: true }]);
  await expect(prisma.$queryRaw`SELECT "passwordHash" FROM "AuthIdentity" LIMIT 0`).rejects.toMatchObject({ meta: { code: "42501" } });
  await expect(prisma.$executeRaw`UPDATE "AuthIdentity" SET "verifiedAt" = NULL WHERE false`).rejects.toMatchObject({ meta: { code: "42501" } });
});

it("commits one reservation, verifies the binding, wakes on settlement and audits a later verified extension", async () => {
  const listener = new BackgroundWake("mzt_worker_wake", vi.fn());
  const signal = vi.spyOn(listener, "signal");
  const { panel } = fixture;
  try {
    await listener.connect();
    expect(listener.listening).toBe(true);
    listener.beginScan();
    signal.mockClear();
    await expect(prisma.$transaction(async tx => {
      await wakeWorker(tx);
      throw new Error("rollback");
    })).rejects.toThrow("rollback");
    const job = await claim();
    expect(await claimRevision("competitor", 15000)).toBeNull();
    const create = panel.createUser.getMockImplementation()!;
    panel.createUser.mockImplementationOnce(async (...args) => {
      expect(await binding()).toMatchObject({ createDispatched: true, remoteUserId: null });
      expect(await jobState()).toMatchObject({ status: "RUNNING", writes: 1 });
      await create(...args);
    });
    await processRevision(job, panel);
    await listener.wait(2000);
    expect(signal).toHaveBeenCalledTimes(1);
    expect(await jobState()).toMatchObject({ status: "CONFIRMED", lastError: null });
    expect(panel.findUsersByContact).toHaveBeenCalledTimes(2);
    expect(panel.findUser).toHaveBeenCalledTimes(2);
    expect(await binding()).toMatchObject({ remoteUserId: 922n, confirmedRevision: 1 });
    expect(await jobState()).toMatchObject({ status: "CONFIRMED", writes: 1 });
    expect(await prisma.panelObservation.findFirst()).toMatchObject({ comparison: "MATCHED", generation: job.generation,
      owner: job.owner, remoteUserId: 922n, revision: 1 });
    // First-create records an observation. This existing follow-up path also writes AuditLog.
    expect(await prisma.auditLog.count()).toBe(0);
    panel.importExtensions = true;
    fixture.change({ ...fixture.current!, expiresAt: new Date(+fixture.current!.expiresAt + 86400000) });
    await due();
    await processRevision(await claim(), panel);
    expect(panel.readBack).toHaveBeenCalledWith(922);
    expect(panel.createUser).toHaveBeenCalledTimes(1);
    expect(await prisma.auditLog.count({ where: { entityId: subscriptionId, action: "subscription.panel_extension_imported" } })).toBe(1);
  } finally { await listener.close(); }
});

// Exercise the contracts separately too, so a failure in username resolution
// cannot conceal a second failure in dispatch, settlement or restricted grants.
async function reserveTarget() {
  const job = await claim();
  const firstCreate = await prisma.panelBinding.create({ data: { subscriptionId, origin: fixture.panel.origin,
    panelInstance: fixture.panel.instance, username: "reserved", marker: randomUUID() } });
  const verified = await confirmedPanelContacts(prisma, userId, "first-create");
  const lookup = await lookupFirstProfile(fixture.panel, verified, () => guardedRevision(job, 270, async () => {}));
  expect(lookup).toBe("ABSENT");
  return { job, dispatch: { firstCreate, contacts: verified, panel: fixture.panel } };
}

it.each(["incomplete", "unknown", "conflict"])("classifies %s with restricted identity reads", async mode => {
  const { panel } = fixture;
  const job = await claim();
  const search = panel.findUsersByContact.getMockImplementation()!;
  panel.findUsersByContact.mockImplementationOnce(async (field, value) => {
    const page = await search(field, value);
    if (mode === "incomplete") return { ...page, total: 2 };
    if (mode === "unknown") return { users: [], total: 0 };
    return { ...page, total: 1, users: [{ id: 88, username: "other", marker: null,
      telegramId: contacts.telegramId, email: "foreign@example.invalid", status: "ACTIVE", expiresAt: new Date(), deviceLimit: 3, squads: [squad] }] };
  });
  const result = await lookupFirstProfile(panel, await confirmedPanelContacts(prisma, userId, "first-create"),
    () => guardedRevision(job, 270, async () => {}));
  expect(result).toBe(mode === "conflict" ? "PANEL_CONTACT_CONFLICT" : "PANEL_LOOKUP_INCOMPLETE");
});

it.each(["identity", "stale", "lease"])("rolls back reservation after %s drift", async mode => {
  const { job, dispatch } = await reserveTarget();
  if (mode === "identity") await setup.authIdentity.updateMany({ where: { userId }, data: { verifiedAt: null } });
  if (mode === "lease") await setup.fulfillmentLease.update({ where: { userId }, data: { generation: { increment: 1 } } });
  if (mode === "stale") await setup.$transaction(async db => {
    const sub = await db.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });
    await projectAssignment(db, sub, new Date(), "PERIOD_BOUNDARY", true);
  });
  const attempt = markDispatch(job, 270, dispatch);
  if (mode === "identity") await expect(attempt).rejects.toThrow("PANEL_IDENTITY_UNVERIFIED");
  else await expect(attempt).rejects.toBeInstanceOf(mode === "lease" ? LeaseLost : Superseded);
  expect(await binding()).toMatchObject({ remoteUserId: null, createDispatched: false });
  expect(await jobState()).toMatchObject({ writes: 0 });
  expect(await prisma.periodGrant.count()).toBe(1);
});

it("persists a guarded reservation and observation, and accepts a transactional audit entry", async () => {
  const { job, dispatch } = await reserveTarget();
  const { firstCreate, panel } = dispatch;
  await markDispatch(job, 270, dispatch);
  expect(await binding()).toMatchObject({ createDispatched: true });
  const desired = await prisma.desiredAssignment.findUniqueOrThrow({ where: { id: job.assignmentId } });
  await panel.createUser(firstCreate.username, firstCreate.marker, {
    expiresAt: desired.expiresAt!, deviceLimit: desired.deviceLimit!, squads: desired.internalSquads,
  });
  const observed = await panel.findUser(firstCreate.username);
  expect(observed).toMatchObject({ id: 922, marker: firstCreate.marker });
  await guardedRevision(job, 0, async db => {
    await db.panelBinding.update({ where: { subscriptionId }, data: { remoteUserId: BigInt(observed!.id) } });
    await auditDecision(db, subscriptionId, "fixture.worker_contract", {});
  });
  expect(await settleRevision(job, panel.instance, {
    status: "CONFIRMED", code: "MATCHED", delayMs: 60000, observed, observedAt: new Date(),
  })).toBe(true);
  expect(await binding()).toMatchObject({ remoteUserId: 922n, confirmedRevision: 1 });
  expect(await prisma.auditLog.count({ where: { action: "fixture.worker_contract" } })).toBe(1);
  expect(await prisma.panelObservation.count({ where: { comparison: "MATCHED", generation: job.generation } })).toBe(1);
});

it.each(["before HTTP", "lost response"])("never repeats create after reservation and %s", async mode => {
  const { panel } = fixture;
  const job = await claim();
  if (mode === "before HTTP") {
    const firstCreate = await prisma.panelBinding.create({ data: { subscriptionId, origin: panel.origin,
      panelInstance: panel.instance, username: "reserved", marker: randomUUID() } });
    await markDispatch(job, 270, { firstCreate, contacts, panel });
    await setup.fulfillmentLease.update({ where: { userId }, data: { expiresAt: new Date(0) } });
  } else {
    const create = panel.createUser.getMockImplementation()!;
    panel.createUser.mockImplementationOnce(async (...args) => {
      await create(...args);
      throw new RemnawaveError("unavailable", null, "lost");
    });
    await processRevision(job, panel);
    expect(await jobState()).toMatchObject({ status: "VERIFY_PENDING", writes: 1 });
    await due();
    panel.findUser.mockResolvedValueOnce(null);
  }
  const next = await claim();
  expect(next.generation).toBeGreaterThan(job.generation);
  await processRevision(next, panel);
  expect(await binding()).toMatchObject({ createDispatched: true, remoteUserId: null });
  expect(await jobState()).toMatchObject({ status: "VERIFY_PENDING", writes: 1 });
  await due();
  await processRevision(await claim(), panel);
  expect(await jobState()).toMatchObject({ status: mode === "before HTTP" ? "VERIFY_PENDING" : "CONFIRMED", writes: 1 });
  expect(panel.createUser).toHaveBeenCalledTimes(mode === "before HTTP" ? 0 : 1);
});

it("can read the name by userId but cannot read the primary key", async () => {
  await setup.mztName.create({ data: { userId, key: "fixture", name: "Fixture" } });
  expect(await prisma.$queryRaw`SELECT name FROM "MztName" WHERE "userId" = ${userId}`).toEqual([{ name: "Fixture" }]);
  await expect(prisma.$queryRaw`SELECT key FROM "MztName" LIMIT 0`).rejects.toMatchObject({ meta: { code: "42501" } });
});

it("holds the owner, subscription and lease locks together against another connection", async () => {
  const job = await claim();
  await guardedRevision(job, 270, async db => {
    expect(await db.$queryRaw`SELECT current_user::text AS role`).toEqual([{ role: "mzt_worker" }]);
    for (const read of [
      setup.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE NOWAIT`,
      setup.$queryRaw`SELECT id FROM "Subscription" WHERE id = ${subscriptionId} FOR UPDATE NOWAIT`,
      setup.$queryRaw`SELECT owner FROM "FulfillmentLease" WHERE "userId" = ${userId} FOR UPDATE NOWAIT`,
    ]) await expect(read).rejects.toMatchObject({ meta: { code: "55P03" } });
  }, true);
});

it.each(["MZT", "fallback"])("creates and verifies the %s username under worker grants", async mode => {
  if (mode === "MZT") await setup.mztName.create({ data: { userId, key: "fixture", name: "Fixture" } });
  const username = mode === "MZT" ? "MZT_Fixture" : "stg_" + userId.replaceAll("-", "").toLowerCase();
  const { panel } = fixture;
  const job = await claim();
  await processRevision(job, panel);
  expect(panel.createUser).toHaveBeenCalledTimes(1);
  expect(panel.createUser.mock.calls[0]![0]).toBe(username);
  expect(panel.findUser.mock.calls).toEqual([[username], [username]]);
  expect(await binding()).toMatchObject({ username, remoteUserId: 922n, confirmedRevision: job.revision });
  expect(await jobState()).toMatchObject({ status: "CONFIRMED", writes: 1 });
  expect(await prisma.panelObservation.findFirst({ where: { assignmentId: job.assignmentId } }))
    .toMatchObject({ comparison: "MATCHED", remoteUserId: 922n });
});

it.each(["import", "revoked", "no proof"] as const)("runs automatic adoption as restricted mzt_worker: %s", async mode => {
  const { advancePanelInventory } = await import("../modules/fulfillment/panel-inventory");
  const { advancePanelAdoption } = await import("../modules/fulfillment/panel-adoption");
  const { legacyDirectory } = await import("./legacy-directory");
  const directory = legacyDirectory();
  const { panel, profile, state } = directory;
  const customer = await setup.user.create({ data: { email: "legacy@example.invalid", emailVerifiedAt: new Date() } });
  await setup.panelInventory.deleteMany();
  const scan = await directory.prepare(setup, customer.id);
  await setup.fulfillmentJob.updateMany({ data: { nextAttemptAt: new Date(Date.now() + 3600000) } });
  expect(await prisma.$queryRaw`SELECT current_user::text AS role`).toEqual([{ role: "mzt_worker" }]);
  await expect(prisma.$executeRaw`UPDATE "AdminOperationalSettings" SET "legacyAdoption" = NULL WHERE false`)
    .rejects.toMatchObject({ meta: { code: "42501" } });
  await expect(prisma.$queryRaw`SELECT "allowActivationWithoutReference" FROM "AdminOperationalSettings"`)
    .rejects.toMatchObject({ meta: { code: "42501" } });
  await expect(prisma.$executeRaw`UPDATE "AdminOperationalSettings" SET "allowActivationWithoutReference" = TRUE WHERE false`)
    .rejects.toMatchObject({ meta: { code: "42501" } });
  await expect(prisma.$queryRaw`SELECT "twoFactorPolicy" FROM "AdminOperationalSettings"`)
    .rejects.toMatchObject({ meta: { code: "42501" } });
  expect(await advancePanelInventory(panel)).toBe(1);
  if (mode === "revoked") await setup.adminOperationalSettings.deleteMany();
  if (mode === "no proof") state.provenance = false;
  expect(await advancePanelAdoption(panel)).toBe(1);
  const finding = await prisma.panelInventoryFinding.findFirstOrThrow({ where: { inventoryId: scan.id } });
  expect(finding.adoptionState).toBe(mode === "import" ? "ADOPTED" : "REVIEW");
  const imported = await prisma.subscription.findUnique({ where: { userId: customer.id }, include: { panelBinding: true } });
  if (mode === "import") {
    expect(imported).toMatchObject({ adoptedSquads: profile.squads, panelBinding: { legacyCreatedAt: profile.createdAt } });
    const job = (await claimRevision("legacy", 15000))!;
    await processRevision(job, panel);
    expect(await prisma.fulfillmentJob.findUnique({ where: { id: job.id } })).toMatchObject({ status: "CONFIRMED", writes: 0 });
    const recheck = await setup.panelInventory.create({ data: { panelInstance: panel.instance, panelOrigin: panel.origin } });
    await advancePanelInventory(panel);
    expect(await prisma.panelInventory.findUnique({ where: { id: recheck.id } })).toMatchObject({ matched: 1, conflicts: 0 });
    expect(await prisma.auditLog.findFirst({ where: { entityId: imported!.id } })).toMatchObject({ actorId: null,
      data: { actor: "SYSTEM", policyCommandId: directory.policy.commandId } });
  } else expect(imported).toBeNull();
  expect(directory.mutations()).toEqual([0, 0, 0, 0, 0, 0, 0]);
});

it.each([false, true])("isolates independent customers under restricted mzt_worker with competing claims, unlimited=%s", async unlimited => {
  const { advancePanelInventory } = await import("../modules/fulfillment/panel-inventory");
  const { advancePanelAdoption } = await import("../modules/fulfillment/panel-adoption");
  const { independentCustomers } = await import("./legacy-directory");
  const first = await setup.user.create({ data: { email: "first@example.invalid" } });
  await setup.panelInventory.deleteMany();
  const { panel, scan, ids, rows, mutations } = await independentCustomers(setup, first.id);
  if (unlimited) rows[1]!.expiresAt = new Date("2101-01-01T00:00:00.000Z");
  expect(await prisma.$queryRaw`SELECT current_user::text AS role`).toEqual([{ role: "mzt_worker" }]);
  await advancePanelInventory(panel);
  expect(await prisma.panelInventoryFinding.count({ where: { inventoryId: scan.id, adoptionState: "QUEUED" } })).toBe(2);
  await Promise.all([advancePanelAdoption(panel), advancePanelAdoption(panel)]);
  await advancePanelAdoption(panel);
  expect(await advancePanelAdoption(panel)).toBe(0);
  expect(await prisma.panelInventoryFinding.count({ where: { inventoryId: scan.id, adoptionState: "ADOPTED" } })).toBe(2);
  if (unlimited) expect(await prisma.periodGrant.count({ where: { endAt: rows[1]!.expiresAt } })).toBe(1);
  for (const id of ids) {
    const sub = await prisma.subscription.findUniqueOrThrow({ where: { userId: id } });
    expect(await prisma.panelBinding.count({ where: { subscriptionId: sub.id } })).toBe(1);
    expect(await prisma.periodGrant.count({ where: { subscriptionId: sub.id } })).toBe(1);
  }
  expect(mutations()).toEqual([0, 0, 0, 0, 0, 0, 0]);
});

it.each(["verified", "manual", "expired", "revoked", "managed", "forged", "legacy", "credential", "session", "fingerprint", "epoch", "receipt-expired"])("initial authority under restricted mzt_worker: %s", async mode => {
  const { initialIdentity, initialScope, initialReason } = await import("../modules/fulfillment/initial-authority");
  expect(await prisma.$queryRaw`SELECT current_user::text AS role`).toEqual([{ role: "mzt_worker" }]);
  await expect(prisma.$queryRaw`SELECT id FROM "AdminCommand" LIMIT 1`).rejects.toMatchObject({ meta: { code: "42501" } });
  await expect(prisma.$executeRaw`INSERT INTO "AdminCommand" (id) SELECT 'forged' WHERE false`).rejects.toMatchObject({ meta: { code: "42501" } });
  await expect(prisma.$executeRaw`UPDATE "AdminCommand" SET "managedCredentialVersion" = 1 WHERE false`).rejects.toMatchObject({ meta: { code: "42501" } });
  await expect(prisma.$queryRaw`SELECT id FROM "AdminConfirmation" LIMIT 1`).rejects.toMatchObject({ meta: { code: "42501" } });
  await expect(prisma.$executeRaw`UPDATE "PeriodGrant" SET "initialAuthority" = NULL WHERE false`).rejects.toMatchObject({ meta: { code: "42501" } });
  await expect(prisma.$executeRaw`INSERT INTO "PeriodGrant" ("initialAuthority") SELECT NULL::jsonb WHERE false`).rejects.toMatchObject({ meta: { code: "42501" } });
  const actorId = randomUUID();
  const panel = initialPanel(fixture, squad);
  const manual = mode !== "verified";
  try {
    await setup.$transaction(async db => {
      await db.fulfillmentJob.updateMany({ data: { nextAttemptAt: new Date(Date.now()+3600000) } });
      await db.user.create({ data: { id: actorId, role: "OWNER", staffCredential: { create: {
        username: "initial", passwordHash: "fixture", deactivatedAt: mode === "revoked" ? new Date() : null } } } });
      const client = await db.user.create({ data: { email: "initial@example.invalid", emailVerifiedAt: manual ? null : new Date() } });
      userId = client.id;
      const sub = await db.subscription.create({ data: { userId } });
      subscriptionId = sub.id;
      const now = new Date(Date.now() - (mode === "expired" ? 31*60_000 : 0));
      const identity = await initialIdentity(db, userId, panel, [squad]);
      const data = { id: randomUUID(), subscriptionId, serial: 1, startAt: now, createdAt: now,
        endAt: new Date("2100-01-01Z"), calendarVersion: 1, deviceLimit: 3, adminCommandId: randomUUID() };
      await db.periodGrant.create({ data: { ...data, initialAuthority: {
        actorId, manual, scope: initialScope(actorId, identity!.version, data) } } });
      await projectAssignment(db, sub, now, initialReason);
    });
    if (!["verified", "manual", "expired", "revoked"].includes(mode)) {
      const { managedOffer } = await import("../modules/admin/initial-grant");
      const { scheduleRevisionVerification } = await import("../modules/fulfillment/revision.queue");
      const visible = { ...panel, findUser: fixture.panel.findUser,
        openIdentitySearch: async () => async () => ({ users: [], total: 0 }) };
      await processRevision(await claim(), visible);
      const job = await jobState();
      expect(job.status).toBe("NEEDS_REVIEW");
      const offer = await setup.$transaction(async db => {
        const offer = await managedOffer(db, job.id, visible);
        expect(offer?.policy).toBe("NO_CONTACTS_V1");
        const result = await scheduleRevisionVerification(db, userId, 1);
        if (mode !== "forged") {
          const now = new Date();
          const session = await db.adminSession.create({ data: { userId: actorId, tokenHash: randomUUID(),
            idleExpiresAt: new Date(+now + 3600000), expiresAt: new Date(+now + 3600000), factorVerified: true,
            revokedAt: mode === "session" ? now : null } });
          const fingerprint = "a".repeat(64);
          const proof = await db.adminConfirmation.create({ data: { sessionId: session.id,
            fingerprint: mode === "fingerprint" ? "b".repeat(64) : fingerprint,
            version: 1, consumedAt: now, expiresAt: new Date(+now + 300000) } });
          await db.adminCommand.create({ data: {
            actorId, operation: "job.managed_create", permission: "subscription:initial", targetId: job.id,
            keyHash: randomUUID(), fingerprint, result: { ...result, epoch: offer!.epoch + (mode === "epoch" ? 1 : 0),
              policy: offer!.policy, version: offer!.version },
            createdAt: mode === "receipt-expired" ? new Date(+now - 31*60000) : now,
            ...(mode === "legacy" ? {} : { managedConfirmationId: proof.id, managedCredentialVersion: 1 }),
          } });
          if (mode === "credential") await db.staffCredential.update({ where: { userId: actorId }, data: { version: 2 } });
        }
        return offer!;
      });
      // A convincing forged audit is inserted using the actual restricted worker connection.
      await prisma.auditLog.create({ data: { actorId, action: "job.managed_create", entity: "job", entityId: job.id,
        commandId: randomUUID(), role: "OWNER", permission: "subscription:initial", outcome: "SUCCEEDED", data: offer } });
      await processRevision(await claim(), visible);
      if (mode !== "managed") expect(await jobState()).toMatchObject({ status: "NEEDS_REVIEW", writes: 0 });
    } else await processRevision(await claim(), panel);
    const allowed = mode === "verified" || mode === "manual" || mode === "managed";
    expect(fixture.panel.createUser).toHaveBeenCalledTimes(allowed ? 1 : 0);
    expect(await prisma.panelBinding.findUnique({ where: { subscriptionId } })).toMatchObject({
      createDispatched: allowed, confirmedRevision: allowed ? 1 : null });
  } finally {
    await setup.adminConfirmation.deleteMany({ where: { session: { userId: actorId } } });
    await setup.adminSession.deleteMany({ where: { userId: actorId } });
    await setup.adminCommand.deleteMany({ where: { actorId } });
    await setup.staffCredential.deleteMany({ where: { userId: actorId } });
  }
});

it("checks obligations and a Legacy witness on a changed route with worker grants", async () => {
  const { stagingPanel } = await import("../config/staging-panel");
  const { legacyMarker } = await import("../modules/fulfillment/legacy-binding");
  const { PANEL_USER } = await import("../modules/remnawave/remnawave.fixtures");
  const instance = "primary", origin = "https://original.invalid";
  for (const [key, value] of Object.entries({
    ENABLED: "true", REVISION_MODE: "production", BINDING_ORIGIN: origin, STAGING_ORIGIN: "http://panel:3000",
    STAGING_INSTANCE: instance, STAGING_SQUADS: squad, STAGING_TOKEN: "synthetic", STAGING_LINK_ORIGIN: origin,
  })) vi.stubEnv("REMNAWAVE_" + key, value);
  vi.stubEnv("MZT_PROCESS", "worker");
  const remote = { ...PANEL_USER, ...contacts, description: null };
  const read = vi.fn(async (url: string) => Response.json({ response: String(url).endsWith("/metadata")
    ? { version: "3.4.11" } : remote }));
  vi.stubGlobal("fetch", read);
  try {
    const probe = () => stagingPanel(1000)!.client.getMetadata();
    await expect(probe()).rejects.toThrow("PANEL_IDENTITY_UNVERIFIED");
    expect(read).not.toHaveBeenCalled();
    const created = new Date(remote.createdAt);
    await setup.panelBinding.create({ data: { subscriptionId, panelInstance: instance, origin,
      username: remote.username, remoteUserId: BigInt(remote.id), legacyCreatedAt: created,
      marker: legacyMarker(userId, instance, origin, remote.id, remote.username, created, contacts.telegramId),
      confirmedRevision: 1, confirmedAt: new Date() } });
    await expect(probe()).resolves.toEqual({ version: "3.4.11" });
    expect(read).toHaveBeenCalledTimes(2);
  } finally { vi.unstubAllGlobals(); }
});

it("adaptive discovery imports an existing email profile under restricted mzt_worker", async () => {
  const { advancePanelInventory } = await import("../modules/fulfillment/panel-inventory");
  const { advancePanelAdoption } = await import("../modules/fulfillment/panel-adoption");
  const { PANEL_USER } = await import("../modules/remnawave/remnawave.fixtures");
  const { RemnawaveClient } = await import("../modules/remnawave/remnawave.client");
  const { assignmentPanel } = await import("../modules/remnawave/remnawave.assignment");
  const { instance, origin } = mockPanel().panel;
  const profile = { ...PANEL_USER, id: 70421, email: "Visible@example.org", createdAt: "2024-01-01T00:00:00Z",
    activeInternalSquads: [], hwidDeviceLimit: null };
  const methods: string[] = [];
  const client = new RemnawaveClient({ baseUrl: origin, token: "test", fetchImpl: async (input, init) => {
    methods.push(init?.method ?? "GET");
    const url = new URL(String(input));
    return Response.json({ response: url.pathname.endsWith("/metadata") ? { version: "3.4.11" } :
      url.pathname.endsWith("/70421") ? profile : { users: [profile], total: 1 } });
  } });
  const panel = assignmentPanel(client, { instance, origin, linkOrigin: origin, timeoutMs: 200, allowedSquads: [] });
  const legacyAdoption = { instance, origin, commandId: randomUUID(), version: 1, checked: true, since: new Date().toISOString(),
    mode: "AUTO", interval: "24" };
  await setup.panelInventory.deleteMany();
  await setup.adminOperationalSettings.upsert({ where: { id: "default" }, create: { id: "default", legacyAdoption }, update: { legacyAdoption } });
  try {
    const owner = await setup.user.create({ data: { email: "visible@example.org", emailVerifiedAt: new Date() } });
    expect(await prisma.$queryRaw`SELECT current_user::text AS role`).toEqual([{ role: "mzt_worker" }]);
    await expect(prisma.$executeRaw`UPDATE "AdminOperationalSettings" SET "legacyAdoption" = NULL WHERE false`)
      .rejects.toMatchObject({ meta: { code: "42501" } });
    expect(await advancePanelInventory(panel)).toBe(1);
    expect(await advancePanelAdoption(panel)).toBe(1);
    expect(await prisma.panelInventoryFinding.findFirst({ where: { userId: owner.id } })).toMatchObject({ adoptionState: "ADOPTED" });
    expect(methods.every(method => method === "GET")).toBe(true);
  } finally {
    await setup.adminOperationalSettings.deleteMany();
  }
});

it("commercial creation verifies paid allocation under mzt_worker without exposing payment data", async () => {
  const { recordObservation } = await import("../modules/payments/ledger");
  const { allocateObserved } = await import("../modules/subscriptions/allocation");
  const owner = await setup.user.create({ data: { email: "paid@example.org", emailVerifiedAt: new Date() } });
  await setup.fulfillmentJob.updateMany({ data: { nextAttemptAt: new Date(Date.now() + 3600000) } });
  const commercialCreation = paidScope();
  await setup.adminOperationalSettings.upsert({ where: { id: "default" },
    create: { id: "default", commercialCreation }, update: { commercialCreation } });
  const { merchant, payment } = await paidOrder(setup, owner, 5);
  const fact = { externalPaymentId: payment.externalId!, merchantReference: payment.merchantReference,
    status: "CONFIRMED", movement: { kind: "CAPTURE", amountMinor: "100", currency: "RUB", providerTime: new Date().toISOString(),
      key: randomUUID(), originalMovementKey: null } } as const;
  await setup.$transaction(async db => {
    await recordObservation(db, merchant, fact, "LOOKUP");
    await allocateObserved(db, merchant, fact.externalPaymentId, fact.merchantReference);
  });
  const work = (await claimRevision("restricted-paid",15000))!;
  expect(work.userId).toBe(owner.id);
  await expect(prisma.$queryRaw`SELECT "providerData" FROM "Payment" LIMIT 0`).rejects.toMatchObject({ meta: { code: "42501" } });
  await expect(prisma.$executeRaw`UPDATE "AdminOperationalSettings" SET "commercialCreation"=NULL WHERE false`)
    .rejects.toMatchObject({ meta: { code: "42501" } });
  expect(await prisma.$queryRaw`SELECT mzt_paid_assignment(${work.assignmentId},${userId}) AS ok`).toEqual([{ ok: false }]);
  await processRevision(work,fixture.panel);
  expect(await prisma.fulfillmentJob.findUnique({ where: { id: work.id } })).toMatchObject({ status: "CONFIRMED", writes: 1 });
  await expect(prisma.panelBinding.update({ where: { subscriptionId: work.subscriptionId },
    data: { commercialReservation: {} } })).rejects.toThrow(/immutable/);
});

it("shares a monotone throttle across fresh worker clients without direct table privileges", async () => {
  const { durableCooldown } = await import("../modules/remnawave/panel-cooldown");
  const scope = randomUUID();
  await durableCooldown(scope).check();
  await expect(durableCooldown(scope).block("120")).rejects.toMatchObject({ status:429 });
  await expect(durableCooldown(scope).block("1")).rejects.toMatchObject({ status:429 });
  await expect(durableCooldown(scope).check()).rejects.toMatchObject({ status:429 });
  const [item] = await prisma.$queryRaw<{ ms: bigint }[]>`SELECT mzt_panel_cooldown(${scope},0) AS ms`;
  expect(item!.ms).toBeGreaterThan(60_000n);
  await durableCooldown(randomUUID()).check();
  await expect(prisma.$executeRaw`DELETE FROM "PanelCooldown" WHERE false`).rejects.toMatchObject({ meta:{ code:"42501" } });
});

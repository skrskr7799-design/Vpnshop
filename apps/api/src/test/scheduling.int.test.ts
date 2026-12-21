import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { env } from "../config/env";
import { BackgroundWake } from "../lib/background";
import { prisma } from "../lib/prisma";
import { wakePublication, wakeWorker } from "../lib/wake";
import { publishCandidates } from "../modules/commerce/offer-publications";
import { createFulfillmentWorker } from "../modules/fulfillment/fulfillment.worker";
import { claimRevision } from "../modules/fulfillment/revision.queue";
import { publicationWindow, workerMaintenance } from "../modules/fulfillment/worker-schedule";
import { deliverNext, enqueueMail, mailSchedule } from "../modules/mail/outbox";
import { resetDatabase } from "./db";

beforeEach(async () => { await resetDatabase(); });

const worker = () => createFulfillmentWorker({
  scheduled: true, internalSquadUuids: [], log: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
});
const until = (check: () => Promise<void> | void, timeout = 2000) => vi.waitFor(check, { timeout, interval: 30 });

async function publisher() {
  const owner = await prisma.user.create({ data: { role: "OWNER" } });
  await prisma.staffCredential.create({ data: { userId: owner.id, username: "scheduler", passwordHash: "fixture" } });
  return async (delay: number, notify = true) => prisma.$transaction(async tx => {
    const plan = await tx.plan.create({ data: { code: randomUUID(), name: "Scheduled", deviceLimit: 3 } });
    const entry = await tx.offerPublication.create({ data: {
      planId: plan.id, planRevision: plan.revision, actorId: owner.id, name: plan.name, deviceLimit: 3,
      durationMonths: 1, currency: "RUB", amountMinor: 15000, dueAt: new Date(Date.now() + delay),
    } });
    if (notify) await wakePublication(tx);
    return entry;
  });
}

it("commits hints atomically, ignores rollback and catches concurrent commits before sleeping", async () => {
  const listener = new BackgroundWake("mzt_worker_wake", vi.fn());
  const signal = vi.spyOn(listener, "signal");
  try {
    await listener.connect();
    expect(listener.listening).toBe(true);
    signal.mockClear();
    listener.beginScan();
    await expect(prisma.$transaction(async tx => {
      await wakeWorker(tx);
      throw new Error("ROLLBACK_FIXTURE");
    })).rejects.toThrow("ROLLBACK_FIXTURE");
    await prisma.$transaction(async tx => {
      await wakeWorker(tx);
      await wakeWorker(tx);
      expect(signal).not.toHaveBeenCalled();
    });
    await until(() => { expect(signal).toHaveBeenCalledTimes(1); });
    await listener.wait(30_000);
  } finally { await listener.close(); }
});

it("advances an earlier deadline, drains concurrent commits once and catches a missed hint", async () => {
  const publish = await publisher();
  const later = await publish(60_000, false);
  const consumer = worker();
  consumer.start();
  try {
    await until(() => { expect(consumer.status()).toMatchObject({ listener: "listening", ready: true }); });
    const earlier = await publish(400);
    await until(async () => {
      const row = await prisma.offerPublication.findUniqueOrThrow({ where: { id: earlier.id } });
      expect(row.status).toBe("PUBLISHED");
      expect(+row.finishedAt!).toBeGreaterThanOrEqual(+earlier.dueAt);
    });
    for (let i = 0; i < 3; i++) await Promise.all(Array.from({ length: 4 }, () => publish(-100)));
    await until(async () => { expect(await prisma.offerVersion.count()).toBe(13); });
    await publish(-100, false);
    await until(async () => { expect(await prisma.offerVersion.count()).toBe(14); }, 4500);
    expect(await prisma.offerPublication.findUnique({ where: { id: later.id } })).toMatchObject({ status: "SCHEDULED" });
    expect(await prisma.auditLog.count({ where: { action: "plan.scheduled_publication" } })).toBe(14);
  } finally { await consumer.stop(); }
  expect(consumer.status().ready).toBe(false);
});

it("backs off from a locked due publication and resumes on the next scan", async () => {
  const publish = await publisher();
  const row = await publish(-100);
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "Plan" WHERE id = ${row.planId} FOR UPDATE`;
    const scan = await workerMaintenance(false, () => false);
    expect(scan.processed).toBe(0);
    expect(scan.delay).toBe(Infinity);
  });
  expect((await workerMaintenance(false, () => false)).processed).toBe(1);
});

it("uses outbox deadlines, keeps encrypted payloads and respects retries, leases and expiry", async () => {
  const original = env.MAIL_QUEUE_KEY;
  env.MAIL_QUEUE_KEY = Buffer.alloc(32, 9).toString("base64");
  const listener = new BackgroundWake("mzt_mail_wake", vi.fn());
  try {
    await listener.connect();
    listener.beginScan();
    expect(await mailSchedule()).toBe(Infinity);
    const mail = { to: "someone@example.invalid", subject: "test", text: "secret fixture" };
    await prisma.$transaction(tx => enqueueMail(tx, mail, new Date(Date.now() + 180_000)));
    await listener.wait(30_000);
    expect(await mailSchedule()).toBeLessThanOrEqual(0);
    const row = await prisma.notificationOutbox.findFirstOrThrow();
    expect(row.payload).not.toContain(mail.text);
    await expect(deliverNext(async () => { throw new Error("temporary"); })).rejects.toThrow("NOTIFICATION_DELIVERY_RETRY");
    expect(await mailSchedule()).toBeGreaterThan(50_000);
    await prisma.notificationOutbox.update({ where: { id: row.id }, data: {
      dueAt: new Date(0), leaseUntil: new Date(Date.now() + 30_000),
    } });
    expect(await mailSchedule()).toBeGreaterThan(20_000);
    expect(await deliverNext(vi.fn())).toBe(false);
    await prisma.notificationOutbox.update({ where: { id: row.id }, data: { leaseUntil: null } });
    const send = vi.fn(async () => {});
    expect(await deliverNext(send)).toBe(true);
    expect(send).toHaveBeenCalledWith(mail, row.id);
    await prisma.$transaction(tx => enqueueMail(tx, mail, new Date(0)));
    expect(await deliverNext(send)).toBe(false);
    expect(send).toHaveBeenCalledTimes(1);
    expect(await mailSchedule()).toBe(Infinity);
  } finally {
    env.MAIL_QUEUE_KEY = original;
    await listener.close();
  }
});

it("serves the database through fallback when only the dedicated connection fails", async () => {
  const publish = await publisher();
  const consumer = worker();
  // The already-initialized Prisma client retains the disposable database URL.
  vi.stubEnv("DATABASE_URL", "");
  try {
    consumer.start();
    await until(() => { expect(consumer.status()).toMatchObject({ listener: "fallback", ready: true }); });
    const offer = await publish(-10);
    await until(async () => {
      expect(await prisma.offerPublication.findUnique({ where: { id: offer.id } })).toMatchObject({ status: "PUBLISHED" });
    }, 4500);
    expect(consumer.status()).toMatchObject({ listener: "fallback", ready: true });
    vi.unstubAllEnvs();
    await until(() => { expect(consumer.status().listener).toBe("listening"); }, 5000);
  } finally {
    vi.unstubAllEnvs();
    await consumer.stop();
  }
});

it("stops between claims and catches up committed backlog on a fresh subscription", async () => {
  const publish = await publisher();
  const candidates = await Promise.all(Array.from({ length: 4 }, () => publish(-100)));
  let claims = 0;
  // Shutdown arrives between the first and second transaction in this batch.
  expect(await publishCandidates(candidates, () => ++claims > 1)).toBe(1);
  expect(await prisma.offerVersion.count()).toBe(1);
  const next = worker();
  next.start();
  try {
    await until(async () => { expect(await prisma.offerVersion.count()).toBe(4); });
    expect(await prisma.auditLog.count({ where: { action: "plan.scheduled_publication" } })).toBe(4);
  } finally { await next.stop(); }
});

it("batches only a dense offer stream and leaves revision and catch-up hints immediate", () => {
  vi.useFakeTimers();
  try {
    const offers = publicationWindow();
    expect(offers.coalesce("p")).toBe(false);
    expect(offers.delay(400)).toBe(400);
    vi.advanceTimersByTime(500);
    expect(offers.coalesce("p")).toBe(false);
    expect(offers.delay(100)).toBe(100);
    vi.advanceTimersByTime(500);
    expect(offers.coalesce("p")).toBe(false);
    expect(offers.coalesce("p")).toBe(true);
    expect(offers.coalesce("")).toBe(false);
    expect(offers.delay(10)).toBe(Infinity);
    vi.advanceTimersByTime(3001);
    expect(offers.coalesce("p")).toBe(false);
    expect(offers.delay(10)).toBe(10);
  } finally { vi.useRealTimers(); }
});

it("bounds expiry cleanup and never dispatches expired or exhausted mail", async () => {
  const expiresAt = new Date(Date.now() + 300_000);
  const send = vi.fn();
  await prisma.notificationOutbox.createMany({ data: [
    ...Array.from({ length: 257 }, () => ({ payload: "expired", expiresAt: new Date(0) })),
    { payload: "exhausted", expiresAt, attempts: 6, dueAt: new Date(0), leaseUntil: null },
  ] });
  expect(await mailSchedule()).toBeLessThanOrEqual(0);
  expect(await deliverNext(send)).toBe(false);
  expect(await prisma.notificationOutbox.count()).toBe(2);
  expect(await mailSchedule()).toBeLessThanOrEqual(0);
  expect(await deliverNext(send)).toBe(false);
  expect(await prisma.notificationOutbox.count()).toBe(1);
  expect(await mailSchedule()).toBeGreaterThan(250_000);
  expect(send).not.toHaveBeenCalled();
});

it("skips a locked prefix, obsolete revisions and future jobs without starving concurrent claims", async () => {
  const rows = Array.from({ length: 132 }, (_, i) => ({ id: "rm" + String(i).padStart(3, "0") }));
  await prisma.user.createMany({ data: rows });
  await prisma.subscription.createMany({ data: rows.map(({ id }) => ({ id, userId: id, revision: 2 })) });
  const assignments = rows.flatMap(({ id }) => [1, 2].map(revision => ({
    id: id + revision, subscriptionId: id, revision, enabled: false, reason: "PERIOD_BOUNDARY", createdAt: new Date(),
  })));
  await prisma.desiredAssignment.createMany({ data: assignments });
  await prisma.fulfillmentJob.createMany({ data: assignments.map(({ id, revision }) => ({
    id, assignmentId: id, nextAttemptAt: new Date(id === "rm1312" ? Date.now() + 90_000 : revision === 1 ? 0 : 1000),
    status: revision === 1 ? "PENDING" as const : "CONFIRMED" as const,
  })) });
  await prisma.$transaction(async db => {
    await db.$queryRaw`SELECT id FROM "Subscription" WHERE id < 'rm129' FOR UPDATE`;
    const claimed = await Promise.all(["left", "right"].map(owner => claimRevision(owner, 90_000, true)));
    expect(claimed.map(job => job?.id).sort()).toEqual(["rm1292", "rm1302"]);
    expect(await claimRevision("other", 90_000, true)).toBeNull();
  });
  expect((await claimRevision("released", 90_000, true))?.id).toBe("rm0002");
});

it("keeps calendar and publication work live during a durable panel cooldown", async () => {
  const { durableCooldown } = await import("../modules/remnawave/panel-cooldown");
  const { RemnawaveClient } = await import("../modules/remnawave/remnawave.client");
  const { assignmentPanel } = await import("../modules/remnawave/remnawave.assignment");
  const instance = randomUUID(), origin = "https://example.invalid";
  await expect(durableCooldown(instance).block("120")).rejects.toMatchObject({ status:429 });
  const fetchImpl = vi.fn();
  const client = new RemnawaveClient({ baseUrl:origin, token:"fixture", cooldown:durableCooldown(instance),
    installation:{instance,squads:[]}, fetchImpl });
  const log = { info:vi.fn(),warn:vi.fn(),error:vi.fn() };
  const consumer = createFulfillmentWorker({ scheduled:true, internalSquadUuids:[], log,
    panel:assignmentPanel(client,{instance,origin,linkOrigin:origin,timeoutMs:500,allowedSquads:[]}),
    panelReady:()=>client.readiness!.check(log) });
  const publish = await publisher();
  await publish(-100);
  const owner = await prisma.user.create({ data:{} });
  await prisma.subscription.create({ data:{ userId:owner.id,nextBoundaryAt:new Date(0) } });
  expect(await consumer.tick()).toBe(2);
  expect(await prisma.offerVersion.count()).toBe(1);
  expect(await prisma.fulfillmentLease.count()).toBe(0);
  expect(fetchImpl).not.toHaveBeenCalled();
  await consumer.stop();
});

it("stops at an ambiguous SMTP result, recovers eligible mail and drains before shutdown", async () => {
  const { mailTurn } = await import("../lib/periodic");
  const original = env.MAIL_QUEUE_KEY;
  env.MAIL_QUEUE_KEY = Buffer.alloc(32,9).toString("base64");
  try {
    const sent: string[] = [];
    for (const subject of ["a","b","c","d"]) {
      await prisma.$transaction(tx => enqueueMail(tx,{to:"mail@example.invalid",subject,text:"fixture"},new Date(Date.now()+300_000)));
      await prisma.notificationOutbox.updateMany({where:{dueAt:{gt:new Date(1000)}},data:{dueAt:new Date(subject.charCodeAt(0))}});
    }
    await expect(mailTurn(check=>deliverNext(async mail=>{
      sent.push(mail.subject);
      if (mail.subject==="b") throw new Error("lost reply");
    },check),()=>false,4,performance.now())).rejects.toThrow("NOTIFICATION_DELIVERY_RETRY");
    expect(sent).toEqual(["a","b"]);
    expect(await deliverNext(vi.fn(),()=>false)).toBe(false);
    let stopping=false;
    await mailTurn(check=>deliverNext(async mail=>{ stopping=true; await Promise.resolve(); sent.push(mail.subject); },check),
      ()=>stopping,4,performance.now());
    expect(sent).toEqual(["a","b","c"]);
    await mailTurn(check=>deliverNext(async mail=>{ sent.push(mail.subject); },check),()=>false,4,performance.now());
    expect(sent).toEqual(["a","b","c","d"]);
    expect(await prisma.notificationOutbox.findMany()).toMatchObject([{ attempts:1,leaseId:null }]);
    // Simulate a stopped sender after claim. Only its expired lease may be recovered.
    await prisma.notificationOutbox.updateMany({ data: { attempts:2, leaseId:randomUUID(), leaseUntil:new Date(0), dueAt:new Date(0) } });
    await prisma.$transaction(tx=>enqueueMail(tx,{to:"mail@example.invalid",subject:"e",text:"fixture"},new Date(Date.now()+300_000)));
    const { PermanentMailError } = await import("../modules/mail/outbox");
    await expect(mailTurn(check=>deliverNext(async mail=>{
      sent.push(mail.subject);
      throw new PermanentMailError();
    },check),()=>false,4,performance.now())).rejects.toThrow("NOTIFICATION_DELIVERY_REJECTED");
    expect(sent).toEqual(["a","b","c","d","b"]);
    expect(await prisma.notificationOutbox.findMany()).toMatchObject([{ attempts:0,leaseId:null }]);
  } finally { env.MAIL_QUEUE_KEY=original; }
});

import { BackgroundWake } from "../../lib/background";
import { publicationWindow, workerMaintenance } from "./worker-schedule";
import { randomUUID } from "node:crypto";
import { DEFAULT_LEASE_MS, MAX_HEARTBEAT_INTERVAL_MS, MAX_JOBS_PER_TICK, POLL_INTERVAL_MS } from "./fulfillment.constants";
import { processJob, type ProcessorDeps } from "./fulfillment.processor";
import { claimNextJob, LeaseLost, renewLease, renewOwnedLease, rescheduleJob } from "./fulfillment.queue";

import type { AssignmentPanel } from "../remnawave/remnawave.assignment";
import { processRevision } from "./revision.processor";
import { scheduleIdentityDiscovery } from "./panel-discovery";
import { advancePanelAdoption } from "./panel-adoption";
import { advancePanelInventory } from "./panel-inventory";
import { processPanelAccess } from "./panel-access-actions";
import { claimRevision } from "./revision.queue";

export type WorkerOptions = Omit<ProcessorDeps, "api"> & { api?: ProcessorDeps["api"] } & { scheduled?: boolean; pollIntervalMs?: number; leaseMs?: number; maintenance?: () => Promise<number>; panel?: AssignmentPanel; panelReady?: () => Promise<boolean>; waitForSquadProfile?: boolean };
export type FulfillmentWorker = ReturnType<typeof createFulfillmentWorker>;

export function createFulfillmentWorker(options: WorkerOptions) {
  const owner = randomUUID();
  const pollMs = options.pollIntervalMs ?? POLL_INTERVAL_MS;
  const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
  const heartbeatMs = Math.min(MAX_HEARTBEAT_INTERVAL_MS, Math.floor(leaseMs / 3));
  let stopping = false;
  let loop: Promise<void> | undefined;
  const publications = publicationWindow();
  let nextPaused = 0;
  const wake = new BackgroundWake("mzt_worker_wake", () => {
    nextPaused = 0;
    options.log.warn({ reasonCode: "WORKER_LISTEN_FALLBACK" }, "Using bounded polling");
  }, hint => {
    if (hint === "paused") nextPaused = 0;
    return publications.coalesce(hint);
  });
  let nextDelay = pollMs;
  let idleDelay = pollMs;
  let pausedAfter: string | undefined;
  let nextRoutine = 0;
  let campaignBatch = false;
  let dueAt = Infinity;
  let operationStarted = 0;
  let lastHeartbeat = 0;
  let healthy = false;
  let nextDiscoveryCheck = 0;

  function alive() {
    lastHeartbeat = Date.now();
    healthy = true;
  }

  async function execute(heartbeat: () => Promise<void>, process: (renew: () => Promise<void>) => Promise<void>) {
    operationStarted = Date.now();
    let lost = false;
    async function renew() {
      if (lost) throw new LeaseLost();
      await heartbeat();
      alive();
    }
    let inFlight: Promise<void> | undefined;
    const timer = setInterval(() => {
      if (inFlight) return;
      inFlight = renew().catch(() => {
        lost = true;
        healthy = false;
        options.log.warn({ reasonCode: "LEASE_RENEWAL_FAILED" }, "fulfillment heartbeat failed");
      }).finally(() => { inFlight = undefined; });
    }, heartbeatMs);
    try {
      await process(renew);
    } finally {
      clearInterval(timer);
      await inFlight;
      operationStarted = 0;
    }
  }

  async function tick(): Promise<number> {
    if (stopping) return 0;
    let localProcessed = 0;
    if (options.scheduled) {
      // Advance the fallback deadline before awaiting SQL so a concurrent wake wins.
      const scan = !!options.panel && (pausedAfter !== undefined || performance.now() >= nextPaused);
      if (scan) nextPaused = performance.now() + 60_000;
      const local = await workerMaintenance(!!options.panel, () => stopping, pausedAfter, scan);
      if (local.foundPaused) nextPaused = 0;
      pausedAfter = local.after;
      dueAt = performance.now() + Math.min(local.delay, publications.delay(local.offerMs));
      campaignBatch = local.campaign;
      if (local.fullBatch && local.processed > 0) nextDelay = Math.min(nextDelay, 100);
      localProcessed = local.processed;
      alive();
      if (!options.panel) return localProcessed;
    } else if (options.maintenance) {
      localProcessed = await options.maintenance();
      alive();
      if (!options.panel) return localProcessed;
    }
    const panel = options.panel;
    if (panel) {
      if (stopping || (options.panelReady && !await options.panelReady())) return localProcessed;
      let processed = 0;
      while (!stopping && processed < MAX_JOBS_PER_TICK) {
        if (panel.contractCurrent && !panel.contractCurrent()) return localProcessed + processed;
        const job = await claimRevision(owner, leaseMs, options.waitForSquadProfile);
        alive();
        if (!job) break;
        if (stopping) break; // Lease expires and verify-first resumes in the next process.
        await execute(() => renewOwnedLease(job, leaseMs), () => processRevision(job, panel));
        processed++;
      }
      if (panel.contractCurrent && !panel.contractCurrent()) return localProcessed + processed;
      if (!stopping) processed += await processPanelAccess(panel);
      if (panel.contractCurrent && !panel.contractCurrent()) return localProcessed + processed;
      // Local events must not accelerate external inventory or adoption.
      if (options.scheduled && Date.now() < nextRoutine) {
        nextDelay = Math.min(nextDelay, Math.max(1, nextRoutine - Date.now()));
        return localProcessed + processed;
      }
      if (!stopping && (panel.discoveryTag || panel.searchVisibleContacts) && Date.now() >= nextDiscoveryCheck) {
        nextDiscoveryCheck = Date.now() + 60_000;
        await scheduleIdentityDiscovery(panel, new Date());
      }
      if (!stopping) processed += await advancePanelInventory(panel);
      if (!stopping) processed += await advancePanelAdoption(panel);
      nextRoutine = Date.now() + pollMs;
      return localProcessed + processed;
    }
    const api = options.api;
    if (!api) throw new Error("No legacy processor configured");
    let processed = 0;
    while (!stopping && processed < MAX_JOBS_PER_TICK) {
      const job = await claimNextJob(owner, leaseMs, options.now?.());
      alive();
      if (!job) break;
      if (stopping) {
        await rescheduleJob(job, new Date(), "worker draining before dispatch");
        break;
      }
      await execute(() => renewLease(job, leaseMs), async renew => {
        await processJob(job, { ...options, api, beforePanelCall: renew });
      });
      processed++;
    }
    return processed;
  }

  async function run() {
    if (options.scheduled) await wake.connect();
    while (!stopping) {
      wake.beginScan();
      nextDelay = pollMs;
      let minimum = 0;
      try {
        const count = await tick();
        if (options.scheduled) {
          // Back off after campaign batches. Only a full publication batch hides more due work.
          idleDelay = campaignBatch && count > 0 ? 250 : Math.min(pollMs, idleDelay * 4);
          if (options.panel && count > 0 && !campaignBatch) nextDelay = Math.min(nextDelay, 100);
          nextDelay = Math.max(1, Math.min(nextDelay, idleDelay, dueAt - performance.now()));
          minimum = Math.min(nextDelay, 50);
        }
      } catch {
        nextPaused = 0;
        healthy = false;
        minimum = nextDelay = pollMs;
        options.log.error({ reasonCode: "FULFILLMENT_POLL_FAILED" }, "fulfillment polling failed");
      }
      if (!stopping) await wake.wait(nextDelay, minimum);
    }
  }

  return {
    tick,
    start() { loop ??= run(); },
    async stop() {
      stopping = true;
      await Promise.all([wake.close(), loop]);
    },
    status() {
      return { owner, draining: stopping, lastHeartbeat: lastHeartbeat || null,
        listener: options.scheduled ? wake.listening ? "listening" : "fallback" : "off",
        ready: !stopping && healthy && (!operationStarted || Date.now() - operationStarted <= leaseMs) &&
          Date.now() - lastHeartbeat <= 2 * Math.max(heartbeatMs, pollMs) };
    },
  };
}

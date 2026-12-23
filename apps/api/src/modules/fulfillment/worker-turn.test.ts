import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createFulfillmentWorker } from "./fulfillment.worker";
import type { AssignmentPanel } from "../remnawave/remnawave.assignment";

const f = vi.hoisted(() => ({
  claim: vi.fn(), revision: vi.fn(), local: vi.fn(), access: vi.fn(),
  discovery: vi.fn(), inventory: vi.fn(), adoption: vi.fn(),
}));
vi.mock("./revision.queue", () => ({ claimRevision: f.claim }));
vi.mock("./revision.processor", () => ({ processRevision: f.revision }));
vi.mock("./worker-schedule", () => ({ publicationWindow: () => ({ delay: () => Infinity }), workerMaintenance: f.local }));
vi.mock("./panel-access-actions", () => ({ processPanelAccess: f.access }));
vi.mock("./panel-discovery", () => ({ scheduleIdentityDiscovery: f.discovery }));
vi.mock("./panel-inventory", () => ({ advancePanelInventory: f.inventory }));
vi.mock("./panel-adoption", () => ({ advancePanelAdoption: f.adoption }));

function create(panel: Partial<AssignmentPanel> = {}) {
  return createFulfillmentWorker({ scheduled: true, log: console, internalSquadUuids: [],
    panel: { discoveryTag: "lab", ...panel } as AssignmentPanel });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  f.local.mockResolvedValue({ processed: 0, delay: Infinity });
  f.claim.mockResolvedValue({});
  f.access.mockResolvedValue(0);
  f.inventory.mockResolvedValue(0);
  f.adoption.mockResolvedValue(0);
});
afterEach(() => { vi.useRealTimers(); });

it("limits even a permanently ready queue and keeps independent routine clocks", async () => {
  const worker = create();
  for (let i = 0; i < 3; i++) expect(await worker.tick()).toBe(8);
  expect(f.claim).toHaveBeenCalledTimes(24);
  expect(f.access).toHaveBeenCalledTimes(3);
  expect(f.inventory).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(3000);
  await worker.tick();
  expect(f.inventory).toHaveBeenCalledTimes(2);
  expect(f.discovery).toHaveBeenCalledTimes(1);
});

it("yields between slow units before another lease and visits every category", async () => {
  const slow = async () => { vi.advanceTimersByTime(501); return 1; };
  for (const fn of [f.revision, f.access, f.discovery, f.inventory, f.adoption]) fn.mockImplementation(slow);
  const worker = create();
  for (let i = 0; i < 5; i++) await worker.tick();
  for (const fn of [f.claim, f.revision, f.access, f.discovery, f.inventory, f.adoption])
    expect(fn).toHaveBeenCalledTimes(1);
  expect(f.local).toHaveBeenCalledTimes(5);
  await worker.tick();
  expect(f.claim).toHaveBeenCalledTimes(2);
});

it("rechecks admission after the inventory step and before adoption", async () => {
  let admitted = true;
  const worker = create({ contractCurrent: () => admitted });
  f.claim.mockResolvedValue(null);
  f.inventory.mockImplementation(() => { admitted = false; return 1; });
  await worker.tick();
  expect(f.adoption).not.toHaveBeenCalled();
  admitted = true;
  await worker.tick();
  expect(f.adoption).toHaveBeenCalledTimes(1);
});

it("counts validated search progress but lets a stalled page go unready", async () => {
  const worker = create({ searchVisibleContacts: async (_field, _value, guard, progress) => {
    await guard();
    for (let i = 0; i < 3; i++) {
      vi.advanceTimersByTime(18_000);
      await guard();
      progress!();
      expect(worker.status().ready).toBe(true);
    }
    vi.advanceTimersByTime(30_001);
    expect(worker.status().ready).toBe(false);
    return [];
  } });
  f.claim.mockResolvedValue(null);
  f.inventory.mockImplementation(async (panel: AssignmentPanel) => {
    await panel.searchVisibleContacts!("telegramId", "10", async () => {});
    return 1;
  });
  await worker.tick();
  expect(worker.status().ready).toBe(true);
});

it("catches a missed paused hint after an in-flight request crosses the fallback deadline", async () => {
  const worker = create();
  f.claim.mockResolvedValue(null);
  await worker.tick();
  expect(f.local.mock.calls[0]?.[3]).toBe(true);
  vi.advanceTimersByTime(59_900);
  f.claim.mockResolvedValueOnce({});
  f.revision.mockImplementationOnce(() => vi.advanceTimersByTime(500));
  await worker.tick();
  expect(f.local.mock.calls[1]?.[3]).toBe(false);
  await worker.tick();
  expect(f.local.mock.calls[2]?.[3]).toBe(true);
  expect(f.claim).toHaveBeenCalledTimes(2);
});

it("does not start another claim when a slow operation loses admission", async () => {
  let current = true;
  const worker = create({ contractCurrent: () => current });
  f.revision.mockImplementationOnce(() => { current = false; });
  await worker.tick();
  expect(f.claim).toHaveBeenCalledTimes(1);
  expect(f.access).not.toHaveBeenCalled();
  expect(f.inventory).not.toHaveBeenCalled();
  expect(f.adoption).not.toHaveBeenCalled();
});

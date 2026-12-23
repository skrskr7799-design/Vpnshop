import { afterEach, expect, it, vi } from "vitest";
import { integrationMetrics } from "./integration-metrics";
import { snapshot, growth } from "./operational-metrics";

const query = vi.hoisted(() => vi.fn());
vi.mock("./prisma", () => ({ prisma: { $queryRaw: query, $transaction: (queries: unknown[]) => Promise.all(queries) } }));
afterEach(() => { vi.useRealTimers(); });

it("coalesces scrapes, exposes stale time and drops failed groups until retry", async () => {
  vi.useFakeTimers();
  const read = vi.fn().mockResolvedValueOnce(["mzt_sample 3"]).mockRejectedValueOnce(new Error("private"))
    .mockResolvedValueOnce(["mzt_sample 0"]);
  const sample = snapshot("slow",300000,read);
  const [first,second] = await Promise.all([sample(),sample()]);
  expect(first).toEqual(second);
  vi.advanceTimersByTime(299999);
  expect(await sample()).toEqual(first);
  expect(read).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(await sample()).toEqual(['mzt_snapshot_up{group="slow"} 0',first[1]]);
  vi.advanceTimersByTime(30000);
  expect(await sample()).toContain("mzt_sample 0");
});

it("exports only fixed result categories and cumulative buckets", () => {
  vi.useFakeTimers();
  const meter = integrationMetrics("panel_http");
  vi.advanceTimersByTime(300);
  meter.record(0,"limited");
  expect(meter.render()).toContain('mzt_panel_http_total{result="limited"} 1');
  expect(meter.render()).toContain('bucket{le="0.25"} 0');
  expect(meter.render()).toContain('bucket{le="0.5"} 1');
  expect(meter.render()).toContain("seconds_count 1");
});

it("rejects unexpected relation names before producing labels", async () => {
  query.mockResolvedValueOnce([]).mockResolvedValueOnce([{relation:'user@example.invalid"\nleak'}]);
  expect(await growth()).toEqual([]);
});

it("bounds slow snapshots without accumulating work or accepting late answers", async () => {
  vi.useFakeTimers();
  let finish!: (value: string[]) => void;
  const read = vi.fn().mockImplementationOnce(() => new Promise<string[]>(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(["mzt_ok 1"]);
  const slow = snapshot("slow", 300000, read);
  const fast = snapshot("regular", 5000, async () => ["mzt_live 1"]);
  const results = Promise.all(Array.from({ length: 10 }, () => slow()));
  expect(await fast()).toContain("mzt_live 1");
  await vi.advanceTimersByTimeAsync(800);
  const missing = ['mzt_snapshot_up{group="slow"} 0', 'mzt_snapshot_last_success_timestamp_seconds{group="slow"} -1'];
  for (const row of await results) expect(row).toEqual(missing);
  await vi.advanceTimersByTimeAsync(60000);
  expect(await slow()).toEqual(missing);
  expect(read).toHaveBeenCalledTimes(1);
  finish(["mzt_late 1"]);
  await vi.advanceTimersByTimeAsync(0);
  expect(await slow()).toEqual(missing);
  await vi.advanceTimersByTimeAsync(30000);
  expect(await slow()).toContain("mzt_ok 1");
  expect(read).toHaveBeenCalledTimes(2);
});

it("preserves the regular reporting deadline while its SQL slot is still occupied", async () => {
  vi.useFakeTimers();
  let finish!: (value: string[]) => void;
  const read = vi.fn(() => new Promise<string[]>(resolve => { finish = resolve; }));
  const regular = snapshot("regular", 5000, read);
  let reported = false;
  const scrape = regular().then(lines => { reported = true; return lines; });
  await vi.advanceTimersByTimeAsync(3999);
  expect(reported).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  expect((await scrape)[0]).toBe('mzt_snapshot_up{group="regular"} 0');
  await vi.advanceTimersByTimeAsync(6000);
  expect((await regular())[0]).toBe('mzt_snapshot_up{group="regular"} 0');
  expect(read).toHaveBeenCalledTimes(1);
  finish(["mzt_late 1"]);
  await vi.advanceTimersByTimeAsync(0);
  expect(await regular()).not.toContain("mzt_late 1");
});

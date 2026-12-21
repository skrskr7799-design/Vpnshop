import { afterEach, expect, it, vi } from "vitest";
import { integrationMetrics } from "./integration-metrics";
import { snapshot, growth } from "./operational-metrics";

const query = vi.hoisted(() => vi.fn());
vi.mock("./prisma", () => ({ prisma: { $queryRaw: query } }));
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
  query.mockResolvedValueOnce([{relation:'user@example.invalid"\nleak'}]);
  expect(await growth()).toEqual([]);
});

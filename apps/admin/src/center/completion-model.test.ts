import { expect, it } from "vitest";
import { braidPath, pleat, updateFeed } from "./completion-model";
import type { Reading, Snapshot } from "./data";

it("compresses only observed zero, never a missing interval, and preserves order", () => {
  const a = [0, 4, null, 0, 2];
  const normal = pleat(a, 0), compressed = pleat(a, 1);
  expect(compressed.zeros).toBe(2);
  expect(compressed.missing).toBe(1);
  expect(compressed.marks.map((m) => m.value)).toEqual(a);
  expect(compressed.marks[2]!.height).toBe(normal.marks[2]!.height);
  expect(compressed.marks[1]!.x - compressed.marks[0]!.x).toBeLessThan(normal.marks[1]!.x - normal.marks[0]!.x);
  expect(pleat(Array(100).fill(null), 1).slots).toBe(40);
  expect(pleat([], 1).marks).toEqual([]);
});

it("retains 92 original braid vertices and separates independent lanes", () => {
  expect(braidPath(0, 0).split(" ")).toHaveLength(92);
  expect(braidPath(0, 1).split(" ").every((p) => p.endsWith(",37.00"))).toBe(true);
  expect(braidPath(2, 1).split(" ").every((p) => p.endsWith(",113.00"))).toBe(true);
});

const snapshot = (at: number, value: number | null, status: Reading["status"] = "available"): Snapshot => ({
  at, config: { monitoring: true, smtp: true, panel: true },
  values: [{ id: "jobs_ready", value, status, observedAt: at, lastSuccess: at }],
});

it("records only actual changes, ignores older or repeated snapshots, bounds memory", () => {
  const initial = updateFeed(undefined, snapshot(1, 0));
  expect(initial.items).toEqual([]);
  const same = updateFeed(initial, snapshot(2, 0));
  expect(same.items).toEqual([]);
  const changed = updateFeed(same, snapshot(3, 4));
  expect(changed.items[0]?.reading.value).toBe(4);
  expect(changed.items[0]?.before?.value).toBe(0);
  expect(updateFeed(changed, snapshot(2, 8))).toBe(changed);
  const missing = updateFeed(changed, snapshot(4, null, "unavailable"));
  expect(missing.items[0]?.reading.status).toBe("unavailable");
  let state = missing;
  for (let i = 5; i < 100; i++) state = updateFeed(state, snapshot(i, i));
  expect(state.items).toHaveLength(24);
  expect(state.items[0]?.at).toBe(99);
});

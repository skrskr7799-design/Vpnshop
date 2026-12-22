import { expect, it } from "vitest";
import { buckets } from "./History";
import { formatEpoch, show } from "./data";
it("never fills missing windows and keeps observed zero", () => {
  expect(buckets([9, 0, 0, 2, null, 4, 5], 2)).toEqual([0, null, 9]);
  expect(show(null)).toEqual("—");
  expect(show(0, "s")).toContain("0");
  expect(show(-12, "B/s")).toContain("-12");
});

it("formats Unix seconds and rejects milliseconds and invalid epochs", () => {
  const seconds = 1797955200;
  expect(show(seconds, "epoch")).not.toBe("—");
  expect(formatEpoch(seconds, "clock-seconds")).toMatch(/^\d{2}:\d{2}:\d{2}$/);
  expect(show(seconds * 1000, "epoch")).toBe("—");
  expect(show(Number.NaN, "epoch")).toBe("—");
  expect(show(-1, "epoch")).toBe("—");
  expect(show(Infinity, "B")).toBe("—");
});

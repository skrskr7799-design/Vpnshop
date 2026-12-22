import { expect, it } from "vitest";
import { buckets } from "./History";
import { show } from "./data";
it("never fills missing windows and keeps observed zero", () => {
  expect(buckets([9, 0, 0, 2, null, 4, 5], 2)).toEqual([0, null, 9]);
  expect(show(null)).toEqual("—");
  expect(show(0, "s")).toContain("0");
  expect(show(-12, "B/s")).toContain("-12");
});

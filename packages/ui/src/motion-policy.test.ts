import { describe, expect, it } from "vitest";
import { parseMotionDuration } from "./motion-policy";

describe("FA-02B CSS motion contract", () => {
  it.each([["280ms", 280], [" .28s ", 280], ["0.28s", 280], ["1800ms", 1800], ["3s", 3000], ["", 0], ["0ms", 0], ["-1s", 0], ["var(--mz-motion-slide)", 0], ["12px", 0], ["1s, 2s", 0]] as const)("parses resolved token %s as %s ms", (value, expected) => {
    expect(parseMotionDuration(value)).toBe(expected);
  });
});

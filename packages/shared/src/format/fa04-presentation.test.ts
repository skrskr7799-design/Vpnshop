import { describe, expect, it } from "vitest";
import { formatCountdownSeconds } from "./duration";
import { unixSecondsToInstant } from "./temporal";

describe("FA-04 shared presentation boundary", () => {
  it.each([[0,"0 д 00:00:00"],[59.9,"0 д 00:00:59"],[60,"0 д 00:01:00"],
    [86399,"0 д 23:59:59"],[86400,"1 д 00:00:00"],[187929,"2 д 04:12:09"]] as const)
    ("keeps the countdown display for %s seconds", (value, text) => {
      expect(formatCountdownSeconds(value)).toBe(text);
    });
  it.each([-1,NaN,Infinity,-Infinity])("rejects invalid countdown %s", value => {
    expect(formatCountdownSeconds(value)).toBeNull();
  });
  it("converts only explicit Unix seconds, with the exact original boundary", () => {
    expect(unixSecondsToInstant(0)).toBe("1970-01-01T00:00:00.000Z");
    expect(unixSecondsToInstant(1797955200.125)).toBe(new Date(1797955200125).toISOString());
    expect(unixSecondsToInstant(253402300799)).toBe("9999-12-31T23:59:59.000Z");
    for (const v of [null,undefined,-1,NaN,Infinity,1797955200000,253402300800]) {
      expect(unixSecondsToInstant(v)).toBeNull();
    }
  });
});

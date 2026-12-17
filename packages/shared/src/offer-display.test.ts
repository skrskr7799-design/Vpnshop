import { describe, expect, it } from "vitest";
import { offerDisplay } from "./offer-display";
import { formatMinorAmount } from "./money-display";
import { formatDuration } from "./format/duration";
import { formatCount } from "./format/language";

describe("CX-01C shared catalog display", () => {
  it.each([["RUB",12345,1,1],["USD",599,3,5],["XTR",250,6,100]] as const)("preserves exact %s terms", (currency, amountMinor, durationMonths, deviceLimit) => {
    const result=offerDisplay({name:"MZT",currency,amountMinor,durationMonths,deviceLimit});
    expect(result).toEqual({name:"MZT",price:formatMinorAmount(amountMinor,currency,"symbol"),
      terms:formatDuration(durationMonths,"month","compact")+" · до "+formatCount(deviceLimit,"device","after-limit")});
  });
  it("preserves catalog fallback for unsupported currencies", () => {
    expect(offerDisplay({name:"MZT",currency:"ZZZ",amountMinor:123,durationMonths:1,deviceLimit:5}).price).toBe("123 ZZZ (мин. ед.)");
  });
  it("does not invent missing draft terms", () => {
    expect(offerDisplay({name:null,currency:"RUB",amountMinor:null,durationMonths:null,deviceLimit:null})).toEqual({name:"—",price:"—",terms:"— · до —"});
  });
});

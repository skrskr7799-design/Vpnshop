import { describe, expect, it } from "vitest";
import { swipeIntent, swipeOffset, swipeCommit } from "./swipe-actions";
describe("CX-02B swipe reveal mechanics", () => {
  it("preserves vertical scroll and ignores jitter", () => {
    expect(swipeIntent(3,4)).toBe("pending");
    expect(swipeIntent(-15,3)).toBe("horizontal");
    expect(swipeIntent(-8,20)).toBe("vertical");
    expect(swipeIntent(9,9)).toBe("vertical");
  });
  it("clamps movement in both directions and starts from the committed offset", () => {
    expect(swipeOffset(-200,120,false)).toBe(-120);
    expect(swipeOffset(10,120,false)).toBe(0);
    expect(swipeOffset(30,120,true)).toBe(-90);
    expect(swipeOffset(200,120,true)).toBe(0);
  });
  it("commits only beyond half of the action width", () => {
    expect(swipeCommit(-61,120)).toBe(true);
    expect(swipeCommit(-60,120)).toBe(false);
    expect(swipeCommit(-59,120)).toBe(false);
    expect(swipeCommit(-1,0)).toBe(false);
  });
});

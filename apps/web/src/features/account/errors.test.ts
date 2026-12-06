import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/ApiError";
import { accountError } from "./errors";
describe("account error presentation", () => {
  it("distinguishes reviewed transaction rejections from an unknown mutation outcome", () => {
    expect(accountError(new ApiError(409,"OFFER_CHANGED"),"checkout")).toMatchObject({outcome:"rejected",tone:"attention"});
    expect(accountError(new ApiError(409,"ATTEMPT_IN_PROGRESS"),"payment")).toMatchObject({outcome:"rejected",tone:"waiting"});
    expect(accountError(new ApiError(409,"PANEL_ROTATION_LIMIT"),"management")).toMatchObject({outcome:"rejected",tone:"neutral"});
    expect(accountError(new ApiError(409,"CASE_RESOLVED"),"support")).toMatchObject({outcome:"rejected",tone:"attention"});
    for (const error of [new ApiError(503,"INTERNAL"),new ApiError(409,"IDEMPOTENCY_CONFLICT"),new ApiError(500,"ORDER_CLOSED"),new ApiError(409,"OFFER_CHANGED"),new TypeError("private")]) {
      expect(accountError(error,"payment")).toMatchObject({outcome:"unknown",tone:"waiting",recovery:"check-result"});
    }
  });
  it("handles read failures without write uncertainty and never echoes raw data", () => {
    expect(accountError(new ApiError(503,"INTERNAL"),"read")).toMatchObject({outcome:"not-applicable",tone:"danger"});
    expect(accountError(new ApiError(403,"FORBIDDEN"),"read").tone).toBe("neutral");
    expect(JSON.stringify(accountError(new Error("RAW_SECRET"),"management"))).not.toContain("RAW_SECRET");
  });
});

import { describe, expect, it } from "vitest";
import { ApiError, adminError, errorText } from "./api";

describe("administrative error presentation", () => {
  it("separates confirmed transaction rejection and uncertain command outcome", () => {
    expect(adminError(new ApiError(409,"VERSION_CONFLICT"),"command")).toMatchObject({outcome:"rejected",tone:"attention"});
    expect(adminError(new ApiError(409,"REFUND_LIMIT"),"command")).toMatchObject({outcome:"rejected",tone:"attention"});
    expect(adminError(new ApiError(409,"EVIDENCE_PENDING"),"command")).toMatchObject({outcome:"rejected",tone:"waiting"});
    expect(adminError(new ApiError(409,"SAME_APPROVER"),"command")).toMatchObject({outcome:"rejected",tone:"neutral"});
    for (const error of [new ApiError(409,"IDEMPOTENCY_CONFLICT"),new ApiError(503,"INTERNAL"),new ApiError(500,"REFUND_LIMIT"),new TypeError("private")]) {
      expect(adminError(error,"command")).toMatchObject({outcome:"unknown",tone:"waiting",recovery:"check-result"});
    }
    expect(adminError(new ApiError(409,"REFUND_LIMIT"),"command",true)).toMatchObject({outcome:"unknown"});
  });
  it("uses different semantics for reads and step-up", () => {
    expect(adminError(new ApiError(403,"FORBIDDEN"),"read")).toMatchObject({outcome:"not-applicable",tone:"neutral"});
    expect(adminError(new ApiError(401,"INVALID_CREDENTIALS"),"step-up").description).toBe("Проверьте служебный пароль.");
    expect(adminError(new ApiError(401,"INVALID_CREDENTIALS"),"authentication").description).toBe("Проверьте имя пользователя и пароль.");
    expect(adminError(new ApiError(502,"UNAVAILABLE"),"read").tone).toBe("danger");
  });
  it("does not echo unknown code or arbitrary error details", () => {
    for (const error of [new ApiError(500,"RAW_SECRET"),new Error("RAW_SECRET"),new ApiError(400,"__proto__")]) {
      expect(JSON.stringify(adminError(error,"command"))).not.toMatch(/RAW_SECRET|__proto__/);
      expect(errorText(error)).not.toMatch(/RAW_SECRET|__proto__|Операция не выполнена/);
    }
  });
});

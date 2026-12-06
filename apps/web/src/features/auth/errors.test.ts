import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/ApiError";
import { getAuthPresentation, getAuthPresentationByCode, getErrorMessage, isInvalidToken } from "./errors";

describe("auth error adapter", () => {
  it("retains credential and activation messages with semantic tones", () => {
    expect(getAuthPresentation(new ApiError(401,"INVALID_CREDENTIALS"))).toMatchObject({tone:"attention",description:"Неверная почта или пароль."});
    expect(getAuthPresentation(new ApiError(403,"ACTIVATION_PENDING"))).toMatchObject({tone:"waiting"});
    expect(getAuthPresentationByCode("OAUTH_DENIED")).toMatchObject({kind:"cancelled",tone:"neutral"});
    expect(getAuthPresentationByCode("LAST_LOGIN_METHOD").tone).toBe("neutral");
  });
  it("keeps transport errors and rate limits distinct", () => {
    expect(getAuthPresentation(new TypeError("private upstream"))).toMatchObject({kind:"availability",tone:"danger"});
    expect(getAuthPresentation(new ApiError(429,"UNRECOGNIZED"))).toMatchObject({tone:"attention",recovery:"wait"});
    expect(getAuthPresentation(new ApiError(502,"UNRECOGNIZED"))).toMatchObject({kind:"availability",tone:"danger"});
  });
  it("never displays arbitrary codes or messages and retains token detection", () => {
    for (const code of ["__proto__","constructor","RAW_SECRET"]) expect(JSON.stringify(getAuthPresentationByCode(code))).not.toContain(code);
    expect(getErrorMessage(new Error("RAW_SECRET"))).not.toContain("RAW_SECRET");
    expect(isInvalidToken(new ApiError(400,"INVALID_TOKEN"))).toBe(true);
    expect(isInvalidToken(new Error("INVALID_TOKEN"))).toBe(false);
  });
});

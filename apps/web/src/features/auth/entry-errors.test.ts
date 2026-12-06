import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/ApiError";
import { entryError } from "./entry-errors";

describe("entry operation error presentation", () => {
  it("classifies a reviewed registration rejection without disclosing email existence", () => {
    expect(entryError(new ApiError(403,"REGISTRATION_CLOSED"),"register")).toMatchObject({outcome:"rejected",tone:"neutral"});
    expect(entryError(new ApiError(409,"MZT_NAME_TAKEN"),"register")).toMatchObject({outcome:"rejected",tone:"attention"});
    expect(entryError(new ApiError(409,"IDENTITY_TAKEN"),"register").outcome).toBe("unknown");
  });
  it("never treats a lost response as an invalid one-time link", () => {
    for (const op of ["reset","verify"] as const) {
      expect(entryError(new ApiError(503,"INTERNAL"),op)).toMatchObject({outcome:"unknown",tone:"waiting"});
      expect(entryError(new TypeError("private"),op).title).toBe("Результат не подтверждён");
      expect(entryError(new ApiError(400,"INVALID_TOKEN"),op).description).toContain("уже использована");
    }
    expect(entryError(new ApiError(401,"VERIFICATION_SESSION_REQUIRED"),"verify").description).toContain("в браузере");
  });
  it("keeps mail request outcomes neutral and never echoes raw data", () => {
    for (const op of ["activation","forgot"] as const) {
      expect(entryError(new ApiError(500,"PRIVATE"),op)).toMatchObject({outcome:"unknown",tone:"waiting"});
      expect(JSON.stringify(entryError(new Error("PRIVATE"),op))).not.toContain("PRIVATE");
    }
  });
});

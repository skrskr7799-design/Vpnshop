import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/ApiError";
import { proofError, securityError, securityReadError } from "./security-errors";

describe("customer security error boundaries", () => {
  it("classifies only reviewed name rejection codes", () => {
    expect(securityError(new ApiError(409,"MZT_NAME_TAKEN"),"name")).toMatchObject({outcome:"rejected",tone:"attention"});
    expect(securityError(new ApiError(500,"MZT_NAME_TAKEN"),"name").outcome).toBe("unknown");
    expect(securityError(new ApiError(409,"MZT_NAME_TAKEN"),"identity").outcome).toBe("unknown");
  });
  it("keeps ambiguous credential writes separate from proof rejection", () => {
    expect(proofError(new ApiError(403,"REAUTH_FAILED"))).toMatchObject({kind:"authentication"});
    expect(proofError(new ApiError(503,"INTERNAL")).outcome).toBe("unknown");
    for (const operation of ["password","sessions","email","passkeys","identity"] as const) {
      expect(securityError(new ApiError(503,"INTERNAL"),operation)).toMatchObject({outcome:"unknown",tone:"waiting",recovery:"check-result"});
    }
    expect(securityReadError(new ApiError(503,"MZT_NAME_PANEL_UNAVAILABLE")).tone).toBe("danger");
    expect(JSON.stringify(securityError(new Error("PRIVATE"),"password"))).not.toContain("PRIVATE");
  });
});

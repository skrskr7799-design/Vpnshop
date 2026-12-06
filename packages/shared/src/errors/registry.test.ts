import { describe, expect, it } from "vitest";
import { authErrors } from "./auth";
import { accountErrors } from "./account";
import { adminErrors } from "./admin";
import { lookupError } from "./core";
describe("contextual error registry baseline", () => {
  it("preserves all 113 existing definitions across 99 distinct codes", () => {
    expect([authErrors, accountErrors, adminErrors].map(x => Object.keys(x).length)).toEqual([33,26,54]);
    expect(new Set([authErrors,accountErrors,adminErrors].flatMap(x => Object.keys(x))).size).toBe(99);
  });
  it("retains customer and admin credential wording", () => {
    expect(authErrors.INVALID_CREDENTIALS.description).toBe("Неверная почта или пароль.");
    expect(adminErrors.INVALID_CREDENTIALS.description).toBe("Проверьте имя пользователя и пароль.");
  });
  it("distinguishes conflict, unavailable and restriction", () => {
    expect(adminErrors.VERSION_CONFLICT.tone).toBe("attention");
    expect(accountErrors.PANEL_UNAVAILABLE.tone).toBe("danger");
    expect(authErrors.ACCOUNT_BLOCKED.tone).toBe("neutral");
  });
  it("requires evidence before returning known rejection copy for a mutation", () => {
    expect(lookupError(adminErrors,"VERSION_CONFLICT",{audience:"admin",intent:"mutation"})).toMatchObject({outcome:"unknown",recovery:"check-result",tone:"waiting"});
    expect(lookupError(adminErrors,"VERSION_CONFLICT",{audience:"admin",intent:"mutation",confirmedRejection:true})).toMatchObject({outcome:"rejected",recovery:"refresh",tone:"attention"});
  });
  it("never interprets prototype keys or another context's code as known", () => {
    for (const code of ["__proto__","constructor","REFUND_LIMIT",null]) expect(lookupError(authErrors,code,{audience:"customer",intent:"authentication"}).kind).toBe("unknown");
  });
});

import { describe, expect, it } from "vitest";
import { passkeyPresentation, passkeyError } from "./passkey-error";
import type { ErrorSignalPresentation } from "./error-signal";
const fallback = (): ErrorSignalPresentation => ({kind:"uncertain",tone:"waiting",title:"Результат не подтверждён",description:"Проверьте состояние."});
const named = (name: string) => Object.assign(new Error("PRIVATE_BROWSER_TEXT"), {name});
describe("shared Passkey error presentation", () => {
  it("distinguishes cancellation, timeout, ambiguous browser denial and unsupported browser", () => {
    expect(passkeyPresentation(named("AbortError"),"ceremony",fallback).tone).toBe("neutral");
    expect(passkeyPresentation(named("TimeoutError"),"ceremony",fallback).tone).toBe("attention");
    expect(passkeyPresentation(named("NotAllowedError"),"authentication",fallback).kind).toBe("authentication");
    expect(passkeyPresentation(named("NotSupportedError"),"ceremony",fallback).kind).toBe("restriction");
    expect(passkeyError(named("AbortError"),() => "fallback")).toContain("Действие отменено");
  });
  it("does not treat a mutation transport abort or server failure as cancelled", () => {
    expect(passkeyPresentation(named("AbortError"),"mutation",fallback)).toEqual(fallback());
    expect(passkeyPresentation(Object.assign(new Error(),{status:503}),"mutation",fallback)).toEqual(fallback());
  });
  it("keeps only the existing validated request reference in non-mutation copy", () => {
    const error = Object.assign(new Error("PRIVATE_BROWSER_TEXT"),{status:503,requestId:"not-a-request-id"});
    expect(passkeyPresentation(error,"read",fallback).description).not.toMatch(/PRIVATE_BROWSER_TEXT|not-a-request-id/);
    expect(passkeyPresentation(Object.assign(error,{requestId:"12345678-1234-1234-1234-123456789abc"}),"read",fallback).description).toContain("12345678-1234-1234-1234-123456789abc");
  });
});

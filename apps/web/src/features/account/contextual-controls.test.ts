import { describe,expect,it } from "vitest";
import { countdownText,deviceCapacity,expiryReminder,revealedSecretText } from "./contextual-controls";
import type { OwnerSubscription } from "@vpn/shared";
const summary=(end:string, rightStatus="ACTIVE", termType="FINITE")=>({
  serverTime:"2026-12-17T00:00:00Z",subscription:{coverageEndsAt:end,rightStatus,termType}
}) as OwnerSubscription;
describe("CX-04 device limit and renewal evidence",()=>{
  it("preserves exact registration count and limit, including over-limit",()=>{
    expect(deviceCapacity(3,5,false)).toEqual({registered:3,maximum:5,measured:true,over:false,free:2});
    expect(deviceCapacity(9,5,false)).toEqual({registered:9,maximum:5,measured:true,over:true,free:0});
  });
  it("does not infer a limit, zero or a measured fraction for stale evidence",()=>{
    expect(deviceCapacity(3,null,false)).toMatchObject({registered:3,maximum:null,measured:false,free:null});
    expect(deviceCapacity(undefined,5,false)).toMatchObject({registered:null,measured:false});
    expect(deviceCapacity(3,5,true).measured).toBe(false);
    expect(deviceCapacity(3,0,false).measured).toBe(false);
    expect(deviceCapacity(-1,2.5,false)).toMatchObject({registered:null,maximum:null,measured:false});
  });
  it("uses the server date, finite active entitlement and seven-day boundary",()=>{
    expect(expiryReminder(summary("2026-12-24T00:00:00Z"),true,false)?.days).toBe(7);
    expect(expiryReminder(summary("2026-12-17T00:00:01Z"),true,false)?.days).toBe(1);
    expect(expiryReminder(summary("2026-12-24T00:00:01Z"),true,false)).toBeNull();
    expect(expiryReminder(summary("2026-12-17T00:00:00Z"),true,false)).toBeNull();
  });
  it("never offers reminder for disabled sales, stale read, invalid dates or non-finite/held right",()=>{
    const value=summary("2026-12-19T00:00:00Z");
    expect(expiryReminder(value,false,false)).toBeNull();
    expect(expiryReminder(value,true,true)).toBeNull();
    expect(expiryReminder(summary("2026-12-19T00:00:00Z","HELD"),true,false)).toBeNull();
    expect(expiryReminder(summary("2026-12-19T00:00:00Z","ACTIVE","UNLIMITED"),true,false)).toBeNull();
    expect(expiryReminder(summary("bad"),true,false)).toBeNull();
  });
});

it("preserves original secret reveal order without exposing the remaining suffix",()=>{
  expect(revealedSecretText("abcdef",0)).toBe("••••••");
  expect(revealedSecretText("abcdef",3)).toBe("abc•••");
  expect(revealedSecretText("abcdef",999)).toBe("abcdef");
});
it("uses exact remaining time from server and a nonnegative countdown",()=>{
  expect(expiryReminder(summary("2026-12-19T04:12:09Z"),true,false)?.remainingMs).toBe(187929000);
  expect(countdownText(187929)).toBe("2 д 04:12:09");
  expect(countdownText(0)).toBe("0 д 00:00:00");
  expect(countdownText(-1)).toBe("—");
});

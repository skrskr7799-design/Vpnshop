import { describe, expect, it } from "vitest";
import { pacedReadInterval, retryAfterDeadline, retryAfterRemaining } from "./retry-after";

describe("RLP Retry-After contract",()=>{
  const wall=Date.UTC(2026,11,24,10), mono=100;
  it("accepts quota and canonical capacity delays only",()=>{
    expect(retryAfterDeadline(429,"BAD_REQUEST","60",wall,mono)).toBe(60100);
    expect(retryAfterDeadline(503,"ADMISSION_CAPACITY","1",wall,mono)).toBe(1100);
    expect(retryAfterDeadline(503,"INTERNAL","1",wall,mono)).toBeUndefined();
    expect(retryAfterDeadline(401,"UNAUTHENTICATED","1",wall,mono)).toBeUndefined();
  });
  it("supports exact HTTP dates and rejects ambiguous or excessive values",()=>{
    expect(retryAfterDeadline(429,"BAD_REQUEST",new Date(wall+3000).toUTCString(),wall,mono)).toBe(3100);
    expect(retryAfterDeadline(429,"BAD_REQUEST",new Date(wall-3000).toUTCString(),wall,mono)).toBe(100);
    for(const value of [null,"","-1","1.5","tomorrow","86401","1, 2","1e3","0x10"])
      expect(retryAfterDeadline(429,"BAD_REQUEST",value,wall,mono)).toBeUndefined();
  });
  it("uses remaining monotonic time and never enables disabled polling",()=>{
    expect(retryAfterRemaining({retryAt:500},200)).toBe(300);
    expect(retryAfterRemaining({retryAt:500},600)).toBe(0);
    expect(retryAfterRemaining({retryAt:Infinity},200)).toBe(0);
    const error={retryAt:mono+60000};
    expect(pacedReadInterval(false,error,mono)).toBe(false);
    expect(pacedReadInterval(undefined,error,mono)).toBeUndefined();
    expect(pacedReadInterval(1000,error,mono)).toBe(60000);
    expect(pacedReadInterval(120000,error,mono)).toBe(120000);
    expect(pacedReadInterval(1000,null,mono)).toBe(1000);
    expect(pacedReadInterval(1000,error,mono+60000)).toBe(1000);
    expect(pacedReadInterval(1000,error,mono+59000)).toBe(1000);
  });
});

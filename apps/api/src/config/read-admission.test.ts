import { expect, it } from "vitest";
import { readAdmissionMode } from "./read-admission";
it("defaults to the tested verified policy and accepts explicit legacy rollback",()=>{
  expect(readAdmissionMode.parse(undefined)).toBe("verified-read-v1");
  expect(readAdmissionMode.parse("legacy")).toBe("legacy");
  expect(readAdmissionMode.parse("verified-read-v1")).toBe("verified-read-v1");
  for(const value of ["","true","on","verified-read-v2",1,null])
    expect(readAdmissionMode.safeParse(value).success).toBe(false);
});

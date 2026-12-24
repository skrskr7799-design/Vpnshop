import { expect, it } from "vitest";
import { readAdmissionMode } from "./read-admission";
it("defaults to legacy and only accepts the explicitly versioned opt-in read policy",()=>{
  expect(readAdmissionMode.parse(undefined)).toBe("legacy");
  expect(readAdmissionMode.parse("verified-read-v1")).toBe("verified-read-v1");
  for(const value of ["","true","on","verified-read-v2",1,null])
    expect(readAdmissionMode.safeParse(value).success).toBe(false);
});

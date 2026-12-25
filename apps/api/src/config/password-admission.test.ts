import { describe, expect, it } from "vitest";
import { passwordAdmissionSlots } from "./password-admission";
describe("RLP password admission configuration",()=>{
  it("defaults to one slot, preserves explicit zero and accepts only exact bounded slot values",()=>{
    expect(passwordAdmissionSlots.parse(undefined)).toBe(1);
    for(const value of ["0","1","2"])expect(passwordAdmissionSlots.parse(value)).toBe(Number(value));
    for(const value of ["","3","-1","1.0","true"," 1",1,null])
      expect(passwordAdmissionSlots.safeParse(value).success).toBe(false);
  });
});

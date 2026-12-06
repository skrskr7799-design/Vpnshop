import { describe, expect, it } from "vitest";
import { compareImpact, impactValueKind, financialPreviewAmount } from "./impact-presentation";
const money=(amountMinor:unknown,currency="RUB")=>({amountMinor,currency});
const normalize=(s?:string)=>s?.replace(/\s/g," ");
describe("impact comparisons",()=>{
  it("uses exact minor units across number and string representations",()=>{
    expect(compareImpact(money("11000"),money(11000),"amountMinor")).toEqual({state:"unchanged"});
    expect(normalize(compareImpact(money("11000"),money(10000),"amountMinor").delta)).toBe("-10,00 RUB");
    expect(normalize(compareImpact(money("900719925474099312345"),money("900719925474099312346"),"amountMinor").delta)).toBe("+0,01 RUB");
    expect(normalize(compareImpact(money("5","XTR"),money("8","XTR"),"amountMinor").delta)).toBe("+3 XTR");
  });
  it("never compares currencies or unsafe amounts",()=>{
    expect(compareImpact(money(1),money(1,"USD"),"amountMinor")).toEqual({state:"unknown"});
    expect(compareImpact(money(1,"EUR"),money(2,"EUR"),"amountMinor")).toEqual({state:"unknown"});
    expect(compareImpact(money(1),money(1.5),"amountMinor")).toEqual({state:"unknown"});
    expect(compareImpact(money(1),money(Number.MAX_SAFE_INTEGER+1),"amountMinor")).toEqual({state:"unknown"});
  });
  it("distinguishes missing, explicit null, scalar equality and unknown complex values",()=>{
    expect(impactValueKind({},"name")).toBe("missing");
    expect(impactValueKind({name:null},"name")).toBe("null");
    expect(impactValueKind({name:undefined},"name")).toBe("missing");
    expect(compareImpact({}, {name:null},"name")).toEqual({state:"unknown"});
    expect(compareImpact({name:null},{name:null},"name")).toEqual({state:"unchanged"});
    expect(compareImpact({name:"A"},{name:"B"},"name")).toEqual({state:"changed"});
    expect(compareImpact({x:{}},{x:{}},"x")).toEqual({state:"unknown"});
    expect(compareImpact({deviceLimit:3},{deviceLimit:5},"deviceLimit")).toEqual({state:"changed",delta:"+2"});
  });
  it("formats only valid explicit financial amounts",()=>{
    expect(normalize(financialPreviewAmount("49900","RUB")??undefined)).toBe("499,00 RUB");
    expect(financialPreviewAmount(null,"RUB")).toBeNull();
    expect(financialPreviewAmount("-1","RUB")).toBeNull();
    expect(financialPreviewAmount("10","EUR")).toBeNull();
  });
});

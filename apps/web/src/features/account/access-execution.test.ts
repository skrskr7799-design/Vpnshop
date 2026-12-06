import { describe, expect, it } from "vitest";
import { ApiError } from "../../api/ApiError";
import { parseAccessReceipt, accessFailure, observeAccessReceipt, accessUnresolved } from "./access-execution";
const date="2026-12-06T00:00:00.000Z";
const row={id:"access-1",kind:"ROTATE" as const,status:"QUEUED" as const,createdAt:date,updatedAt:date};
describe("customer access execution",()=>{
  it("validates the existing receipt before releasing the request key",()=>{
    expect(parseAccessReceipt(row,"ROTATE")).toEqual(row);
    for(const bad of [null,{}, {...row,kind:"UNLINK_ONE"},{...row,id:""},{...row,status:"SUCCESS"},{...row,updatedAt:"invalid"}])
      expect(()=>parseAccessReceipt(bad,"ROTATE")).toThrow("Invalid access receipt");
  });
  it("does not treat a later budget or active-queue rejection as proof of earlier failure",()=>{
    for(const code of ["PANEL_ACCESS_PENDING","PANEL_ROTATION_LIMIT"]) {
      expect(accessFailure(new ApiError(409,code),false).release).toBe(true);
      expect(accessFailure(new ApiError(409,code),true)).toMatchObject({release:false,presentation:{outcome:"unknown"}});
    }
    expect(accessFailure(new ApiError(409,"IDEMPOTENCY_CONFLICT"),true)).toMatchObject({release:false,blocked:true});
    expect(accessFailure(new Error("Invalid access receipt"),false).release).toBe(false);
  });
  it("observes the exact action rather than the latest unrelated operation",()=>{
    const confirmed={...row,status:"CONFIRMED" as const,updatedAt:"2026-12-06T00:01:00.000Z"};
    expect(observeAccessReceipt(row,[{...confirmed,id:"other"}])).toEqual(row);
    expect(observeAccessReceipt(row,[confirmed])).toEqual(confirmed);
    expect(observeAccessReceipt(confirmed,[row])).toEqual(confirmed);
    expect(accessUnresolved(row)).toBe(true);expect(accessUnresolved(confirmed)).toBe(false);
  });
});

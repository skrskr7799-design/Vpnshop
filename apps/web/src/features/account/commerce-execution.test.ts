import { describe,expect,it } from "vitest";
import { checkoutOrderId,paymentReceipt,commerceFailure } from "./commerce-execution";
import { ApiError } from "../../api/ApiError";
const timestamp="2026-12-06T00:00:00.000Z";
const attempt={id:"f5d64097-b059-4025-a934-6adb35425289",channel:"SBP",status:"UNKNOWN",createdAt:timestamp,updatedAt:timestamp,expiresAt:timestamp,reasonCode:null};
describe("commerce execution evidence",()=>{
  it("requires a usable order reference",()=>{
    expect(checkoutOrderId({orderId:"order-smoke"})).toBe("order-smoke");
    for(const bad of [null,{},[],{orderId:0},{orderId:" "}])expect(()=>checkoutOrderId(bad)).toThrow();
  });
  it("validates payment receipt and does not interpret WAIT as capture",()=>{
    expect(paymentReceipt({attempt,nextAction:{type:"WAIT"}},"SBP").attempt.status).toBe("UNKNOWN");
    expect(()=>paymentReceipt({attempt,nextAction:{type:"WAIT"}},"CARD")).toThrow();
    expect(()=>paymentReceipt({nextAction:{type:"WAIT"}},"SBP")).toThrow();
    expect(()=>paymentReceipt({attempt,nextAction:{type:"REDIRECT",url:"https://example.invalid",expiresAt:timestamp}},"SBP")).toThrow();
    expect(()=>paymentReceipt({attempt:{...attempt,status:"AWAITING_CUSTOMER"},nextAction:{type:"REDIRECT",url:"javascript:alert(1)",expiresAt:timestamp}},"SBP")).toThrow();
  });
  it("retains ambiguity on later checkout or payment rejection",()=>{
    for(const [operation,code] of [["checkout","OFFER_CHANGED"],["payment","ORDER_CLOSED"],["payment","ATTEMPT_IN_PROGRESS"]] as const){
      expect(commerceFailure(new ApiError(409,code),operation,false).unknown).toBe(false);
      expect(commerceFailure(new ApiError(409,code),operation,true).unknown).toBe(true);
    }
    expect(commerceFailure(new ApiError(409,"IDEMPOTENCY_CONFLICT"),"payment",true)).toMatchObject({unknown:true,blocked:true});
  });
});

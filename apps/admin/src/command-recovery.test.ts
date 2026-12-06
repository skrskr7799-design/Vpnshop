import { describe, expect, it } from "vitest";
import { ApiError } from "./api";
import { commandFailure, parseCommandReceipt, parseReconciliation } from "./command-recovery";
const receipt={commandId:"existing-receipt",status:"SUCCEEDED",targetId:"plan-1",result:{id:"offer-1"}};

describe("administrative command recovery",()=>{
  it("requires existing server receipt shape, status and exact target",()=>{
    expect(parseCommandReceipt(receipt,"plan-1")).toEqual(receipt);
    for(const value of [null,undefined,{},[],{...receipt,result:null},{...receipt,result:[]},
      {...receipt,commandId:""},{...receipt,status:"FAILED"},{...receipt,status:undefined},
      {...receipt,targetId:"another-plan"},{...receipt,invitationToken:7},{...receipt,stageToken:""}]) {
      expect(()=>parseCommandReceipt(value,"plan-1")).toThrow("Invalid command receipt");
    }
  });
  it("preserves transient output only when actually present, without inventing it on replay",()=>{
    expect(parseCommandReceipt({...receipt,invitationToken:"one-time"},"plan-1").invitationToken).toBe("one-time");
    expect(parseCommandReceipt(receipt,"plan-1")).not.toHaveProperty("invitationToken");
  });
  it("only releases a key on reviewed first-attempt rejection",()=>{
    expect(commandFailure(new ApiError(409,"CODE_TAKEN"),true,false)).toMatchObject({releaseKey:true,conflict:false});
    expect(commandFailure(new ApiError(409,"VERSION_CONFLICT"),true,false)).toMatchObject({releaseKey:true,conflict:true});
    for(const error of [new ApiError(400,"UNKNOWN"),new ApiError(401,"UNAUTHENTICATED"),
      new ApiError(403,"FORBIDDEN"),new ApiError(404,"NOT_FOUND"),new ApiError(409,"IDEMPOTENCY_CONFLICT"),
      new ApiError(503,"UNAVAILABLE"),new TypeError("lost response"),new Error("Invalid command receipt")]) {
      expect(commandFailure(error,true,false)).toMatchObject({releaseKey:false,conflict:false,presentation:{outcome:"unknown"}});
    }
  });
  it("never resolves an ambiguous earlier attempt using a later rejection",()=>{
    for(const error of [new ApiError(403,"STEP_UP_REQUIRED"),new ApiError(403,"FORBIDDEN"),
      new ApiError(401,"UNAUTHENTICATED"),new ApiError(404,"NOT_FOUND"),new ApiError(409,"VERSION_CONFLICT"),
      new ApiError(409,"REFUND_LIMIT"),new ApiError(409,"CODE_TAKEN")]) {
      expect(commandFailure(error,true,true)).toMatchObject({releaseKey:false,conflict:false,presentation:{outcome:"unknown"}});
    }
  });
  it("blocks idempotency conflict retry without discarding original key",()=>{
    expect(commandFailure(new ApiError(409,"IDEMPOTENCY_CONFLICT"),true,true)).toMatchObject({retryBlocked:true,releaseKey:false});
  });
  it("does not treat step-up failure before send as command rejection",()=>{
    expect(commandFailure(new ApiError(401,"INVALID_CREDENTIALS"),false,false)).toMatchObject({
      releaseKey:false,conflict:false,retryBlocked:false,presentation:{outcome:"not-applicable"},
    });
  });
});

it("accepts only exact metadata and never interprets missing receipt as rejection",()=>{
  const metadata={status:"SUCCEEDED",targetId:"plan-1",operation:"plan.publish",commandId:"receipt"};
  expect(parseReconciliation(metadata,"plan-1","plan.publish")).toEqual({status:"SUCCEEDED",targetId:"plan-1",commandId:"receipt",result:{}});
  expect(parseReconciliation({status:"NOT_CONFIRMED"},"plan-1","plan.publish")).toBeNull();
  for(const bad of [null,{}, {...metadata,operation:"plan.update"},{...metadata,targetId:"other"},{...metadata,commandId:""},
    {...metadata,invitationToken:"secret"},{...metadata,result:{}},{status:"NOT_CONFIRMED",commandId:"unexpected"}])
    expect(()=>parseReconciliation(bad,"plan-1","plan.publish")).toThrow("Invalid reconciliation receipt");
});

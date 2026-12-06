import { describe, expect, it } from "vitest";
import { PublicationRecoveryStore, recoveryOperation, type SavedCommand } from "./publication-recovery-store";
const make=(key="A"):SavedCommand=>({targetId:"plan",key,envelope:{expectedVersion:"1",confirmationId:"proof",command:{name:"Plan",amountMinor:100,currency:"RUB",durationMonths:1,deviceLimit:5}}});
const error={kind:"uncertain",tone:"waiting",recovery:"check-result",outcome:"unknown",title:"Unknown",description:"Check"} as const;
describe("session-scoped publication recovery",()=>{
  it("claims exactly one send and preserves the frozen original across subscribers",()=>{
    const store=new PublicationRecoveryStore(), attempt=make();
    expect(store.claim(attempt,"plan.publish")).toBe(true);
    attempt.envelope.command.amountMinor=999;
    expect(store.claim(make("B"),"plan.publish")).toBe(false);
    store.settle("plan","A","plan.publish",{phase:"unknown",error,retryBlocked:false});
    expect(store.claim(make("B"),"plan.publish")).toBe(false);
    expect(store.claim(attempt,"plan.publish")).toBe(true);
    expect(store.getSnapshot().get("plan")).toMatchObject({phase:"sending",attempt:{envelope:{command:{amountMinor:100}}}});
  });
  it("ignores late/wrong-key settlements and clears on session disposal",()=>{
    const store=new PublicationRecoveryStore();store.claim(make(),"plan.publish");
    store.settle("plan","B","plan.publish",{phase:"rejected"});
    expect(store.getSnapshot().size).toBe(1);
    store.close();
    store.settle("plan","A","plan.publish",{phase:"unknown",error,retryBlocked:false});
    expect(store.claim(make(),"plan.publish")).toBe(false);
    expect(store.getSnapshot().size).toBe(0);
    expect(new PublicationRecoveryStore().getSnapshot().size).toBe(0);
  });
  it("keeps blocked unknowns and never dismisses them as successful",()=>{
    const store=new PublicationRecoveryStore();store.claim(make(),"plan.publish");
    store.settle("plan","A","plan.publish",{phase:"unknown",error,retryBlocked:true});
    store.dismiss("plan");
    expect(store.claim(make(),"plan.publish")).toBe(false);
    expect(store.getSnapshot().size).toBe(1);
  });
  it("retains only receipt metadata after acknowledgement and permits explicit dismissal",()=>{
    const store=new PublicationRecoveryStore();store.claim(make(),"plan.publish");
    store.settle("plan","A","plan.publish",{phase:"acknowledged",receipt:{commandId:"receipt",status:"SUCCEEDED",targetId:"plan",result:{secret:"hidden"},invitationToken:"token"}});
    expect(store.getSnapshot().get("plan")).toEqual({operation:"plan.publish",phase:"acknowledged",receipt:{commandId:"receipt",status:"SUCCEEDED",targetId:"plan",result:{}}});
    expect(store.claim(make("B"),"plan.publish")).toBe(false);
    store.markRefreshFailed("plan","other");
    expect(store.getSnapshot().get("plan")).not.toHaveProperty("refreshFailed");
    store.markRefreshFailed("plan","receipt");
    expect(store.getSnapshot().get("plan")).toMatchObject({phase:"acknowledged",refreshFailed:true});
    store.dismiss("plan");expect(store.claim(make("B"),"plan.publish")).toBe(true);
  });
  it("rejects payloads outside the reviewed publication pilot",()=>{
    const store=new PublicationRecoveryStore(), attempt=make();
    attempt.envelope.command.password="secret";
    expect(store.claim(attempt,"plan.publish")).toBe(false);
  });
});

describe("reviewed tariff command expansion",()=>{
  it("separates protected activation from routine draft editing and excludes callback operations",()=>{
    expect(recoveryOperation("plan.update",{},false)).toBe("plan.update");
    expect(recoveryOperation("plan.update",{isActive:true},false)).toBeUndefined();
    expect(recoveryOperation("plan.schedule",{},false)).toBe("plan.schedule");
    expect(recoveryOperation("plan.publish",{},true)).toBeUndefined();
    expect(recoveryOperation("staff.create",{},false)).toBeUndefined();
  });
  it("never reuses a publication key for a different operation on the same plan",()=>{
    const store=new PublicationRecoveryStore(), original=make();
    expect(store.claim(original,"plan.publish")).toBe(true);
    store.settle("plan","A","plan.publish",{phase:"unknown",error,retryBlocked:false});
    expect(store.blocks("plan","plan.update")).toBe(true);
    expect(store.blocks("plan")).toBe(true);
    expect(store.blocks("plan","plan.publish")).toBe(false);
    expect(store.claim(original,"plan.update")).toBe(false);
    store.settle("plan","A","plan.update",{phase:"rejected"});
    expect(store.getSnapshot().get("plan")).toMatchObject({operation:"plan.publish",phase:"unknown"});
  });
  it("stores draft and schedule payloads only under their reviewed operation",()=>{
    const store=new PublicationRecoveryStore();
    const draft={...make(),envelope:{expectedVersion:"1",command:{name:"New",deviceLimit:4}}};
    expect(store.claim(draft,"plan.update")).toBe(true);
    store.settle("plan","A","plan.update",{phase:"rejected"});
    expect(store.claim({...draft,envelope:{...draft.envelope,command:{isActive:true}}},"plan.update")).toBe(false);
    const scheduled=make();scheduled.envelope.command.dueAt="2027-01-01T00:00:00.000Z";
    expect(store.claim(scheduled,"plan.publish")).toBe(false);
    expect(store.claim(scheduled,"plan.schedule")).toBe(true);
    store.settle("plan","A","plan.schedule",{phase:"unknown",error,retryBlocked:false});
    expect(store.claim(scheduled,"plan.schedule")).toBe(true);
  });
});

it("a metadata check resolves only its matching unknown and cannot override a send or another key",()=>{
  const store=new PublicationRecoveryStore(), attempt=make();
  const receipt={commandId:"receipt",status:"SUCCEEDED" as const,targetId:"plan",result:{}};
  store.claim(attempt,"plan.publish");
  expect(store.confirmLookup("plan","A","plan.publish",receipt)).toBe(false);
  store.settle("plan","A","plan.publish",{phase:"unknown",error,retryBlocked:true});
  expect(store.confirmLookup("plan","B","plan.publish",receipt)).toBe(false);
  expect(store.confirmLookup("plan","A","plan.update",receipt)).toBe(false);
  expect(store.confirmLookup("plan","A","plan.publish",{...receipt,targetId:"other"})).toBe(false);
  expect(store.confirmLookup("plan","A","plan.publish",receipt)).toBe(true);
  expect(store.getSnapshot().get("plan")).toMatchObject({phase:"acknowledged",receipt});
  store.close();
  expect(store.confirmLookup("plan","A","plan.publish",receipt)).toBe(false);
});

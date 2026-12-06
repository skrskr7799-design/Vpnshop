import { describe, expect, it } from "vitest";
import { PublicationRecoveryStore, type SavedCommand } from "./publication-recovery-store";
const make=(key="A"):SavedCommand=>({targetId:"plan",key,envelope:{expectedVersion:"1",confirmationId:"proof",command:{name:"Plan",amountMinor:100,currency:"RUB",durationMonths:1,deviceLimit:5}}});
const error={kind:"uncertain",tone:"waiting",recovery:"check-result",outcome:"unknown",title:"Unknown",description:"Check"} as const;
describe("session-scoped publication recovery",()=>{
  it("claims exactly one send and preserves the frozen original across subscribers",()=>{
    const store=new PublicationRecoveryStore(), attempt=make();
    expect(store.claim(attempt)).toBe(true);
    attempt.envelope.command.amountMinor=999;
    expect(store.claim(make("B"))).toBe(false);
    store.settle("plan","A",{phase:"unknown",error,retryBlocked:false});
    expect(store.claim(make("B"))).toBe(false);
    expect(store.claim(attempt)).toBe(true);
    expect(store.getSnapshot().get("plan")).toMatchObject({phase:"sending",attempt:{envelope:{command:{amountMinor:100}}}});
  });
  it("ignores late/wrong-key settlements and clears on session disposal",()=>{
    const store=new PublicationRecoveryStore();store.claim(make());
    store.settle("plan","B",{phase:"rejected"});
    expect(store.getSnapshot().size).toBe(1);
    store.close();
    store.settle("plan","A",{phase:"unknown",error,retryBlocked:false});
    expect(store.claim(make())).toBe(false);
    expect(store.getSnapshot().size).toBe(0);
    expect(new PublicationRecoveryStore().getSnapshot().size).toBe(0);
  });
  it("keeps blocked unknowns and never dismisses them as successful",()=>{
    const store=new PublicationRecoveryStore();store.claim(make());
    store.settle("plan","A",{phase:"unknown",error,retryBlocked:true});
    store.dismiss("plan");
    expect(store.claim(make())).toBe(false);
    expect(store.getSnapshot().size).toBe(1);
  });
  it("retains only receipt metadata after acknowledgement and permits explicit dismissal",()=>{
    const store=new PublicationRecoveryStore();store.claim(make());
    store.settle("plan","A",{phase:"acknowledged",receipt:{commandId:"receipt",status:"SUCCEEDED",targetId:"plan",result:{secret:"hidden"},invitationToken:"token"}});
    expect(store.getSnapshot().get("plan")).toEqual({phase:"acknowledged",receipt:{commandId:"receipt",status:"SUCCEEDED",targetId:"plan",result:{}}});
    expect(store.claim(make("B"))).toBe(false);
    store.markRefreshFailed("plan","other");
    expect(store.getSnapshot().get("plan")).not.toHaveProperty("refreshFailed");
    store.markRefreshFailed("plan","receipt");
    expect(store.getSnapshot().get("plan")).toMatchObject({phase:"acknowledged",refreshFailed:true});
    store.dismiss("plan");expect(store.claim(make("B"))).toBe(true);
  });
  it("rejects payloads outside the reviewed publication pilot",()=>{
    const store=new PublicationRecoveryStore(), attempt=make();
    attempt.envelope.command.password="secret";
    expect(store.claim(attempt)).toBe(false);
  });
});

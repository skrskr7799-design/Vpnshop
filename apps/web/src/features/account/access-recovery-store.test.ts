import { describe,expect,it } from "vitest";
import { AccessRecoveryStore,type AccessTarget } from "./access-recovery-store";
import { accessFailure } from "./access-execution";
import { ApiError } from "../../api/ApiError";
const make=(key="A"):AccessTarget=>({kind:"UNLINK_ONE",selector:"a".repeat(64),label:"Устройство",key});
const receipt={id:"row",kind:"UNLINK_ONE" as const,status:"QUEUED" as const,createdAt:"2026-12-06T00:00:00.000Z",updatedAt:"2026-12-06T00:00:00.000Z"};
describe("customer session recovery",()=>{
  it("retains immutable original across subscribers and blocks parallel or different attempts",()=>{
    const store=new AccessRecoveryStore();store.activate();
    const claim=store.claim(make())!;
    expect(store.claim(make("B"))).toBeUndefined();
    store.fail(claim,accessFailure(new Error("lost"),false));
    expect(store.getSnapshot().attempt?.phase).toBe("unknown");
    expect(store.claim(make("B"))).toBeUndefined();
    const replay=store.claim({...make(),selector:"b".repeat(64)})!;
    expect(replay.target).toEqual(make());
    store.fail(replay,accessFailure(new ApiError(409,"PANEL_ACCESS_PENDING"),true));
    expect(store.getSnapshot().attempt?.phase).toBe("unknown");
  });
  it("keeps exact acknowledgement and refresh independent; rejects stale settlements",()=>{
    const store=new AccessRecoveryStore();store.activate();
    const claim=store.claim(make())!;
    expect(store.acknowledge(claim,receipt)).toBe(true);
    expect(store.getSnapshot().attempt).toBeUndefined();
    store.fail(claim,accessFailure(new Error("late"),false));
    store.finishRefresh("other",true);
    expect(store.getSnapshot().refreshing).toBe(true);
    store.finishRefresh("row",true);
    expect(store.claim(make("B"))).toBeUndefined();
    store.observe([{...receipt,id:"other",status:"CONFIRMED"}]);
    expect(store.getSnapshot().receipt?.status).toBe("QUEUED");
    store.observe([{...receipt,status:"CONFIRMED",updatedAt:"2026-12-06T00:01:00.000Z"}]);
    expect(store.beginRefresh("row")).toBe(true);
    store.finishRefresh("row",false);
    expect(store.claim(make("B"))).toBeDefined();
  });
  it("clears on disposal and ignores old asynchronous completion",()=>{
    const store=new AccessRecoveryStore();store.activate();
    const claim=store.claim(make())!;
    store.close();
    expect(store.acknowledge(claim,receipt)).toBe(false);
    expect(store.claim(make())).toBeUndefined();
    expect(store.getSnapshot()).toEqual({});
    expect(new AccessRecoveryStore().getSnapshot()).toEqual({});
  });
  it("keeps blocked replay unresolved and releases only proven first rejection",()=>{
    const store=new AccessRecoveryStore();store.activate();
    const claim=store.claim(make())!;
    store.fail(claim,accessFailure(new ApiError(409,"PANEL_ROTATION_LIMIT"),false));
    expect(store.getSnapshot().attempt).toBeUndefined();
    const second=store.claim(make("B"))!;
    store.fail(second,accessFailure(new ApiError(409,"IDEMPOTENCY_CONFLICT"),false));
    expect(store.claim(make("B"))).toBeUndefined();
    expect(store.getSnapshot().attempt).toMatchObject({phase:"unknown",retryBlocked:true});
  });
});

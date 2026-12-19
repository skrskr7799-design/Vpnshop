import { describe, expect, it } from "vitest";
import { describeWarningSeconds, adoptionPreview, canRecheckJobRevision, operationCount, inventoryScanCounts, campaignProcessingState, operationWatchPath, watchedInventory, operationWatchInterval } from "./operations-presentation";
describe("warning threshold presentation", () => {
  it.each([[900,"15 мин · 900 сек"],[901,"15 мин 1 с · 901 сек"],[3601,"1 ч 1 с · 3 601 сек"],[86400,"24 ч · 86 400 сек"],[30,"30 с · 30 сек"]])("preserves exact seconds %s", (value, expected) => {
    expect(describeWarningSeconds(value).replace(/\s/g," ")).toBe(expected);
  });
  it("does not guess unknown or invalid values", () => {
    expect(describeWarningSeconds(null)).toBe("Нет данных");
    expect(describeWarningSeconds(29)).toBe("Нет данных");
    expect(describeWarningSeconds(900.5)).toBe("Нет данных");
  });
});

describe("server adoption preview projection", () => {
  const preview = {approval:"a".repeat(64),resolvable:true,panelExpiresAt:"2027-01-01T00:00:00.000Z",
    paidEndsAt:"2027-02-01T00:00:00.000Z",localEndAt:"2027-02-02T00:00:00.000Z",
    resultEndsAt:"2027-02-02T00:00:00.000Z",deviceLimit:5};
  it("preserves authoritative values, does not derive result or disclose extra fields", () => {
    for (const deviceLimit of [null,0,5])
      expect(adoptionPreview({...preview,deviceLimit})).toEqual({...preview,deviceLimit});
    expect(adoptionPreview({...preview,extra:"private metadata"})).toEqual(preview);
    expect(adoptionPreview({...preview,resolvable:false,paidEndsAt:null,localEndAt:null})).toEqual({...preview,resolvable:false,paidEndsAt:null,localEndAt:null});
    const supplied={...preview,resultEndsAt:"2027-03-01T00:00:00.000Z"};
    expect(adoptionPreview(supplied)?.resultEndsAt).toBe(supplied.resultEndsAt);
  });
  it.each([null,[],{}, {...preview,approval:"invalid"}, {...preview,resolvable:"true"}, {...preview,resultEndsAt:"2027-02-30T00:00:00Z"}, {...preview,paidEndsAt:undefined}, {...preview,deviceLimit:-1},{...preview,deviceLimit:undefined}])("rejects incomplete or malformed preview %#", value => {
    expect(adoptionPreview(value)).toBeNull();
  });
});

describe("revision-bound job recheck presentation", () => {
  it.each([0, 3, 2147483647])("preserves a matching numeric revision %s", revision => {
    expect(canRecheckJobRevision(revision, revision)).toBe(true);
  });
  it.each([[3,4],[null,null],[undefined,undefined],[3,undefined],["3","3"],[3,"3"],[-1,-1],[1.5,1.5],[Infinity,Infinity],[NaN,NaN],[Number.MAX_SAFE_INTEGER+1,Number.MAX_SAFE_INTEGER+1]])("rejects absent, invalid or obsolete revision evidence %#", (revision, current) => {
    expect(canRecheckJobRevision(revision, current)).toBe(false);
  });
});

describe("CX-03 operation evidence", () => {
  it.each([null,undefined,-1,1.5,NaN,Infinity,"12",Number.MAX_SAFE_INTEGER+1])("rejects invalid count %#", value => {
    expect(operationCount(value)).toBeNull();
  });
  it("accepts explicit zero and valid integer counts", () => {
    expect(operationCount(0)).toBe(0);
    expect(operationCount(50)).toBe(50);
    expect(inventoryScanCounts(50,"251")).toEqual({value:50,total:251});
    expect(inventoryScanCounts(50,null)).toEqual({value:50,total:null});
    expect(inventoryScanCounts(50,"0xFF")).toEqual({value:50,total:null});
  });
  it("completion requires a real timestamp, not processed count", () => {
    expect(campaignProcessingState(null)).toBe("В обработке");
    expect(campaignProcessingState(undefined)).toBe("Состояние неизвестно");
    expect(campaignProcessingState("bad")).toBe("Состояние неизвестно");
    expect(campaignProcessingState("2026-12-17T10:00:00.000Z")).toBe("Завершена");
  });
});

describe("CX-03B explicit operation observation", () => {
  const inventory = {kind:"inventory",id:"scan-1"} as const;
  const campaign = {kind:"campaign",id:"campaign-1"} as const;
  it("uses the exact existing source and selected record", () => {
    expect(operationWatchPath(inventory)).toBe("/operations/inventory");
    expect(operationWatchPath(campaign)).toBe("/segments/campaign/campaign-1");
    expect(watchedInventory(inventory,{items:[{id:"scan-2",status:"COMPLETED"},{id:"scan-1",status:"RUNNING"}]})?.status).toBe("RUNNING");
    expect(watchedInventory(inventory,{items:[{id:"scan-2",status:"COMPLETED"}]})).toBeUndefined();
  });
  it("polls only explicit permitted observations and stops on authoritative terminal state", () => {
    expect(operationWatchInterval(null,undefined,false)).toBe(false);
    expect(operationWatchInterval(inventory,undefined,true)).toBe(false);
    expect(operationWatchInterval(inventory,{items:[{id:"scan-2",status:"COMPLETED"}]},false)).toBe(5000);
    for (const status of ["COMPLETED","CANCELED","FAILED"]) {
      expect(operationWatchInterval(inventory,{items:[{id:"scan-1",status}]},false)).toBe(false);
    }
    expect(operationWatchInterval(campaign,{total:5,processed:5,completedAt:null},false)).toBe(4000);
    expect(operationWatchInterval(campaign,{total:5,processed:5,completedAt:"2026-12-17T10:00:00.000Z"},false)).toBe(false);
    expect(operationWatchInterval(campaign,undefined,true)).toBe(false);
  });
});

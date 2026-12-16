import { describe, expect, it } from "vitest";
import { describeWarningSeconds, adoptionPreview, canRecheckJobRevision } from "./operations-presentation";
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
    expect(adoptionPreview({...preview,extra:"private metadata"})).toEqual(preview);
    expect(adoptionPreview({...preview,resolvable:false,paidEndsAt:null,localEndAt:null})).toEqual({...preview,resolvable:false,paidEndsAt:null,localEndAt:null});
    const supplied={...preview,resultEndsAt:"2027-03-01T00:00:00.000Z"};
    expect(adoptionPreview(supplied)?.resultEndsAt).toBe(supplied.resultEndsAt);
  });
  it.each([null,[],{}, {...preview,approval:"invalid"}, {...preview,resolvable:"true"}, {...preview,resultEndsAt:"2027-02-30T00:00:00Z"}, {...preview,paidEndsAt:undefined}, {...preview,deviceLimit:0}])("rejects incomplete or malformed preview %#", value => {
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

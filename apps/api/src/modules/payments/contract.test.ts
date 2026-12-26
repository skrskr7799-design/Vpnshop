import { expect, it, vi } from "vitest";
import { money, orderMoney, trustedAction, invoke, type Provider, type PinnedContext } from "./contract";

it("keeps minor units exact, with asset scale and commercial limits", () => {
  expect(JSON.stringify(money("USD", 999999999999999999n))).toBe('{"asset":"USD","scale":2,"minor":"999999999999999999"}');
  expect(money("XTR", "100").scale).toBe(0);
  for (const value of ["001", "-1", "+2", "0.1", "1e2", "1000000000000000000"]) {
    expect(() => money("RUB", value)).toThrow();
  }
  for (const value of [0, 1.2, 2147483648]) expect(() => orderMoney("RUB", value)).toThrow();
});

it("rejects unsafe actions and undeclared operations before transport", () => {
  for (const url of ["https://evil.invalid", "javascript:void(0)", "https://user@ok.invalid"]) {
    expect(() => trustedAction({type:"REDIRECT", url}, ["https://ok.invalid"])).toThrow();
  }
  const probeHealth = vi.fn();
  const adapter: Provider = {
    descriptor: {providerId:"TEST",adapterVersion:"1",schemaVersion:1,contracts:{probeHealth:["1"]},
      methods:["CARD"],assets:["RUB"],actions:["WAIT"],origins:[]},
    ports: { createPayment: vi.fn(), probeHealth },
  };
  const ctx: PinnedContext = {providerId:"TEST",adapterVersion:"1",schemaVersion:1,environment:"MOCK",
    accountId:"a",merchant:"merchant",revision:1,policyRevision:1,api:{probeHealth:"1"},verified:[],
    salesChannel:"WEB",secretRef:"fixture",keyVersion:1};
  expect(() => invoke(adapter,ctx,"probeHealth",undefined)).toThrow("UNSUPPORTED");
  expect(() => invoke(adapter,ctx,"cancelUnpaid","invoice")).toThrow("UNSUPPORTED");
  expect(probeHealth).not.toHaveBeenCalled();
});

it("refuses silent truncation at the PostgreSQL millisecond boundary",async()=>{
  const {movementSchema} = await import("./provider");
  const movement = {key:"a",kind:"CAPTURE",amountMinor:"20",currency:"RUB",originalMovementKey:null};
  expect(movementSchema.safeParse({...movement,providerTime:"2026-01-01T00:00:00.1234Z"}).success).toBe(false);
  expect(movementSchema.safeParse({...movement,providerTime:"2026-01-01T00:00:00.123Z"}).success).toBe(true);
});

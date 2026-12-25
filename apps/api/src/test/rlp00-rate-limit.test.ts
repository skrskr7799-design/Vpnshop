import Fastify from "fastify";
import rateLimit from "@fastify/rate-limit";
import { describe, expect, it } from "vitest";
import { registerErrorHandler } from "../lib/error-handler";

// Research fixture: pinned real dependency, injection only; no listen(),
// database, external API, production credentials or production traffic.
// These assertions characterize the baseline, not the desired future policy.
async function fixture(max = 120, trustProxy: false | string[] = false, cache?: number) {
  const app = Fastify({ trustProxy, logger: false });
  registerErrorHandler(app);
  await app.register(rateLimit, { global: true, max, timeWindow: "1 minute", ...(cache === undefined ? {} : { cache }) });
  let admitted = 0;
  app.get("/read-a", req => ({ ip: req.ip }));
  app.get("/read-b", req => ({ ip: req.ip }));
  app.get("/health", () => ({ status: "ok" }));
  app.post("/operation", {
    config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
    preHandler: async () => { admitted++; },
  }, () => ({ ok: true }));
  await app.ready();
  return { app, admitted: () => admitted };
}
const peer = "192.0.2.10";

describe("RLP-00 baseline limiter contract (isolated)", () => {
  for (const max of [120, 300]) {
    it("shares the ordinary route budget at " + max, async () => {
      const { app } = await fixture(max);
      try {
        for (let n = 0; n < max; n++) {
          expect((await app.inject({ url: n % 2 ? "/read-a" : "/read-b", remoteAddress: peer })).statusCode).toBe(200);
        }
        const denied = await app.inject({ url: "/read-a", remoteAddress: peer });
        expect(denied.statusCode).toBe(429);
        expect(Number(denied.headers["retry-after"])).toBeGreaterThan(0);
        expect(Number(denied.headers["retry-after"])).toBeLessThanOrEqual(60);
        expect(denied.json()).toEqual({ error: { code: "BAD_REQUEST" } });
        expect((await app.inject({ url: "/read-b", remoteAddress: "192.0.2.11" })).statusCode).toBe(200);
      } finally { await app.close(); }
    });
  }

  it("custom route policy is independent of the ordinary bucket and rejects before preHandler", async () => {
    const { app, admitted } = await fixture(2);
    try {
      for (let n = 0; n < 2; n++) expect((await app.inject({ url: "/read-a", remoteAddress: peer })).statusCode).toBe(200);
      for (let n = 0; n < 10; n++) {
        expect((await app.inject({ method: "POST", url: "/operation", remoteAddress: peer })).statusCode).toBe(200);
      }
      expect((await app.inject({ method: "POST", url: "/operation", remoteAddress: peer })).statusCode).toBe(429);
      expect(admitted()).toBe(10);
      expect((await app.inject({ url: "/read-b", remoteAddress: peer })).statusCode).toBe(429);
    } finally { await app.close(); }
  });

  it("ordinary health probe shares a resolved IP budget", async () => {
    const { app } = await fixture(1);
    try {
      expect((await app.inject({ url: "/read-a", remoteAddress: peer })).statusCode).toBe(200);
      expect((await app.inject({ url: "/health", remoteAddress: peer })).statusCode).toBe(429);
      expect((await app.inject({ url: "/health", remoteAddress: "192.0.2.11" })).statusCode).toBe(200);
    } finally { await app.close(); }
  });

  it("does not trust a forwarded address from an untrusted peer", async () => {
    const { app } = await fixture(1, ["192.0.2.20"]);
    try {
      const first = await app.inject({ url: "/read-a", remoteAddress: peer, headers: { "x-forwarded-for": "198.51.100.1" } });
      expect(first.json()).toEqual({ ip: peer });
      expect((await app.inject({ url: "/read-a", remoteAddress: peer, headers: { "x-forwarded-for": "198.51.100.2" } })).statusCode).toBe(429);
    } finally { await app.close(); }
  });

  it("distinguishes resolved client addresses behind an explicitly trusted peer", async () => {
    const { app } = await fixture(1, ["192.0.2.20"]);
    try {
      const request = (ip: string) => app.inject({ url: "/read-a", remoteAddress: "192.0.2.20", headers: { "x-forwarded-for": ip } });
      expect((await request("198.51.100.1")).json()).toEqual({ ip: "198.51.100.1" });
      expect((await request("198.51.100.2")).statusCode).toBe(200);
      expect((await request("198.51.100.1")).statusCode).toBe(429);
    } finally { await app.close(); }
  });

  it("local budgets are not shared between independent instances", async () => {
    const first = await fixture(1), second = await fixture(1);
    try {
      expect((await first.app.inject({ url: "/read-a", remoteAddress: peer })).statusCode).toBe(200);
      expect((await first.app.inject({ url: "/read-a", remoteAddress: peer })).statusCode).toBe(429);
      expect((await second.app.inject({ url: "/read-a", remoteAddress: peer })).statusCode).toBe(200);
    } finally { await first.app.close(); await second.app.close(); }
  });

  it("bounded local cache can evict an active bucket (small synthetic cache)", async () => {
    const { app } = await fixture(1, false, 2);
    try {
      expect((await app.inject({ url: "/read-a", remoteAddress: peer })).statusCode).toBe(200);
      expect((await app.inject({ url: "/read-a", remoteAddress: peer })).statusCode).toBe(429);
      for (let n = 20; n < 26; n++) {
        expect((await app.inject({ url: "/read-a", remoteAddress: "192.0.2." + n })).statusCode).toBe(200);
      }
      expect((await app.inject({ url: "/read-a", remoteAddress: peer })).statusCode).toBe(200);
    } finally { await app.close(); }
  });
});

import Fastify from "fastify";
import cookie from "@fastify/cookie";
import { expect, it } from "vitest";
import { buildApp } from "../app";
import { buildAdminApp } from "../modules/admin/admin-app";
import { authenticateForName } from "../modules/auth/authenticate";
import { requireAdmin } from "../modules/admin/admin.middleware";
import { createSession } from "../modules/auth/session.service";
import { createEnrolledAdmin } from "../modules/admin/admin.test-helpers";
import { registerErrorHandler } from "../lib/error-handler";
import { AppError } from "../lib/errors";
import { AdmissionBudget, resolvedSourceKey, verifiedActorKey } from "../research/admission-prototype";
import { routeInventory } from "../research/route-inventory";
import { resetDatabase, checkTestDatabase } from "./db";
import { createUser } from "./factories";

it("RLP-01A inventories declared policies from actual registered routes", async () => {
  await checkTestDatabase();
  const pub = routeInventory("public"), staff = routeInventory("admin");
  const web = await buildApp({ researchRouteObserver: pub.observe });
  const admin = await buildAdminApp({ panel: { getMetadata: async () => ({ version: "3.4.9" }) }, logger: false,
    allowedCidrs: ["192.0.2.0/24"], researchRouteObserver: staff.observe });
  try {
    await web.ready(); await admin.ready();
    for (const [realm, inventory] of [["public", pub], ["admin", staff]] as const) {
      const rows = inventory.list();
      expect(rows.length).toBeGreaterThan(20);
      expect(rows.every(row => row.policy.kind === "default" || row.policy.kind === "custom" || row.policy.kind === "diagnostic")).toBe(true);
      const find = (method: string, template: string) => rows.find(r => r.method === method && r.template === template)?.policy;
      expect(find("GET", realm === "public" ? "/api/auth/me" : "/api/me")).toEqual({
        kind: "default", max: realm === "public" ? 120 : 300, window: "1 minute",
      });
      expect(find("POST", "/api/auth/login")).toEqual({ kind: "custom", max: 10, window: "15 minutes" });
      if (realm === "public") {
        expect(find("POST", "/api/me/subscription/access")).toEqual({ kind: "custom", max: 10, window: "1 minute" });
        expect(find("POST", "/webhooks/platega/:account")).toEqual({ kind: "custom", max: 120, window: "1 minute" });
        expect(find("GET", "/api/health")).toEqual({kind:"diagnostic",profile:"probe-v1"});
      } else {
        expect(find("POST", "/api/auth/step-up")).toEqual({ kind: "custom", max: 8, window: "1 minute" });
        expect(find("GET", "/health")).toEqual({kind:"diagnostic",profile:"probe-v1"});
        expect(find("GET", "/api/health")).toEqual({kind:"diagnostic",profile:"probe-v1"});
      }
      console.log("RLP01 " + JSON.stringify({ kind: "declaredRoutes", realm, count: rows.length, rows }));
    }
  } finally { await web.close(); await admin.close(); }
});

it("RLP-01A proves prototype actor isolation only after real live authentication", async () => {
  await resetDatabase();
  const customer = await createUser(), other = await createUser();
  const first = (await createSession(customer, {})).accessToken;
  const second = (await createSession(customer, {})).accessToken;
  const third = (await createSession(other, {})).accessToken;
  const owner = await createEnrolledAdmin("rlp01-fixture@example.invalid", "OWNER");
  // Isolated test route, not a modification of the deployed app or old limiter.
  // Frozen time and deliberately tiny budgets prove semantics, not capacity.
  const app = Fastify({ logger: false, trustProxy: false });
  await app.register(cookie);
  registerErrorHandler(app);
  app.decorateRequest("auth", null); app.decorateRequest("admin", null);
  const source = new AdmissionBudget({ rate: 1, windowMs: 1000, burst: 32, maxKeys: 4 });
  const publicActors = new AdmissionBudget({ rate: 1, windowMs: 1000, burst: 2, maxKeys: 4 });
  const adminActors = new AdmissionBudget({ rate: 1, windowMs: 1000, burst: 2, maxKeys: 4 });
  let customerExecutions = 0, staffExecutions = 0;
  app.addHook("onRequest", async req => {
    if (!source.take(resolvedSourceKey(req.ip), 0).allowed) throw new AppError(429, "RATE_LIMIT_EXCEEDED");
  });
  app.get("/customer", { preHandler: [authenticateForName, async req => {
    const key = verifiedActorKey("public", req);
    if (!key) throw new AppError(401, "UNAUTHENTICATED");
    if (!publicActors.take(key, 0).allowed) throw new AppError(429, "RATE_LIMIT_EXCEEDED");
  }] }, () => { customerExecutions++; return { ok: true }; });
  app.get("/staff", { preHandler: [requireAdmin(), async req => {
    const key = verifiedActorKey("admin", req);
    if (!key) throw new AppError(401, "UNAUTHENTICATED");
    if (!adminActors.take(key, 0).allowed) throw new AppError(429, "RATE_LIMIT_EXCEEDED");
  }] }, () => { staffExecutions++; return { ok: true }; });
  const request = (token?: string, ip = "192.0.2.1") => app.inject({
    url: "/customer", remoteAddress: ip, ...(token ? { cookies: { vpn_at: token } } : {}),
    headers: { "x-user-id": other.id, "x-forwarded-for": "198.51.100.1" },
  });
  try {
    expect((await request()).statusCode).toBe(401);
    expect((await request("not-a-valid-token")).statusCode).toBe(401);
    expect(publicActors.size).toBe(0);
    expect((await request(first)).statusCode).toBe(200);
    expect((await request(second)).statusCode).toBe(200);
    expect((await request(first, "192.0.2.2")).statusCode).toBe(429);
    expect((await request(third)).statusCode).toBe(200);
    expect(publicActors.size).toBe(2);
    expect(customerExecutions).toBe(3);
    expect((await app.inject({ url: "/staff", cookies: { vpn_admin: first }, remoteAddress: "192.0.2.1" })).statusCode).toBe(401);
    expect(adminActors.size).toBe(0);
    expect((await app.inject({ url: "/staff", cookies: { vpn_admin: owner.sessionToken }, remoteAddress: "192.0.2.1" })).statusCode).toBe(200);
    expect(staffExecutions).toBe(1);
  } finally { await app.close(); }
});

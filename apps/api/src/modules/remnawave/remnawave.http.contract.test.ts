import { createServer, type ServerResponse } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { expect, it } from "vitest";
import { assignmentPanel } from "./remnawave.assignment";
import { RemnawaveClient } from "./remnawave.client";
import { PANEL_USER } from "./remnawave.fixtures";

it("uses the pinned routes and sanitized failures against an isolated HTTP server", async () => {
  let user = { ...PANEL_USER, description: "vpnshop:staging-http-test:marker" };
  const calls: string[] = [];
  const patches: unknown[] = [];
  let behavior: "normal" | "timeout" | "proxy404" | "redirect" | "oversize" = "normal";
  const send = (res: ServerResponse, status: number, body: unknown) =>
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  const server = createServer(async (req, res) => {
    calls.push(`${req.method} ${req.url}`);
    if (behavior === "timeout") return; // The client supplies the deadline.
    if (behavior === "proxy404") return send(res, 404, { message: "outbound-token" });
    if (behavior === "redirect") return res.writeHead(302, { location: "/unexpected" }).end();
    if (behavior === "oversize") return send(res, 200, { padding: "x".repeat(300_000) });
    if (req.headers.authorization !== "Bearer outbound-token") return send(res, 403, {});
    const query = new URL(req.url ?? "/", "http://localhost");
    if (req.method === "GET" && query.searchParams.has("filters")) {
      if (query.searchParams.get("filters")?.includes("telegramId")) {
        return send(res, 200, { response: { users: [], total: 0, evidence: { scope: "complete-exact-identity" } } });
      }
      return send(res, 200, { response: { users: [user], total: 1 } });
    }
    let raw = "";
    for await (const chunk of req) raw += chunk;
    if (req.method === "POST" && req.url?.endsWith("/disable")) user.status = "DISABLED";
    else if (req.method === "POST" && req.url?.endsWith("/enable")) user.status = "ACTIVE";
    else if (raw) {
      const input = JSON.parse(raw);
      if (req.method === "PATCH") patches.push(input);
      user = { ...user, ...input, activeInternalSquads: input.activeInternalSquads?.map((uuid: string) => ({ uuid, name: "Fixture" })) ?? user.activeInternalSquads };
    }
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ response: user }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const client = new RemnawaveClient({ baseUrl: origin, token: "outbound-token", readRetries: 0, strictErrors: true, timeoutMs: 200 });
  const panel = assignmentPanel(client, { instance: "staging-http-test", origin, linkOrigin: "https://panel.example.com", timeoutMs: 200 });
  try {
    const profile = { expiresAt: new Date(PANEL_USER.expireAt), deviceLimit: 3, squads: [PANEL_USER.activeInternalSquads[0]!.uuid] };
    await panel.createUser(PANEL_USER.username, user.description, profile);
    expect(await panel.findUser(PANEL_USER.username)).toMatchObject({ marker: user.description });
    await panel.updateAbsoluteProfile(7, profile);
    await panel.disableUser(7);
    expect((await panel.readBack(7))?.status).toBe("DISABLED");
    await panel.enableUser(7);
    expect((await panel.getSubscriptionLink(7))?.url).toBe(PANEL_USER.subscriptionUrl);
    expect(calls).toEqual([
      "POST /api/users/", `GET /api/users/by-username/${PANEL_USER.username}`, "PATCH /api/users/",
      "POST /api/users/7/actions/disable", "GET /api/users/7", "POST /api/users/7/actions/enable", "GET /api/users/7",
    ]);
    expect(patches).toEqual([{ id: 7, expireAt: profile.expiresAt.toISOString() }]);
    for (const deviceLimit of [0, null, 5]) {
      await panel.updateAbsoluteProfile(7, { ...profile, deviceLimit, squads: [] }, true);
      expect(patches.at(-1)).toEqual({ id: 7, expireAt: profile.expiresAt.toISOString(), hwidDeviceLimit: deviceLimit });
      expect(await panel.readBack(7)).toMatchObject({ deviceLimit, squads: profile.squads });
    }
    const lookup = await client.findUsersByContact("email", "synthetic+fixture@example.invalid");
    expect(lookup).toMatchObject({ total: 1 });
    const request = new URL(calls.at(-1)!.slice(4), origin);
    expect(request.pathname).toBe("/api/users/");
    expect(request.searchParams.get("size")).toBe("10");
    expect(JSON.parse(request.searchParams.get("filters")!)).toEqual([{ id: "email", value: "synthetic+fixture@example.invalid" }]);
    expect(JSON.parse(request.searchParams.get("filterModes")!)).toEqual({ email: "contains" });
    expect(panel.findUsersByContact).toBeUndefined();
    const discovery = assignmentPanel(client, { instance: panel.instance, origin, linkOrigin: "https://panel.example.com",
      timeoutMs: 200, allowAdoption: true, discoveryTag: "FIXTURE" });
    expect(await discovery.findUsersByContact!("telegramId", "123456")).toEqual({ total: 0, users: [] });
    behavior = "proxy404";
    await expect(panel.findUser(PANEL_USER.username)).rejects.toMatchObject({ message: "Remnawave returned 404" });
    behavior = "timeout";
    await expect(panel.updateAbsoluteProfile(7, profile)).rejects.toMatchObject({ kind: "unavailable" });
    behavior = "redirect";
    await expect(panel.readBack(7)).rejects.toMatchObject({ kind: "unavailable" });
    expect(calls).not.toContain("GET /unexpected");
    behavior = "oversize";
    await expect(panel.readBack(7)).rejects.toMatchObject({ kind: "invalid_response" });
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

it("pages visible 3.4.11 matches without treating substring hits or partial pages as exact evidence", async () => {
  const pages: number[] = [];
  let truncated = false;
  const server = createServer((req, res) => {
    const url = new URL(req.url!, "http://localhost");
    const send = (response: unknown) => res.writeHead(200, { "content-type":"application/json" }).end(JSON.stringify({ response }));
    if (url.pathname.endsWith("/metadata")) return send({ version: "3.4.11" });
    if (req.method !== "GET" || url.pathname !== "/api/users/") return res.writeHead(403).end();
    const start = Number(url.searchParams.get("start"));
    pages.push(start);
    const users = Array.from({ length: start ? (truncated ? 0 : 1) : 50 }, (_, i) => ({
      ...PANEL_USER, id: 51 - start - i, email: start ? "TEst@example.org" : "xtest@example.org",
      telegramId: start ? 123 : 1234, createdAt: "2025-01-01T00:00:00Z",
    }));
    return send({ users, total: 51 });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    const panel = assignmentPanel(new RemnawaveClient({ baseUrl: origin, token: "fixture", readRetries: 0 }), {
      origin, instance: "test", linkOrigin: "https://panel.example.org", timeoutMs: 1000 });
    for (const [field, value] of [["email","test@example.org"],["telegramId","123"]] as const) {
      const matches = await panel.searchVisibleContacts!(field, value, async () => {});
      expect(matches.map(user => user.id)).toEqual([1]);
      expect(matches[0]?.adoptionDigest).toHaveLength(64);
    }
    expect(pages).toEqual([0,50,0,50]);
    truncated = true;
    await expect(panel.searchVisibleContacts!("email", "test@example.org", async () => {}))
      .rejects.toMatchObject({ kind: "invalid_response" });
  } finally { server.close(); }
});

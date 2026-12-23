import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { stagingPanel } from "./staging-panel";
import { PANEL_USER } from "../modules/remnawave/remnawave.fixtures";
import { inspectPanel } from "../modules/remnawave/remnawave.compat";

const marker = "vpnshop:primary:123";
const squad = PANEL_USER.activeInternalSquads[0]!.uuid;
vi.mock("../lib/prisma", () => ({ prisma: { $queryRaw: async () => [{ remaining: 0n }], panelBinding: { findFirst: async () =>
  ({ panelInstance: "primary", origin: "https://original.test", subscription: { userId: "owner" }, remoteUserId: 7n, marker, username: PANEL_USER.username }) } } }));
const response = (data: unknown) => Response.json({ response: data });
beforeEach(() => {
  for (const [name, value] of Object.entries({
    ENABLED: "true", REVISION_MODE: "production", STAGING_ORIGIN: "http://panel:3000",
    STAGING_LINK_ORIGIN: "https://links.example.org", STAGING_TOKEN: "fixture",
    STAGING_INSTANCE: "primary", STAGING_SQUADS: squad, STAGING_API_KEY: "",
  })) vi.stubEnv("REMNAWAVE_" + name, value);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it.each(["http", "https"])("production %s controls headers independently", async protocol => {
  vi.stubEnv("REMNAWAVE_STAGING_ORIGIN", protocol + "://private:3000");
  for (const proxy of [true, false]) for (const key of ["", "key"]) {
    vi.stubEnv("REMNAWAVE_TRUSTED_PROXY_HEADERS", String(proxy));
    vi.stubEnv("REMNAWAVE_STAGING_API_KEY", key);
    const fetch = vi.fn(async (_url: string, _options: RequestInit) => response({ version: "3.4.11" }));
    vi.stubGlobal("fetch", fetch);
    await stagingPanel(1000)!.client.getMetadata();
    const [url, options] = fetch.mock.calls[0]!;
    expect(url.toString()).toContain(protocol + "://private:3000/api/system/metadata");
    const headers = new Headers(options.headers);
    expect(headers.get("Authorization")).toBe("Bearer fixture");
    expect(headers.get("X-Api-Key")).toBe(key || null);
    expect(headers.get("X-Forwarded-Proto")).toBe(proxy ? "https" : null);
    expect(headers.get("X-Forwarded-For")).toBe(proxy ? "127.0.0.1" : null);
    expect(options.redirect).toBe("error");
  }
});
it("keeps legacy staging opt-in and requires HTTPS subscription origin", () => {
  vi.stubEnv("REMNAWAVE_ENABLED", undefined);
  expect(stagingPanel(500)).toBeUndefined();
  vi.stubEnv("REMNAWAVE_REVISION_MODE", "staging");
  vi.stubEnv("REMNAWAVE_STAGING_INSTANCE", "staging-fixture");
  expect(stagingPanel(500)?.panel.instance).toBe("staging-fixture");
  vi.stubEnv("REMNAWAVE_STAGING_LINK_ORIGIN", "http://links");
  expect(() => stagingPanel(500)).toThrow();
});
it("keeps binding origin, refuses foreign route and retries verification before access", async () => {
  vi.stubEnv("REMNAWAVE_BINDING_ORIGIN", "https://original.test");
  vi.stubEnv("REMNAWAVE_ACCESS_WRITES_ENABLED", "true");
  const fetch = vi.fn().mockResolvedValueOnce(response(PANEL_USER))
    .mockResolvedValueOnce(response({ ...PANEL_USER, description: marker }))
    .mockResolvedValueOnce(response({ version: "3.4.11" }));
  vi.stubGlobal("fetch", fetch);
  const { panel } = stagingPanel(1000)!;
  expect(panel.origin).toBe("https://original.test");
  await expect(panel.accessWrites!.assertSupported()).rejects.toThrow("PANEL_IDENTITY_MISMATCH");
  expect(fetch).toHaveBeenCalledTimes(1);
  await panel.accessWrites!.assertSupported();
  expect(fetch).toHaveBeenCalledTimes(3);
});
it.each(["3.4.9", "3.4.11"])("worker %s records failures and recovery", async version => {
  const fetch = vi.fn().mockResolvedValueOnce(response({ version }))
    .mockResolvedValueOnce(response({ internalSquads: PANEL_USER.activeInternalSquads }))
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(response({ version: "3.4.12" }))
    .mockResolvedValueOnce(response({ version })).mockResolvedValueOnce(response({ internalSquads: [] }))
    .mockResolvedValueOnce(response({ version })).mockResolvedValueOnce(response({ internalSquads: PANEL_USER.activeInternalSquads }));
  vi.stubGlobal("fetch", fetch);
  const { client, squads } = stagingPanel(1000)!;
  const ok = await inspectPanel(client, squads, null);
  expect(ok.reason).toBeNull();
  expect(await inspectPanel(client, squads, ok.lastSuccess)).toMatchObject({ authorized: false, lastSuccess: ok.checkedAt });
  expect((await inspectPanel(client, squads, null)).reason).toBe("PANEL_CONTRACT_MISMATCH");
  expect((await inspectPanel(client, squads, null)).reason).toBe("PANEL_SQUAD_UNKNOWN");
  expect((await inspectPanel(client, squads, null)).reason).toBeNull();
});

it("shares route verification, expires it before writes and stream pages, and never admits through diagnostics", async () => {
  vi.stubEnv("REMNAWAVE_BINDING_ORIGIN", "https://original.test");
  const time = vi.spyOn(performance, "now").mockReturnValue(0);
  const log = { warn: vi.fn() };
  let version = "3.4.11", proof = 0;
  const fetch = vi.fn(async (url: string, options: RequestInit) => {
    if (options.method !== "GET") throw new Error("unexpected mutation");
    switch (new URL(url).pathname) {
      case "/api/users/7":
        proof++;
        return response({ ...PANEL_USER, description: marker });
      case "/api/system/metadata": return response({ version });
      case "/api/internal-squads/": return response({ internalSquads: PANEL_USER.activeInternalSquads });
      default: throw new Error("unexpected path");
    }
  });
  vi.stubGlobal("fetch", fetch);
  try {
    const { readiness, client, panel, squads } = stagingPanel(1000)!;
    await Promise.all([client.getMetadata(true), client.getMetadata(), client.listInternalSquads()]);
    expect(proof).toBe(1);
    expect((await inspectPanel(client, squads, null)).reason).toBeNull();
    expect(readiness.current()).toBe(false);
    expect(readiness.report).toBeUndefined();
    time.mockReturnValue(100);
    expect(await readiness.check(log)).toBe(true);
    const search = await panel.openIdentitySearch!(async () => {});
    expect(search).toBeDefined();
    time.mockReturnValue(300_000);
    const before = fetch.mock.calls.length;
    await expect(panel.disableUser(7)).rejects.toMatchObject({ kind: "unavailable" });
    await expect(search!("telegramId", "123")).rejects.toMatchObject({ kind: "unavailable" });
    expect(fetch).toHaveBeenCalledTimes(before);
    await client.getMetadata(true);
    expect(proof).toBe(2);
    expect(readiness.current()).toBe(false);
    expect(readiness.report?.reason).toBe("PANEL_CHECK_UNAVAILABLE");
    expect(await readiness.check(log)).toBe(true);
    version = "3.4.10";
    expect(await client.supportsIdentityStream()).toBe(false);
    expect(readiness.current()).toBe(false);
    expect(await readiness.check(log)).toBe(true);
    expect(proof).toBe(3);
    expect(readiness.current("identityStream")).toBe(false);
    await expect(search!("telegramId", "123")).rejects.toMatchObject({ kind: "unavailable" });
  } finally { time.mockRestore(); }
});

it("redacts malformed version data and never logs panel response bodies", async () => {
  const canary = "synthetic-private-token";
  vi.stubGlobal("fetch", vi.fn(async () => response({ version: canary })));
  const { readiness } = stagingPanel(1000)!;
  const warn = vi.fn();
  expect(await readiness.check({ warn })).toBe(false);
  expect(readiness.report).toMatchObject({ version: "unknown", reason: "PANEL_CONTRACT_MISMATCH" });
  expect(JSON.stringify([readiness.report, warn.mock.calls])).not.toContain(canary);
});

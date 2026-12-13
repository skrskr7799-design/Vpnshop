import { afterEach, expect, it, vi } from "vitest";
import { assignmentPanel } from "./remnawave.assignment";
import { RemnawaveClient } from "./remnawave.client";
import { supportsPanel } from "./remnawave.compat";
import { PANEL_USER } from "./remnawave.fixtures";

const origin = "https://panel.example.invalid";
const squad = PANEL_USER.activeInternalSquads[0]!;
const installation = { origin, instance: "staging-compat", allowedSquads: [squad.uuid], linkOrigin: origin, timeoutMs: 100 };
const log = { warn: vi.fn() };
afterEach(() => { vi.restoreAllMocks(); log.warn.mockClear(); });

function fixture(version: string) {
  const state = { version, metadataStatus: 200, squadStatus: 200, writeStatus: 200, missing: false };
  const calls: string[] = [];
  const client = new RemnawaveClient({
    baseUrl: origin, token: "synthetic-token", apiKey: "synthetic-proxy", readRetries: 0, strictErrors: true,
    installation: { instance: installation.instance, squads: installation.allowedSquads },
    fetchImpl: async (input, init) => {
      const path = new URL(String(input)).pathname;
      const headers = new Headers(init?.headers);
      calls.push(init?.method + " " + path);
      if (headers.get("authorization") !== "Bearer synthetic-token" || headers.get("x-api-key") !== "synthetic-proxy")
        return new Response(null, { status: 401 });
      const reply = (response: unknown, status = 200) => Response.json(status === 200 || status === 206 ? { response }
        : { statusCode: status, message: "synthetic-token" }, { status });
      if (path === "/api/system/metadata") return reply({ version: state.version }, state.metadataStatus);
      if (path === "/api/internal-squads/") return reply({ internalSquads: state.missing ? [] : [squad] }, state.squadStatus);
      if (path === "/api/users/") return init?.method === "GET" ? reply({ users: [PANEL_USER], total: 1 })
        : reply(PANEL_USER, state.writeStatus);
      if (path === "/api/users/7") return reply(PANEL_USER);
      if (path === "/api/users/7/actions/revoke") return reply(PANEL_USER, state.writeStatus);
      if (path === "/api/hwid/devices/7") return reply({ total: 0, devices: [] });
      if (path === "/api/users/stream") return reply({ users: [], hasMore: false, nextCursor: null });
      throw new Error("Unexpected operation");
    },
  });
  const panel = assignmentPanel(client, { ...installation, accessWrites: true, allowAdoption: true, discoveryTag: "TEST" });
  return { client, panel, state, calls, check: () => client.readiness!.check(log) };
}

it.each(["3.4.9", "3.4.10", "3.4.11"])("uses scoped reads and gated operations for %s", async version => {
  const { panel, check, client } = fixture(version);
  expect(await check()).toBe(true);
  expect(await panel.readBack(7)).toMatchObject({ id: 7 });
  expect(await panel.readUsersPage!(0, 10)).toMatchObject({ total: 1 });
  expect(await panel.findUsersByContact!("telegramId", "123")).toMatchObject({ total: 1 });
  expect(await panel.getUserDevices!(7)).toEqual({ total: 0, devices: [] });
  await panel.accessWrites!.assertSupported();
  await panel.accessWrites!.rotate(7, "synthetic-replacement");
  await client.updateUser({ id: 7, hwidDeviceLimit: 5 });
  const stream = await panel.openIdentitySearch!(async () => {});
  if (version === "3.4.11") expect(await stream!("telegramId", "123")).toEqual({ users: [], total: 0 });
  else expect(stream).toBeUndefined();
  expect(panel.contractCurrent!()).toBe(true);
  const restricted = assignmentPanel(client, installation);
  expect(restricted.accessWrites).toBeUndefined();
  expect(restricted.updateContacts).toBeUndefined();
  expect(restricted.findUsersByContact).toBeUndefined();
});

it.each(["3.4.12", "3.5.0", "4.0.0", "3.4.11-beta", "3.4.11 ", "3.4", "", "constructor", "__proto__"])(
  "pauses unknown version %j without trusting a numeric range", async version => {
    const { panel, check, calls } = fixture(version);
    expect(await check()).toBe(false);
    expect(log.warn).toHaveBeenCalledWith({ reasonCode: "PANEL_CONTRACT_MISMATCH" }, expect.any(String));
    expect(await panel.openIdentitySearch!(async () => {})).toBeUndefined();
    await expect(panel.accessWrites!.assertSupported()).rejects.toThrow("PANEL_ACCESS_CONTRACT");
    await expect(panel.disableUser(7)).rejects.toMatchObject({ kind: "unavailable" });
    await expect(panel.accessWrites!.unlink(7)).rejects.toMatchObject({ kind: "unavailable" });
    expect(calls.every(call => call === "GET /api/system/metadata")).toBe(true);
  });

it("bounds freshness independently of ordinary metadata probes and caches failure for one minute", async () => {
  const time = vi.spyOn(performance, "now").mockReturnValue(0);
  const { client, panel, check, state, calls } = fixture("3.4.11");
  expect(await check()).toBe(true);
  time.mockReturnValue(299999);
  expect(await check()).toBe(true);
  expect(calls).toHaveLength(2);
  await client.getMetadata();
  time.mockReturnValue(300000);
  await expect(panel.disableUser(7)).rejects.toMatchObject({ kind: "unavailable" });
  state.metadataStatus = 503;
  expect(await check()).toBe(false);
  state.metadataStatus = 200;
  time.mockReturnValue(359999);
  expect(await check()).toBe(false);
  expect(calls).toHaveLength(4);
  time.mockReturnValue(360000);
  expect(await check()).toBe(true);
  expect(calls).toHaveLength(6);
});

it.each(["3.4.9", "3.4.10", "3.4.12"])("revokes on version change to %s until squads are checked again", async version => {
  const { state, panel, check, calls } = fixture("3.4.11");
  expect(await check()).toBe(true);
  state.version = version;
  expect(await panel.openIdentitySearch!(async () => {})).toBeUndefined();
  expect(panel.contractCurrent!()).toBe(false);
  await expect(panel.accessWrites!.rotate(7, "synthetic-replacement")).rejects.toMatchObject({ kind: "unavailable" });
  expect(await check()).toBe(version !== "3.4.12");
  expect(calls.filter(x => x.endsWith("squads/"))).toHaveLength(version === "3.4.12" ? 1 : 2);
});

it("keeps read-back available across a reviewed upgrade while withholding the stale write permit", async () => {
  const { state, panel, check } = fixture("3.4.9");
  expect(await check()).toBe(true);
  state.version = "3.4.11";
  await panel.accessWrites!.assertSupported();
  expect((await panel.accessWrites!.readRotation(7))?.user.id).toBe(7);
  await expect(panel.accessWrites!.unlink(7)).rejects.toMatchObject({ kind: "unavailable" });
  expect(await check()).toBe(true);
});

it.each([401, 403, 503])("revokes on secondary metadata failure %i", async status => {
  const { state, client, check, panel } = fixture("3.4.11");
  expect(await check()).toBe(true);
  state.metadataStatus = status;
  await expect(client.supportsIdentityStream()).rejects.toMatchObject({ status, message: expect.not.stringContaining("synthetic") });
  expect(panel.contractCurrent!()).toBe(false);
});

it.each([401, 403])("keeps write scope denial %i distinct from successful metadata and never retries", async status => {
  const { state, client, calls, check } = fixture("3.4.11");
  expect(await check()).toBe(true);
  state.writeStatus = status;
  await expect(client.updateUser({ id: 7, hwidDeviceLimit: 2 })).rejects.toMatchObject({
    kind: "unauthorized", status, message: expect.not.stringContaining("synthetic"),
  });
  expect(calls.filter(x => x.startsWith("PATCH"))).toHaveLength(1);
});

it("rejects missing squad scope, unknown squads and reuse across installation changes", async () => {
  const denied = fixture("3.4.10");
  denied.state.squadStatus = 403;
  expect(await denied.check()).toBe(false);
  const missing = fixture("3.4.10");
  missing.state.missing = true;
  expect(await missing.check()).toBe(false);
  expect(log.warn).toHaveBeenCalledWith({ reasonCode: "PANEL_SQUAD_UNKNOWN" }, expect.any(String));
  const { client, check } = fixture("3.4.10");
  expect(await check()).toBe(true);
  for (const change of [{ origin: "https://other.invalid" }, { instance: "other" }, { allowedSquads: [] }])
    expect(() => assignmentPanel(client, { ...installation, ...change })).toThrow("PANEL_CONTRACT_MISMATCH");
  expect(fixture("3.4.10").panel.contractCurrent!()).toBe(false);
  expect(supportsPanel("3.4.10", "identityStream")).toBe(false);
});

it.each(["metadataStatus", "squadStatus"] as const)("rejects partial %s even with a plausible envelope", async field => {
  const { state, panel, check } = fixture("3.4.11");
  state[field] = 206;
  expect(await check()).toBe(false);
  await expect(panel.enableUser(7)).rejects.toMatchObject({ kind: "unavailable" });
});

it("does not publish a stale check if the version changes while squads are loading", async () => {
  const { client, state, panel, check } = fixture("3.4.9");
  vi.spyOn(client, "listInternalSquads").mockImplementationOnce(async () => {
    state.version = "3.4.11";
    await client.getMetadata();
    return [squad];
  });
  expect(await check()).toBe(false);
  expect(panel.contractCurrent!()).toBe(false);
});

import { afterEach, expect, it, vi } from "vitest";
import { panelCooldown, retryDelay } from "./panel-cooldown";
import { RemnawaveClient } from "./remnawave.client";

afterEach(() => { vi.useRealTimers(); });
it("parses delay seconds, strict HTTP dates and conservative edge cases", () => {
  const now = Date.UTC(2026, 0, 1);
  expect(retryDelay("90")).toBe(90_000);
  expect(retryDelay("0")).toBe(1000);
  expect(retryDelay(new Date(now + 4321).toUTCString(), now)).toBe(4000);
  for (const bad of [null, "", "-1", "+10", "1.5", "NaN", "12 s", new Date(now-1).toUTCString()])
    expect(retryDelay(bad, now)).toBe(60_000);
  expect(retryDelay("9".repeat(400))).toBeGreaterThan(1e14);
});
it("shares a cooldown across transports after restart, without replaying a mutation", async () => {
  vi.useFakeTimers();
  let deadline = 0;
  const store = async (ms: number) => {
    deadline = Math.max(deadline, performance.now() + ms);
    return deadline - performance.now();
  };
  const fetchImpl = vi.fn().mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "90" } }))
    .mockResolvedValueOnce(Response.json({ response: { version: "3.4.11" } }));
  const connect = () => new RemnawaveClient({ baseUrl: "https://example.invalid", token: "fixture",
    fetchImpl, cooldown: panelCooldown(store) });
  await expect(connect().setEnabled(1, true)).rejects.toMatchObject({ status: 429 });
  const restarted = connect();
  for (const op of [() => restarted.getMetadata(), () => restarted.listInternalSquads(), () => restarted.getUsersPage(0,50),
    () => restarted.findUsersByContact("email","owner@example.invalid",{ start:0,size:50 }),
    () => restarted.getUserById(1), () => restarted.getUserByUsername("owner"),
    () => restarted.getUserDevices(1), () => restarted.setEnabled(1,false)]) {
    await expect(op()).rejects.toMatchObject({ status: 429 });
  }
  vi.advanceTimersByTime(89_999);
  await expect(connect().getMetadata()).rejects.toMatchObject({ status: 429 });
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(await restarted.getMetadata()).toEqual({ version: "3.4.11" });
  expect(fetchImpl).toHaveBeenCalledTimes(2);
});

it("revokes admission after 429, including probes, and fails closed on DB error", async () => {
  const fetchImpl = vi.fn().mockResolvedValueOnce(Response.json({ response: { version: "3.4.11" } }))
    .mockResolvedValueOnce(Response.json({ response: { internalSquads: [] } }))
    .mockResolvedValueOnce(new Response(null, { status: 429 }));
  const client = new RemnawaveClient({ baseUrl: "https://example.invalid", token: "fixture",
    installation: { instance:"lab", squads:[] }, fetchImpl });
  await client.readiness!.check({ warn: vi.fn() });
  expect(client.readiness!.current()).toBe(true);
  await expect(client.getMetadata()).rejects.toMatchObject({ status:429 });
  expect(client.readiness!.current()).toBe(false);
  expect(await client.readiness!.check({ warn: vi.fn() })).toBe(false);
  expect(fetchImpl).toHaveBeenCalledTimes(3);
  await expect(panelCooldown(async () => { throw new Error("storage"); }).check()).rejects.toMatchObject({ kind:"unavailable" });
});

it.each(["sync","contacts","access","discovery","inventory","adoption","readiness"] as const)(
  "blocks all follow-up calls after %s returns 429", async operation => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(Response.json({ response:{ version:"3.4.11" } }))
      .mockResolvedValueOnce(Response.json({ response:{ internalSquads:[] } }))
      .mockResolvedValueOnce(new Response(null, { status:429, headers:{ "Retry-After":"10" } }));
    const client = new RemnawaveClient({ baseUrl:"https://example.invalid", token:"fixture",
      installation:{ instance:"lab", squads:[] }, fetchImpl });
    expect(await client.readiness!.check({ warn: vi.fn() })).toBe(true);
    const requests = {
      sync: () => client.getUserById(12),
      contacts: () => client.updateUser({ id:12, email:"updated@example.invalid" }),
      access: () => client.revokeSubscriptionForStaging(12,"1234567890abcdef"),
      discovery: () => client.findUsersByContact("telegramId","123",{ start:0,size:50 }),
      inventory: () => client.getUsersPage(0,50),
      adoption: () => client.findUsersByContact("email","user@example.invalid",{ start:0,size:50 }),
      readiness: () => client.getMetadata(true),
    };
    await expect(requests[operation]()).rejects.toMatchObject({ status:429 });
    expect(client.readiness!.current()).toBe(false);
    await expect(client.getMetadata(true)).rejects.toMatchObject({ status:429 });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

it("retries a failed deadline commit before permitting traffic, even after the local delay", async () => {
  vi.useFakeTimers();
  const store = vi.fn().mockRejectedValueOnce(new Error("storage")).mockResolvedValueOnce(5000)
    .mockResolvedValueOnce(0);
  const guard = panelCooldown(store);
  await expect(guard.block("5")).rejects.toMatchObject({ status:429 });
  await expect(guard.check()).rejects.toMatchObject({ status:429 });
  expect(store).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(5000);
  await expect(guard.check()).rejects.toMatchObject({ status:429 });
  expect(store).toHaveBeenLastCalledWith(5000);
  vi.advanceTimersByTime(5000);
  await guard.check();
  expect(store).toHaveBeenLastCalledWith(0);
});

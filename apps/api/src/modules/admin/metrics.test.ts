import { it, expect } from "vitest";
import { coalescer } from "./routes/metrics.routes";
import { registry, periods } from "./routes/metrics.registry";
it("does not create queued reads or cancel a shared flight while referenced", async () => {
  const read = coalescer();
  const a = new AbortController(),
    b = new AbortController();
  let calls = 0;
  const load = (signal: AbortSignal) =>
    new Promise((resolve) => {
      calls++;
      signal.addEventListener("abort", () => resolve("done"));
    });
  const jobs = ["a", "a", "b", "c", "d"].map((id, i) => read(id, i ? b.signal : a.signal, load));
  a.abort();
  expect(calls).toBe(4);
  await expect(read("e", b.signal, load)).rejects.toThrow();
  b.abort();
  expect(await Promise.all(jobs)).toEqual(Array(5).fill("done"));
  expect(await read("a", new AbortController().signal, async () => 1)).toBe(1);
});
it("bounds definitions and only uses aggregate dimensions", () => {
  expect(Math.max(...periods)).toBe(86400);
  expect(registry.size).toBeLessThan(480);
  expect(registry.get("panel_observation_age_seconds")?.feature).toBe("panel");
  expect(registry.get("mail_ready_seconds")?.feature).toBe("smtp");
  expect(registry.get("mail_available")?.feature).toBeUndefined();
  expect(registry.get("panel_cooldowns_active")?.feature).toBeUndefined();
  for (const { id, seconds, expression } of registry.values()) {
    expect(id).toMatch(/^[a-zA-Z0-9_-]{1,96}$/);
    expect(seconds).toBeGreaterThanOrEqual(10);
    expect(expression).not.toMatch(/\b(user_id|session_id|email|token|telegram_id)\s*=/i);
  }
});

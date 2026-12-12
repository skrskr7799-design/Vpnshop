import { afterEach, expect, it, vi } from "vitest";
import { BackgroundWake } from "./background";

afterEach(() => { vi.useRealTimers(); });

it("latches a scan-to-sleep race, coalesces bursts and stops even during backoff", async () => {
  vi.useFakeTimers();
  const wake = new BackgroundWake("mzt_worker_wake", vi.fn());
  wake.beginScan();
  for (let i = 0; i < 100; i++) wake.signal();
  const done = vi.fn();
  const first = wake.wait(3000, 50).then(done);
  await vi.advanceTimersByTimeAsync(49);
  expect(done).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await first;
  wake.beginScan();
  const second = wake.wait(3000).then(done);
  await vi.advanceTimersByTimeAsync(2999);
  expect(done).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await second;
  expect(done).toHaveBeenCalledTimes(2);
  const blocked = wake.wait(3000, 3000);
  wake.signal();
  await vi.advanceTimersByTimeAsync(1);
  await wake.close();
  await blocked;
  expect(vi.getTimerCount()).toBe(0);
});

it("bounds reconnect attempts, keeps fallback active and cancels reconnect on drain", async () => {
  vi.useFakeTimers();
  vi.stubEnv("DATABASE_URL", "");
  const degraded = vi.fn();
  const wake = new BackgroundWake("mzt_mail_wake", degraded);
  try {
    await wake.connect();
    expect(wake.listening).toBe(false);
    const fallback = wake.wait(3000);
    await vi.advanceTimersByTimeAsync(3000);
    await fallback;
    expect(degraded).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(degraded).toHaveBeenCalledTimes(9);
  } finally {
    await wake.close();
    vi.unstubAllEnvs();
  }
  expect(vi.getTimerCount()).toBe(0);
});

import { afterEach, expect, it, vi } from "vitest";
import { mailTurn, smtpBatchSize } from "./periodic";
import { BackgroundWake } from "./background";

afterEach(() => { vi.useRealTimers(); });

it("enforces serial FIFO turns even with a latched wake", async () => {
  vi.useFakeTimers();
  const wake = new BackgroundWake("mzt_mail_wake", vi.fn());
  const starts: number[] = [];
  let active = false;
  for (let i = 0; i < 2; i++) {
    const start = performance.now();
    await mailTurn(async () => {
      expect(active).toBe(false);
      active = true;
      starts.push(performance.now());
      wake.signal();
      await Promise.resolve();
      active = false;
      return true;
    }, () => false, 8, start);
    const wait = wake.wait(3000, 3000);
    await vi.advanceTimersByTimeAsync(3000);
    await wait;
  }
  expect(starts).toEqual([0,0,0,0,3000,3000,3000,3000]);
  await wake.close();
});

it("checks shutdown and elapsed budget before another lease, including after cleanup", async () => {
  vi.useFakeTimers();
  for (const mode of ["slow", "stop", "empty", "failed"]) {
    let stopping = false;
    const attempt = vi.fn(async (canClaim: () => boolean) => {
      expect(canClaim()).toBe(true);
      if (mode === "failed") throw new Error("ambiguous");
      if (mode === "empty") return false;
      if (mode === "slow") vi.advanceTimersByTime(1100);
      else stopping = true;
      expect(canClaim()).toBe(false);
      return true;
    });
    const turn = mailTurn(attempt, () => stopping, 4, performance.now());
    if (mode === "failed") await expect(turn).rejects.toThrow("ambiguous");
    else await turn;
    expect(attempt).toHaveBeenCalledTimes(1);
  }
});

it("accepts a lower provider cap and rejects ambiguous configuration", () => {
  const read = (query: string) => smtpBatchSize(new URL("smtps://example.invalid?" + query));
  expect(read("")).toBe(4);
  expect(read("vpnshopBatch=1")).toBe(1);
  for (const value of ["0","5","-1","1&vpnshopBatch=2"]) expect(() => read("vpnshopBatch=" + value)).toThrow();
});

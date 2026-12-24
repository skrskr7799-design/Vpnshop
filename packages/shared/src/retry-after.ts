// A deadline belongs to the current browser query/error, not persistent account
// state. No timers, cross-tab storage, request replay or inferred write outcome.
const MAX_SECONDS = 86400;
export function retryAfterDeadline(status: number, code: string, header: string | null,
  wallNow = Date.now(), monotonicNow = performance.now()): number | undefined {
  if (status !== 429 && !(status === 503 && code === "ADMISSION_CAPACITY")) return undefined;
  const text = header?.trim();
  if (!text || text.length > 64) return undefined;
  let delay: number;
  if (/^[0-9]{1,8}$/.test(text)) delay = Number(text) * 1000;
  else {
    // Only IMF-fixdate, not implementation-dependent Date.parse shortcuts.
    const at = Date.parse(text);
    if (!Number.isFinite(at) || new Date(at).toUTCString() !== text) return undefined;
    delay = Math.max(0, at - wallNow);
  }
  if (!Number.isFinite(delay) || delay > MAX_SECONDS * 1000) return undefined;
  return monotonicNow + delay;
}

export function retryAfterRemaining(error: unknown, now = performance.now()): number {
  if (!error || typeof error !== "object" || !("retryAt" in error) ||
      typeof error.retryAt !== "number" || !Number.isFinite(error.retryAt)) return 0;
  return Math.max(0, Math.ceil(error.retryAt - now));
}

// A disabled poll stays disabled. Never shorten an existing polling interval.
// React Query owns scheduling; no automatic retry of a failed mutation.
export function pacedReadInterval(interval: number | false | undefined, error: unknown): number | false | undefined {
  return typeof interval === "number" ? Math.max(interval, retryAfterRemaining(error)) : interval;
}

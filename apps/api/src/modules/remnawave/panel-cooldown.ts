import { RemnawaveError } from "./remnawave.errors";

const fallback = 60_000;
const maximum = 253402300799000;

// Ignore invalid calendar dates and avoid Date.parse's permissive numeric syntax.
export function retryDelay(header: string | null, now = Date.now()) {
  const value = header?.trim();
  if (!value) return fallback;
  if (/^\d+$/.test(value)) return Math.max(1000, Math.min(maximum, Number(value) * 1000));
  const at = Date.parse(value);
  if (!Number.isFinite(at) || new Date(at).toUTCString() !== value || at <= now) return fallback;
  return Math.min(maximum, at - now);
}

export function panelCooldown(store?: (ms: number) => Promise<number>) {
  let until = 0;
  let pending = 0;
  const limited = () => new RemnawaveError("unavailable", 429, "Panel rate limited");
  async function persist(ms: number) {
    if (!store) return;
    const remaining = await store(ms);
    if (remaining > 0) until = Math.max(until, performance.now() + remaining);
    if (ms >= pending) pending = 0;
  }
  return {
    async check() {
      if (performance.now() < until) throw limited();
      try { await persist(pending); }
      catch { throw new RemnawaveError("unavailable", null, "Panel throttle store unavailable"); }
      if (performance.now() < until || pending) throw limited();
    },
    async block(header: string | null): Promise<never> {
      const ms = retryDelay(header);
      until = Math.max(until, performance.now() + ms);
      if (store) {
        pending = Math.max(pending, ms);
        try { await persist(pending); } catch { /* retain the local fence and retry persistence */ }
      }
      throw limited();
    },
  };
}

export function durableCooldown(instance: string) {
  return panelCooldown(async ms => {
    const { prisma } = await import("../../lib/prisma");
    const [row] = await prisma.$queryRaw<{ remaining: bigint }[]>`
      SELECT public.mzt_panel_cooldown(${instance}, ${BigInt(ms)}) AS remaining`;
    if (!row) throw new Error("Cooldown check failed");
    return Number(row.remaining);
  });
}

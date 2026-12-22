import { parseDisplayInstant } from "@vpn/shared/format/temporal";
import type { OwnerSubscription } from "@vpn/shared";

const count = (value: unknown): number | null => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
/** Registered devices, not simultaneous connections. No inferred zero or limit. */
export function deviceCapacity(total: unknown, limit: unknown, stale: boolean) {
  const registered = count(total), maximum = count(limit);
  return { registered, maximum, measured: !stale && registered !== null && maximum !== null && maximum > 0,
    over: registered !== null && maximum !== null && registered > maximum,
    free: registered !== null && maximum !== null ? Math.max(0, maximum-registered) : null };
}
/** Same seven-day horizon as the protected hero; server clock and effective coverage only. */
export function expiryReminder(summary: OwnerSubscription | undefined, paymentsEnabled: boolean, unavailable: boolean) {
  const sub=summary?.subscription;
  if (!paymentsEnabled || unavailable || !sub || sub.termType!=="FINITE" || sub.rightStatus!=="ACTIVE") return null;
  const now=parseDisplayInstant(summary?.serverTime), end=parseDisplayInstant(sub.coverageEndsAt);
  if (now===null || end===null || end<=now || end-now>7*86_400_000 || !sub.coverageEndsAt) return null;
  return { end:sub.coverageEndsAt, days:Math.ceil((end-now)/86_400_000), remainingMs:end-now, observedAt:now };
}

/** A partial reveal is only used inside an explicitly opened secret surface. */
export function revealedSecretText(value:string,count:number) {
  const n=Math.min(value.length,Math.max(0,Math.floor(count)));
  return value.slice(0,n)+"•".repeat(value.length-n);
}
/** Exact whole-second display. This is not an entitlement decision. */
export function countdownText(seconds:number) {
  if(!Number.isFinite(seconds) || seconds<0)return "—";
  const n=Math.floor(seconds),day=Math.floor(n/86400);
  const pad=(v:number)=>String(v).padStart(2,"0");
  return day+" д "+pad(Math.floor(n%86400/3600))+":"+pad(Math.floor(n%3600/60))+":"+pad(n%60);
}

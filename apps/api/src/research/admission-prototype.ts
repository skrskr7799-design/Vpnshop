// RLP-01A: experimental, not imported by deployed entrypoints. No timers,
// async work, dependencies beyond the existing IP parser, or DB operations.
import ipaddr from "ipaddr.js";

export type Realm = "public" | "admin";
export type Budget = Readonly<{ rate: number; windowMs: number; burst: number; maxKeys: number }>;
export type Decision = { allowed: true } | { allowed: false; reason: "quota" | "capacity"; retryAfterMs: number };
type Bucket = { credit: number; at: number };

function boundedInt(n: number, max: number) {
  return Number.isSafeInteger(n) && n >= 1 && n <= max;
}

/** Integer credit token bucket, one instance per finite policy scope.
 * Every token costs windowMs credits; elapsed milliseconds earn rate credits.
 * A full store rejects unseen keys rather than evicting depleted live buckets.
 * Map order follows last observation; because time is monotonic and maximum
 * refill time is identical for every key, only the oldest entry needs testing.
 * A saturated store may temporarily deny a legitimate new key: measure this
 * tradeoff before deployment, rather than treating this prototype as policy.
 */
export class AdmissionBudget {
  private readonly buckets = new Map<string, Bucket>();
  private readonly policy: Budget;
  private readonly full: number;
  private readonly horizon: number;
  private last = 0;

  constructor(policy: Budget) {
    if (!boundedInt(policy.rate, 1_000_000) || !boundedInt(policy.burst, 1_000_000) ||
        !boundedInt(policy.windowMs, 86_400_000) || !boundedInt(policy.maxKeys, 100_000)) {
      throw new RangeError("Invalid experimental admission budget");
    }
    this.policy = { ...policy };
    this.full = policy.burst * policy.windowMs;
    this.horizon = Math.ceil(this.full / policy.rate);
  }

  get size() { return this.buckets.size; }

  take(key: string, nowMs: number): Decision {
    if (!key || key.length > 256 || !Number.isSafeInteger(nowMs) || nowMs < 0) {
      throw new RangeError("Invalid experimental admission input");
    }
    // Clamping guards against a bad clock; regression never grants more credit.
    const now = Math.max(this.last, nowMs);
    this.last = now;
    const { rate, windowMs, maxKeys } = this.policy;
    let bucket = this.buckets.get(key);
    if (bucket) {
      const elapsed = Math.min(now - bucket.at, this.horizon);
      bucket.credit = Math.min(this.full, bucket.credit + elapsed * rate);
      bucket.at = now;
      this.buckets.delete(key);
    } else {
      if (this.buckets.size >= maxKeys) {
        const oldest = this.buckets.entries().next().value;
        if (!oldest) throw new Error("Invalid budget state");
        const [oldKey, old] = oldest;
        const remaining = this.horizon - (now - old.at);
        if (remaining > 0) return { allowed: false, reason: "capacity", retryAfterMs: remaining };
        this.buckets.delete(oldKey);
      }
      bucket = { credit: this.full, at: now };
    }
    this.buckets.set(key, bucket);
    if (bucket.credit < windowMs) return {
      allowed: false, reason: "quota", retryAfterMs: Math.ceil((windowMs - bucket.credit) / rate),
    };
    bucket.credit -= windowMs;
    return { allowed: true };
  }
}

/** Pass only Fastify's resolved req.ip, never a raw forwarding header. */
export function resolvedSourceKey(ip: string): string {
  if (!ip || ip.length > 128 || ip.includes("%")) throw new RangeError("Invalid resolved source");
  return ipaddr.process(ip).toString();
}

/** Called strictly AFTER the existing live authentication/permission hooks.
 * This helper is not an authenticator. No header, token or session ID accepted.
 * Separate policy instances are used for semantic operation categories.
 */
export function verifiedActorKey(realm: Realm, context: {
  auth?: { userId: string } | null; admin?: { userId: string } | null;
}): string | null {
  const id = realm === "public" ? context.auth?.userId : context.admin?.userId;
  if (!id || id.length > 240) return null;
  return realm + ":" + id;
}

import type { RouteOptions } from "fastify";
import type { Realm } from "./admission-prototype";
import { diagnosticProfile } from "../lib/diagnostic-admission";

type Policy = { kind: "default" | "custom"; max: number; window: string } | { kind: "disabled" | "unknown" } | { kind: "diagnostic"; profile: typeof diagnosticProfile };
export type RouteEntry = { realm: Realm; method: string; template: string; policy: Policy };

export function declaredPolicy(realm: Realm, raw: unknown, diagnostic?: unknown): Policy {
  if (diagnostic !== undefined) return diagnostic === diagnosticProfile && raw === false
    ? {kind:"diagnostic",profile:diagnosticProfile} : {kind:"unknown"};
  if (raw === undefined) return { kind: "default", max: realm === "public" ? 120 : 300, window: "1 minute" };
  if (raw === false) return { kind: "disabled" };
  if (!raw || typeof raw !== "object") return { kind: "unknown" };
  const value = raw as Record<string, unknown>;
  if (Object.keys(value).some(key => key !== "max" && key !== "timeWindow") ||
      typeof value.max !== "number" || !Number.isSafeInteger(value.max) || value.max < 1 ||
      typeof value.timeWindow !== "string" || !/^[1-9][0-9]* (second|minute|hour)s?$/.test(value.timeWindow)) {
    return { kind: "unknown" };
  }
  return { kind: "custom", max: value.max, window: value.timeWindow };
}

/** Record registered methods and declared rate policies, not runtime request
 * paths, identities or other route metadata. Unknown options require review.
 * This inventory does not assert whether generated HEAD shares a GET store.
 */
export function routeInventory(realm: Realm) {
  const entries = new Map<string, RouteEntry>();
  return {
    observe(route: RouteOptions) {
      const config = route.config as Record<string, unknown> | undefined;
      const methods = Array.isArray(route.method) ? route.method : [route.method];
      for (const method of methods) {
        const entry: RouteEntry = { realm, method, template: route.url, policy: declaredPolicy(realm, config?.rateLimit, config?.diagnosticAdmission) };
        const key = method + " " + route.url;
        const previous = entries.get(key);
        if (previous && JSON.stringify(previous.policy) !== JSON.stringify(entry.policy)) throw new Error("Conflicting route declaration");
        entries.set(key, entry);
      }
    },
    list: () => [...entries.values()].sort((a,b) => (a.method + " " + a.template).localeCompare(b.method + " " + b.template)),
  };
}

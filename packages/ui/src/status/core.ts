/** Presentation only. Import each domain separately. */
export type StatusAudience = "customer" | "admin";
export type StatusTone = "waiting" | "working" | "success" | "attention" | "danger" | "neutral";
export type StatusSymbol = "clock" | "message" | "progress" | "check" | "pause" | "search" | "cancel" | "lock" | "unknown" | "wallet" | "hourglass" | "refund" | "folder" | "plus" | "send" | "archive" | "refresh" | "alert" | "layers" | "calendar" | "link" | "minus" | "user" | "key" | "mail" | "monitor" | "shield" | "unplug" | "power" | "settings" | "priorityLow" | "priorityNormal" | "priorityHigh" | "priorityUrgent";
/** Context-only shield glyph; the existing semantic symbol and tone remain unchanged. */
export type StatusShieldVariant = "check" | "x" | "alert";
export type StatusCopy = Readonly<{ label: string; description: string }>;
export type StatusEntry = Readonly<{ customer: StatusCopy; admin?: StatusCopy; tone: StatusTone; symbol: StatusSymbol; shieldVariant?: StatusShieldVariant }>;
export type StatusRegistry = Readonly<Record<string, StatusEntry>>;
export type StatusCode<R extends StatusRegistry> = Extract<keyof R, string>;
export type StatusPresentation = Readonly<StatusCopy & { tone: StatusTone; symbol: StatusSymbol; known: boolean; shieldVariant?: StatusShieldVariant }>;
export function statusEntry(label: string, description: string, tone: StatusTone, symbol: StatusSymbol, admin?: StatusCopy): StatusEntry {
  return { customer: { label, description }, tone, symbol, admin };
}
const unknown: StatusPresentation = Object.freeze({
  label: "Неизвестно", description: "Состояние не подтверждено. Проверьте подробности.",
  tone: "neutral", symbol: "unknown", known: false,
});
/** Dynamic API boundary: no false success or raw public code. */
export function lookupStatus(registry: StatusRegistry, value: unknown, audience: StatusAudience = "customer"): StatusPresentation {
  if (typeof value !== "string" || !Object.hasOwn(registry, value)) return unknown;
  const entry = registry[value];
  if (!entry) return unknown;
  const copy = audience === "admin" ? entry.admin ?? entry.customer : entry.customer;
  return { ...copy, tone: entry.tone, symbol: entry.symbol, known: true, ...(entry.symbol === "shield" && entry.shieldVariant ? { shieldVariant: entry.shieldVariant } : {}) };
}
/** Known domain codes are checked at compile time. */
export function getStatus<R extends StatusRegistry>(registry: R, value: NoInfer<StatusCode<R>>, audience: StatusAudience = "customer"): StatusPresentation {
  return lookupStatus(registry, value, audience);
}

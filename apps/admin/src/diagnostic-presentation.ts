import { diagnosticReasons } from "./language-presentation";

/** Frontend display projection, not a substitute for API authorization or server-side redaction.
 * Unknown fields and free-form diagnostic payloads are intentionally never rendered. */
export function reviewedReason(value: unknown): string | undefined {
  return typeof value === "string" && Object.hasOwn(diagnosticReasons, value) ? value : undefined;
}
export const serviceDiagnosticLabels = { version: "Версия панели", compatible: "Совместимость", authorized: "Авторизация", squads: "Все сквады найдены", lastSuccess: "Последняя успешная проверка", ready: "Готовность обработчика" };
export function serviceDiagnosticFacts(key: string, data: unknown): Record<string, unknown> {
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const fields = data as Record<string, unknown>;
  if (key === "worker" && typeof fields.ready === "boolean") return { ready: fields.ready };
  // Panel metadata is untrusted; only a bounded release-version shape is accepted.
  const facts: Record<string, unknown> = {};
  if (key === "panel") {
    for (const name of ["compatible", "authorized", "squads"]) {
      if (typeof fields[name] === "boolean") facts[name] = fields[name];
    }
    if (typeof fields.lastSuccess === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(fields.lastSuccess))
      facts.lastSuccess = fields.lastSuccess;
  }
  if (key === "panel" && typeof fields.version === "string" && /^(?:v)?\d{1,4}\.\d{1,4}(?:\.\d{1,4})?(?:[-+][A-Za-z0-9.]{1,24})?$/.test(fields.version)) facts.version = fields.version;
  return facts;
}
const features = ["registration", "payments", "support", "maintenance"] as const;
const integrations = ["remnawave", "smtp", "telegram", "google", "platega"] as const;
const configurationStates = new Set(["DISABLED", "CONFIGURED_UNVERIFIED", "CONTRACT_BLOCKED", "OBLIGATIONS_WITHOUT_PROVIDER"]);
export function productDiagnosticFacts(data: unknown): Record<string, unknown> {
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  const fields = data as Record<string, unknown>, result: Record<string, unknown> = {};
  for (const key of features) if (typeof fields[key] === "boolean") result[key] = fields[key];
  for (const key of integrations) if (typeof fields[key] === "string" && (configurationStates.has(fields[key] as string) || key === "remnawave" && fields[key] === "PANEL_VERIFIED")) result[key] = fields[key];
  if (typeof fields.runtimeConfigVersion === "number" && Number.isSafeInteger(fields.runtimeConfigVersion) && fields.runtimeConfigVersion >= 0) result.runtimeConfigVersion = fields.runtimeConfigVersion;
  return result;
}

/** Shared names for the service observation domain; do not display unreviewed provider keys. */
export function serviceObservationTitle(key: unknown): string {
  return key === "panel" ? "Remnawave" : key === "worker" ? "Обработка подписок" : "Другой сервис";
}

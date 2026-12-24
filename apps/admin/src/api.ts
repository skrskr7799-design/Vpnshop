import { retryAfterDeadline } from "@vpn/shared/retry-after";
import { adminErrors } from "@vpn/shared/errors/admin";
import { lookupError, unknownError, type ErrorPresentation, type ErrorRegistry } from "@vpn/shared/errors/core";

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, readonly requestId?: string, readonly retryAt?: number) { super(code); }
}

export async function api<T>(path: string, options: {
  method?: "GET" | "POST" | "DELETE" | "PATCH"; body?: unknown; signal?: AbortSignal; key?: string;
} = {}): Promise<T> {
  const response = await fetch("/api" + path, {
    method: options.method ?? "GET", credentials: "same-origin", cache: "no-store", signal: options.signal,
    headers: { ...(options.body !== undefined && { "Content-Type": "application/json" }),
      ...(options.key && { "Idempotency-Key": options.key }) },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, data?.error?.code ?? "UNAVAILABLE", response.headers.get("X-Passkey-Request-Id") ?? undefined,
    retryAfterDeadline(response.status, data?.error?.code ?? "UNAVAILABLE", response.headers.get("Retry-After"), Date.now(), performance.now()));
  return data as T;
}

const registry: ErrorRegistry = adminErrors;
export type AdminErrorIntent = "read" | "authentication" | "step-up" | "command" | "security";

/** Reviewed explicit rejections from the command transaction. Never infer
 * success/failure from the HTTP status class. On replay, earlier outcome
 * may still be uncertain even if the current request is rejected. */
const commandRejections: Readonly<Record<string, number>> = {
  VERSION_CONFLICT: 409, STEP_UP_REQUIRED: 403, CODE_TAKEN: 409,
  NOT_REFUNDABLE: 409, EVIDENCE_PENDING: 409, REFUND_LIMIT: 409,
  SAME_APPROVER: 409, PROVIDER_EVIDENCE_REQUIRED: 409,
  INCIDENT_ALREADY_COMPENSATED: 409,
};
export function adminError(error: unknown, intent: AdminErrorIntent, replay = false): ErrorPresentation {
  const context = {
    audience: "admin",
    intent: intent === "command" || intent === "security" ? "mutation" : intent === "read" ? "read" : "authentication",
    confirmedRejection: intent === "command" && !replay && error instanceof ApiError &&
      Object.hasOwn(commandRejections, error.code) && commandRejections[error.code] === error.status,
  } as const;
  const known = error instanceof ApiError && Object.hasOwn(registry, error.code);
  const result = known ? lookupError(registry, error.code, context) : unknownError(context);
  if (result.outcome === "unknown") return {
    ...result, description: intent === "security" ? "Проверьте состояние доступа и настройки безопасности перед повторным действием." : "Проверьте журнал действий и состояние объекта перед новой командой.",
  };
  if (intent === "step-up" && error instanceof ApiError && error.code === "INVALID_CREDENTIALS") return {
    ...result, title: "Требуется подтверждение", description: "Проверьте служебный пароль.",
  };
  if (intent === "step-up" && error instanceof ApiError && error.code === "INVALID_CODE") return {
    ...result, title: "Требуется подтверждение",
  };
  if (known) return result;
  if (error instanceof ApiError) {
    const fallback = ({401: "UNAUTHENTICATED",403: "FORBIDDEN",404: "NOT_FOUND",429: "RATE_LIMIT_EXCEEDED"} as Record<number, string>)[error.status];
    if (fallback) return lookupError(registry, fallback, context);
  }
  if (error instanceof TypeError || error instanceof ApiError && error.status >= 500) return {
    ...result, kind: "availability", tone: "danger", title: "Временно недоступно",
    description: intent === "read" ? "Не удалось загрузить данные. Проверьте соединение и обновите данные."
      : "Сервис временно недоступен. Проверьте состояние входа или подтверждения.",
  };
  return result;
}

/** Legacy text consumers awaiting call-site migration. Known copy preserved,
 * unknown responses never assert that a write failed. */
export function errorText(error: unknown): string {
  if (error instanceof ApiError && Object.hasOwn(registry, error.code)) return registry[error.code]!.description;
  if (error instanceof ApiError && error.status === 429) return registry.RATE_LIMIT_EXCEEDED!.description;
  if (error instanceof ApiError && error.status === 401) return registry.UNAUTHENTICATED!.description;
  if (error instanceof ApiError && error.status === 403) return registry.FORBIDDEN!.description;
  if (error instanceof ApiError && error.status === 404) return registry.NOT_FOUND!.description;
  return "Результат запроса не подтверждён. Проверьте его состояние.";
}

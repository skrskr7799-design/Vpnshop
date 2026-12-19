import { ApiError } from "../../api/ApiError";
import { accountErrors } from "@vpn/shared/errors/account";
import { lookupError, unknownError, type ErrorPresentation, type ErrorRegistry } from "@vpn/shared/errors/core";

export type AccountOperation = "read" | "checkout" | "payment" | "management" | "support" | "notice";
const registry: ErrorRegistry = accountErrors;
/** Only codes/status pairs reviewed against the relevant pre-write transaction.
 * No HTTP-class inference; conflicts with earlier requests stay unknown.
 * These describe this request, never assert that an earlier attempt failed.
 */
const rejection: Partial<Record<AccountOperation, Readonly<Record<string, number>>>> = {
  checkout: { SUBSCRIPTION_UNLIMITED: 409, RENEWAL_TERM_CONFLICT: 409, RENEWAL_DEVICE_CONFLICT: 409, OFFER_CHANGED: 409, OFFER_UNAVAILABLE: 409 },
  payment: { SUBSCRIPTION_UNLIMITED: 409, RENEWAL_TERM_CONFLICT: 409, RENEWAL_DEVICE_CONFLICT: 409, ORDER_CLOSED: 409, CHANNEL_UNAVAILABLE: 409, ATTEMPT_IN_PROGRESS: 409 },
  management: { PANEL_ACCESS_PENDING: 409, PANEL_ROTATION_LIMIT: 409 },
  support: { CASE_RESOLVED: 409, CASE_STATUS_CONFLICT: 409 },
};

export function accountError(error: unknown, operation: AccountOperation, replay = false): ErrorPresentation {
  const intent = operation === "read" ? "read" : "mutation";
  const confirmedRejection = !replay && error instanceof ApiError && Object.hasOwn(rejection[operation] ?? {}, error.code) &&
    rejection[operation]?.[error.code] === error.status;
  const context = { audience: "customer", intent, confirmedRejection } as const;
  const known = error instanceof ApiError && Object.hasOwn(registry, error.code);
  const presentation = known ? lookupError(registry, error.code, context) : unknownError(context);
  if (presentation.outcome === "unknown") {
    const description = operation === "payment" ? "Проверьте заказ и историю платёжных попыток перед повторной оплатой."
      : operation === "checkout" ? "Проверьте список заказов перед созданием нового."
      : operation === "management" ? "Проверьте историю изменений подключения и доступные действия."
      : operation === "support" ? "Обновите обращения или переписку и проверьте результат."
      : "Обновите данные и проверьте состояние перед повторным действием.";
    return { ...presentation, description };
  }
  if (known) return presentation;
  if (error instanceof ApiError && error.status === 429) return lookupError(registry, "RATE_LIMIT_EXCEEDED", context);
  if (error instanceof ApiError && error.status === 401) return lookupError(registry, "UNAUTHENTICATED", context);
  if (error instanceof ApiError && error.status === 403) return lookupError(registry, "FORBIDDEN", context);
  if (error instanceof ApiError && error.status === 404) return lookupError(registry, "NOT_FOUND", context);
  if (error instanceof TypeError || error instanceof ApiError && error.status >= 500) return {
    ...presentation, kind: "availability", tone: "danger", title: "Не удалось загрузить данные", description: "Проверьте соединение и обновите данные.",
  };
  return presentation;
}

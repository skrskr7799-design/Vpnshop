import { ApiError } from "../../api/ApiError";
import { authErrors } from "@vpn/shared/errors/auth";
import { lookupError, unknownError, type ErrorPresentation, type ErrorRegistry } from "@vpn/shared/errors/core";

const registry: ErrorRegistry = authErrors;
const context = { audience: "customer", intent: "authentication" } as const;

export function getAuthPresentationByCode(code: unknown): ErrorPresentation {
  return lookupError(registry, code, context);
}

/** Authentication UI only; no outcome inference or changes to session policy. */
export function getAuthPresentation(error: unknown): ErrorPresentation {
  if (error instanceof ApiError) {
    if (Object.hasOwn(registry, error.code)) return getAuthPresentationByCode(error.code);
    if (error.status === 429) return { ...getAuthPresentationByCode("RATE_LIMIT_EXCEEDED"), description: "Слишком много попыток. Подождите несколько минут и повторите." };
    if (error.status >= 500) return { ...unknownError(context), kind: "availability", tone: "danger", recovery: "wait", title: "Временно недоступно", description: "Сервис временно недоступен. Проверьте состояние входа позднее." };
  }
  if (error instanceof TypeError) return { ...unknownError(context), kind: "availability", tone: "danger", title: "Нет связи с сервером", description: "Проверьте соединение и состояние входа." };
  return unknownError(context);
}

// Compatibility adapters for remaining auth/security surfaces. Their call-site
// intent and mutation certainty are reviewed separately; do not infer a rejection.
export const getMessageByCode = (code: string): string =>
  Object.hasOwn(registry, code) ? registry[code]!.description : "Результат действия не подтверждён. Проверьте его состояние.";

export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (Object.hasOwn(registry, error.code)) return registry[error.code]!.description;
    if (error.status === 429) return "Слишком много попыток. Подождите несколько минут и повторите.";
    if (error.status >= 500) return "Сервис временно недоступен. Проверьте результат действия позднее.";
  }
  if (error instanceof TypeError) return "Нет связи с сервером. Проверьте интернет и состояние операции.";
  return "Результат действия не подтверждён. Проверьте его состояние.";
}

export const isInvalidToken = (error: unknown): boolean => error instanceof ApiError && error.code === "INVALID_TOKEN";

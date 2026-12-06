import type { ErrorSignalPresentation } from "./error-signal";

type Context = "authentication" | "read" | "ceremony" | "mutation";
const signal = (kind: string, tone: ErrorSignalPresentation["tone"], title: string, description: string): ErrorSignalPresentation =>
  ({ kind, tone, title, description });

/** No raw browser/provider messages. Only a known ceremony boundary permits
 * interpreting cancellation as a local action rather than an unknown write. */
export function passkeyPresentation(error: unknown, context: Context, fallback: (error: unknown) => ErrorSignalPresentation): ErrorSignalPresentation {
  if (error instanceof Error) {
    const status = "status" in error && typeof error.status === "number" ? error.status : undefined;
    if (context === "mutation") return fallback(error);
    if ("code" in error && error.code === "INVALID_CREDENTIALS") return signal("authentication", "attention", "Требуется подтверждение", "Не удалось подтвердить текущий пароль.");
    if (status !== undefined && status >= 500) {
      const requestId = "requestId" in error && typeof error.requestId === "string" &&
        /^[a-f0-9-]{36}$/i.test(error.requestId) ? error.requestId : undefined;
      return signal("availability", "danger", "Ключи доступа недоступны", "Сервис ключей доступа временно недоступен. Попробуйте позже." +
        (requestId ? " Код запроса: " + requestId : ""));
    }
    if (context === "ceremony" || context === "authentication") {
      const cause = error.cause instanceof Error ? error.cause.name : "";
      const names = [error.name, cause];
      if (names.some(name => ["AbortError", "ERROR_CEREMONY_ABORTED"].includes(name))) {
        return signal("cancelled", "neutral", "Действие отменено", "Действие отменено. Попробуйте ещё раз.");
      }
      if (names.includes("TimeoutError")) return signal("authentication", "attention", "Время ожидания истекло", "Время ожидания истекло. Начните заново.");
      if (names.includes("NotAllowedError")) return signal("authentication", "attention", "Подтверждение не завершено", "Устройство не завершило подтверждение. Возможно, диалог закрыт или время ожидания истекло.");
      if (["InvalidStateError", "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED"].includes(error.name)) return signal("conflict", "attention", "Ключ уже добавлен", "Этот ключ уже добавлен. Выберите другой.");
      if (["NotSupportedError", "ERROR_BROWSER_NOT_SUPPORTED", "ERROR_AUTHENTICATOR_MISSING_DISCOVERABLE_CREDENTIAL_SUPPORT",
        "ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT", "ERROR_AUTHENTICATOR_NO_SUPPORTED_PUBKEYCREDPARAMS_ALG"].includes(error.name)) {
        return signal("restriction", "neutral", "Ключи доступа недоступны", "В этом браузере ключи доступа недоступны.");
      }
    }
  }
  return fallback(error);
}

/** Compatibility for any remaining text-only callers. */
export function passkeyError(error: unknown, fallback: (error: unknown) => string) {
  return passkeyPresentation(error, "authentication", value => signal("unknown", "attention", "", fallback(value))).description;
}

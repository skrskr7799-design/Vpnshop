export function passkeyError(error: unknown, fallback: (error: unknown) => string) {
  if (error instanceof Error) {
    if ("code" in error && error.code === "INVALID_CREDENTIALS") return "Не удалось подтвердить текущий пароль.";
    if ("status" in error && typeof error.status === "number" && error.status >= 500) {
      const requestId = "requestId" in error && typeof error.requestId === "string" &&
        /^[a-f0-9-]{36}$/i.test(error.requestId) ? error.requestId : undefined;
      return "Сервис ключей доступа временно недоступен. Попробуйте позже." +
        (requestId ? " Код запроса: " + requestId : "");
    }
    const cause = error.cause instanceof Error ? error.cause.name : "";
    if ([error.name, cause].some(name => ["AbortError", "ERROR_CEREMONY_ABORTED"].includes(name))) {
      return "Действие отменено. Попробуйте ещё раз.";
    }
    if ([error.name, cause].includes("TimeoutError")) return "Время ожидания истекло. Начните заново.";
    if ([error.name, cause].includes("NotAllowedError")) {
      return "Устройство не завершило подтверждение. Возможно, диалог закрыт или время ожидания истекло.";
    }
    if (["InvalidStateError", "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED"].includes(error.name)) {
      return "Этот ключ уже добавлен. Выберите другой.";
    }
    if (["NotSupportedError", "ERROR_BROWSER_NOT_SUPPORTED", "ERROR_AUTHENTICATOR_MISSING_DISCOVERABLE_CREDENTIAL_SUPPORT",
      "ERROR_AUTHENTICATOR_MISSING_USER_VERIFICATION_SUPPORT", "ERROR_AUTHENTICATOR_NO_SUPPORTED_PUBKEYCREDPARAMS_ALG"].includes(error.name)) {
      return "В этом браузере ключи доступа недоступны.";
    }
  }
  return fallback(error);
}

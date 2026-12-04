import { ApiError } from "../../api/ApiError";

const BY_CODE: Record<string, string> = {
  PASSKEY_FAILED: "Не удалось подтвердить ключ или запрос больше недействителен. Начните заново или выберите другой способ входа.",
  PASSKEY_EXPIRED: "Время подтверждения истекло. Начните заново.",
  PASSKEY_DISABLED: "Ключи доступа сейчас недоступны.",
  PASSKEY_ALREADY_REGISTERED: "Этот ключ уже добавлен.",
  PASSKEY_LIMIT: "Достигнут лимит ключей. Отзовите один из существующих.",
  REAUTH_REQUIRED: "Подтвердите действие заново.",
  TELEGRAM_FRESH_PROOF_UNAVAILABLE: "Telegram не подтвердил свежий вход. Повторите подтверждение в Telegram. Для управления ключами требуется свежий вход.",
  REAUTH_FAILED: "Не удалось подтвердить вход. Проверьте пароль или способ входа.",
  REGISTRATION_CLOSED: "Новая регистрация временно закрыта. Вход в существующий аккаунт доступен.",
  MAINTENANCE_MODE: "Магазин на техническом обслуживании. Попробуйте позднее.",
  LOGIN_SESSION_UNCONFIRMED: "Не удалось подтвердить вход. Повторите попытку.",
  MZT_NAME_TAKEN: "Имя недоступно. Выберите другое.",
  MZT_NAME_FIXED: "Имя уже закреплено за аккаунтом.",
  MZT_NAME_PANEL_UNAVAILABLE: "Проверка имени временно недоступна. Повторите позже.",
  INVALID_CREDENTIALS: "Неверная почта или пароль.",
  ACTIVATION_PENDING: "Аккаунт ожидает активации. Подтвердите адрес или обратитесь к оператору магазина.",
  EXPLICIT_LINK_REQUIRED: "Войдите существующим способом и подключите Google в разделе «Безопасность».",
  EMAIL_UNAVAILABLE: "Подтверждение по почте сейчас недоступно.",
  ACCOUNT_BLOCKED: "Аккаунт заблокирован. Напишите в поддержку.",
  PASSWORD_MUST_CHANGE: "Выберите пароль, отличный от временного.",
  INVALID_TOKEN: "Ссылка недействительна или устарела.",
  BAD_ORIGIN: "Запрос отклонён. Обновите страницу и повторите.",
  VALIDATION_ERROR: "Проверьте введённые данные.",
  // Вход через внешние сервисы (коды приходят в адресной строке после редиректа)
  OAUTH_DENIED: "Вход отменён. Попробуйте ещё раз.",
  OAUTH_STATE: "Время входа истекло или страница была открыта повторно. Начните вход заново.",
  OAUTH_FAILED: "Не удалось войти через внешний сервис. Повторите позже или используйте другой способ.",
  EMAIL_NOT_VERIFIED: "Почта в этом аккаунте Google не подтверждена, войти с ней нельзя.",
  TELEGRAM_PROFILE_MISSING: "Telegram не передал данные профиля. Разрешите доступ к профилю и повторите.",
  IDENTITY_TAKEN: "Этот аккаунт уже привязан к другому профилю.",
  PROVIDER_ALREADY_LINKED: "К вашему профилю уже подключён другой аккаунт этого сервиса.",
  LINK_CONFLICT: "Не удалось подключить аккаунт. Повторите попытку.",
  UNAUTHENTICATED: "Войдите, чтобы подключить аккаунт.",
  PROVIDER_DISABLED: "Этот способ входа сейчас недоступен.",
};

// Сообщение по коду из адресной строки (например, ?error=OAUTH_DENIED)
export const getMessageByCode = (code: string): string =>
  (Object.hasOwn(BY_CODE, code) ? BY_CODE[code] : undefined) ?? "Не удалось выполнить действие. Повторите позже.";

// Текст ошибки для пользователя: что случилось и что делать дальше.
export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const known = Object.hasOwn(BY_CODE, error.code) ? BY_CODE[error.code] : undefined;
    if (known) return known;
    if (error.status === 429) return "Слишком много попыток. Подождите несколько минут и повторите.";
    if (error.status >= 500) return "Сервис временно недоступен. Повторите позже.";
  }
  // fetch бросает TypeError, когда нет сети
  if (error instanceof TypeError) return "Нет связи с сервером. Проверьте интернет и повторите.";
  return "Не удалось выполнить запрос. Повторите позже.";
}

export const isInvalidToken = (error: unknown): boolean => error instanceof ApiError && error.code === "INVALID_TOKEN";

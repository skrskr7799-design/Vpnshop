export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, readonly requestId?: string) { super(code); }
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
  if (!response.ok) throw new ApiError(response.status, data?.error?.code ?? "UNAVAILABLE", response.headers.get("X-Passkey-Request-Id") ?? undefined);
  return data as T;
}

const messages: Record<string, string> = {
  PASSKEY_FAILED: "Не удалось подтвердить ключ или запрос больше недействителен. Начните заново или войдите с паролем.",
  PASSKEY_EXPIRED: "Время подтверждения истекло. Начните заново.",
  VALIDATION_ERROR: "Проверьте введённые данные.",
  PASSKEY_DISABLED: "Ключи доступа сейчас недоступны.",
  PASSKEY_ALREADY_REGISTERED: "Этот ключ уже добавлен.",
  PASSKEY_LIMIT: "Достигнут лимит ключей.",
  INVALID_SUBSCRIPTION_TERM: "Новая дата должна менять срок в выбранном направлении.",
  SUBSCRIPTION_NOT_EDITABLE: "Для изменения нужна подтверждённая привязка подписки.",
  PANEL_ADOPTION_PREVIEW_CHANGED: "Условия изменились. Перепроверьте конфликт и подтвердите новый результат.",
  CAMPAIGN_TOO_LARGE: "Для рассылки выберите сегмент из не более 5 000 клиентов.",
  AUDIENCE_TOO_LARGE: "Выберите сегмент из не более 200 клиентов.",
  AUDIENCE_PREVIEW_CHANGED: "Сформируйте новый предпросмотр перед подтверждением.",
  SEGMENT_NAME_TAKEN: "Сегмент с таким названием уже существует. Выберите другое название.",
  INCIDENT_ALREADY_COMPENSATED: "За этот инцидент компенсация уже начислена.",
  INELIGIBLE_PERIOD: "Нет подходящего оплаченного периода для начисления.",
  NOT_REFUNDABLE: "Возврат для этой операции недоступен.",
  EVIDENCE_PENDING: "Дождитесь подтверждения финансовой операции.",
  PROVIDER_EVIDENCE_REQUIRED: "Для сверки необходимо подтверждение платёжного провайдера.",
  NO_VERIFIED_ATTEMPT: "Нет подтверждённой попытки оплаты для сверки.",
  SPECIFY_ATTEMPT: "Укажите идентификатор попытки оплаты.",
  HOLD_NOT_MANAGED: "Это ограничение нельзя снять данной операцией.",
  HOLD_ALREADY_RELEASED: "Ограничение уже снято. Обновите данные.",
  BINDING_UNVERIFIED: "Привязка к Remnawave ещё не подтверждена.",
  OFFER_SCHEDULE_CHANGED: "Запланированная публикация изменилась. Обновите данные.",
  INVALID_SCHEDULE_TIME: "Проверьте время запланированной публикации.",
  INVALID_ASSIGNEE: "Выберите доступного ответственного сотрудника.",
  CODE_TAKEN: "Этот код тарифа уже занят. Укажите другой код или сгенерируйте новый.",
  OFFER_ALREADY_SCHEDULED: "Для тарифа уже есть ожидающая публикация.",
  PANEL_ADOPTION_DISABLED: "Принятие профилей отключено в конфигурации стенда.",
  PANEL_CANDIDATE_STALE: "Нужен актуальный завершённый отчёт панели с однозначным совпадением.",
  PANEL_ADOPTION_ALREADY_REQUESTED: "По этому профилю уже есть запрос.",
  PANEL_INVENTORY_RUNNING: "Сверка уже выполняется. Откройте список запусков.",
  VERSION_CONFLICT: "Объект изменился. Обновите данные и проверьте действие.",
  STEP_UP_REQUIRED: "Подтверждение истекло или не соответствует команде. Подтвердите заново.",
  IDEMPOTENCY_CONFLICT: "Этот ключ уже связан с другой операцией.",
  CASE_CHANGED: "Обращение обновилось. Прочитайте новые сообщения перед ответом.",
  INVALID_CODE: "Код неверен или уже использован. Дождитесь следующего кода.",
  INVALID_CREDENTIALS: "Проверьте имя пользователя и пароль.",
  LAST_OWNER: "Должен остаться действующий владелец с постоянным паролем.",
  STAFF_USERNAME_IN_USE: "Это имя пользователя уже занято.",
  REGISTRATION_REFERENCE_MISMATCH: "Номер не соответствует этой заявке. Проверьте его с клиентом.",
  PASSWORD_NOT_CONFIGURED: "У клиента нет подключённого пароля.",
  PASSWORD_RESET_UNAVAILABLE: "Для отправки письма нужен подтверждённый email и доступный вход.",
  EMAIL_UNAVAILABLE: "Почтовая отправка отключена.",
  USER_EMAIL_IN_USE: "Аккаунт с таким адресом уже существует.",
  STAFF_DEACTIVATED: "Сотрудник деактивирован.",
  PASSWORD_MUST_CHANGE: "Выберите пароль, отличный от временного.",
  ACCOUNT_BLOCKED: "Сначала восстановите доступ к аккаунту.",
  INVALID_STAGE: "Этап входа истёк. Начните заново.",
  LAST_ADMIN: "Операция оставит систему без доступного администратора.",
  SAME_APPROVER: "Требуется другой администратор.",
  REFUND_LIMIT: "Эта сумма превышает доступный остаток возврата.",
  STALE_REVISION: "Задача относится к прошлой ревизии. Откройте текущую подписку.",
  COMPENSATION_POLICY_PENDING: "Политика компенсаций ожидает допуска.",
};
export const errorText = (error: unknown) => error instanceof ApiError ?
  (Object.hasOwn(messages, error.code) ? messages[error.code] : undefined) ?? {
    401: "Сессия завершена. Войдите снова.", 403: "У вашей роли нет разрешения.", 404: "Запись не найдена.",
    429: "Слишком много попыток. Повторите позже.",
    503: "Сервис временно недоступен. Результат операции может быть не подтверждён.",
  }[error.status] ?? "Операция не выполнена. Проверьте данные и повторите запрос." : "Сервер недоступен. Проверьте соединение.";

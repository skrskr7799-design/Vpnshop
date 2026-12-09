import { statusEntry as entry, type StatusRegistry } from "../core";

export const deliveryStatus = {
  NOT_REQUESTED: entry("Не начата", "Выдача доступа не начата.", "neutral", "minus"),
  SCHEDULED: entry("Запланирована", "Выдача доступа запланирована.", "waiting", "calendar"),
  WAITING: entry("Ожидание", "Ожидается подтверждение выдачи доступа.", "waiting", "clock"),
  READY: entry("Готово", "Выдача доступа подтверждена актуальным наблюдением.", "success", "link"),
  HELD: entry("Приостановлено", "Доступ временно приостановлен.", "attention", "pause"),
  EXPIRED: entry("Истекло", "Период доступа истёк.", "neutral", "hourglass"),
  REVIEW: entry("Проверка", "Выдача доступа требует проверки.", "attention", "search"),
} as const satisfies StatusRegistry;

export const panelAccessStatus = {
  QUEUED: entry("В очереди", "Операция с доступом поставлена в очередь.", "waiting", "clock"),
  DISPATCHED: entry("Отправлено", "Запрос передан; результат ещё не подтверждён.", "working", "send"),
  REVIEW: entry("Сверка", "Результат операции требует сверки.", "attention", "search"),
  CONFIRMED: entry("Подтверждено", "Результат операции подтверждён.", "success", "check"),
  CANCELED: entry("Отменено", "Операция отменена.", "neutral", "cancel"),
} as const satisfies StatusRegistry;

export const connectionState = {
  EMPTY: entry("Нет подписки", "Нет подписки для подключения.", "neutral", "minus"),
  HELD: entry("Приостановлено", "Доступ приостановлен.", "attention", "pause"),
  EXPIRED: entry("Истёк срок", "Срок доступа истёк.", "neutral", "hourglass"),
  SCHEDULED: entry("Запланировано", "Подключение запланировано.", "waiting", "calendar"),
  ROTATING: entry("Обновление", "Обновляется ссылка; результат ещё не подтверждён.", "working", "refresh"),
  LINK_DISABLED: entry("Ссылка отключена", "Получение ссылки отключено.", "neutral", "lock"),
  READY: entry("Готово", "Подключение готово при выполнении всех условий доступа.", "success", "link"),
  REVIEW: entry("Проверка", "Подключение требует проверки.", "attention", "search"),
  NOT_READY: entry("Не готово", "Подключение пока не готово.", "waiting", "clock"),
} as const satisfies StatusRegistry;

export const linkPolicy = {
  INHERIT: entry("По умолчанию", "Применяется общая политика получения ссылки.", "neutral", "layers"),
  ALLOW: { ...entry("Разрешено", "Получение ссылки разрешено.", "success", "shield"), shieldVariant: "check" },
  DENY: entry("Запрещено", "Получение ссылки запрещено.", "danger", "lock"),
} as const satisfies StatusRegistry;

/** Derived observation presentation, not an online-state enum. */
export const deviceObservationStatus = {
  REGISTERED: entry("Зарегистрировано", "Устройство присутствует в полученном списке зарегистрированных устройств. Это не подтверждает активное подключение.", "success", "check"),
  STALE: entry("Последние известные данные", "Не удалось получить актуальный список устройств. Показана последняя доступная запись.", "attention", "clock"),
} as const satisfies StatusRegistry;

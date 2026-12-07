import { statusEntry as entry, type StatusRegistry } from "../core";

export const subscriptionRight = {
  ACTIVE: entry("Активна", "Действует право на подписку; готовность подключения проверяется отдельно.", "success", "check"),
  HELD: entry("Приостановлена", "Право доступа временно приостановлено.", "attention", "pause"),
  SCHEDULED: entry("Запланирована", "Начало периода запланировано.", "waiting", "calendar"),
  EXPIRED: entry("Истекла", "Действующий период истёк.", "neutral", "hourglass"),
  EMPTY: entry("Нет подписки", "Действующий период отсутствует.", "neutral", "minus"),
  LEGACY_REVIEW: entry("Нужна сверка", "Историческое право требует проверки.", "attention", "search"),
} as const satisfies StatusRegistry;

export const subscriptionWarning = {
  EXPIRING: entry("Скоро истечёт", "До окончания готовой подписки осталось не более семи дней.", "attention", "hourglass"),
} as const satisfies StatusRegistry;

/** Selection context, not entitlement or live connectivity. */
export const subscriptionPeriodContext = {
  CURRENT: entry("Текущий период", "Этот период указан сервером как текущий. Готовность подключения и право доступа проверяются отдельно.", "neutral", "calendar"),
} as const satisfies StatusRegistry;

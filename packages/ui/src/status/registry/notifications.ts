import { statusEntry as entry, type StatusRegistry } from "../core";

export const audienceDelivery = {
  PENDING: entry("В очереди", "Уведомление ожидает доставки в кабинет.", "waiting", "clock"),
  SENT: entry("Доставлено", "Уведомление доставлено в кабинет; прочтение не подтверждено.", "success", "check"),
  CHANGED: entry("Данные изменены", "Получатель пропущен из-за изменения данных.", "attention", "refresh"),
  NO_CONSENT: entry("Нет согласия", "Получатель пропущен из-за отсутствия согласия.", "neutral", "shield"),
  AUTHORIZATION_REVOKED: entry("Нет полномочий", "Доставка пропущена из-за отзыва полномочий.", "danger", "lock"),
} as const satisfies StatusRegistry;

export const noticeReadState = {
  READ: entry("Прочитано", "Уведомление отмечено прочитанным.", "neutral", "check"),
  UNREAD: entry("Не прочитано", "Уведомление ещё не отмечено прочитанным.", "waiting", "message"),
} as const satisfies StatusRegistry;

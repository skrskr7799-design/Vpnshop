import { statusEntry as entry, type StatusRegistry } from "../core";

export const paymentStatus = {
  PENDING: entry("Ожидание", "Ожидается результат платежа.", "waiting", "clock"),
  PAID: entry("Оплачен", "Платёж отмечен оплаченным в исторической модели.", "success", "wallet"),
  CREATED: entry("Создан", "Платёжная попытка создана.", "neutral", "plus"),
  SUBMITTING: entry("Отправка", "Запрос отправляется платёжному провайдеру.", "working", "send"),
  AWAITING_CUSTOMER: entry("Ждёт оплаты", "Ожидается действие плательщика.", "attention", "wallet"),
  PROCESSING: entry("Обработка", "Платёж обрабатывается.", "working", "progress"),
  UNKNOWN: entry("Уточняется", "Результат платежа неизвестен; это не подтверждённый отказ.", "attention", "search"),
  SUCCEEDED: entry("Подтверждён", "Успех платежа подтверждён.", "success", "check"),
  FAILED: entry("Ошибка", "Платёжная попытка завершилась ошибкой.", "danger", "cancel"),
  EXPIRED: entry("Истёк", "Срок платёжной попытки истёк.", "neutral", "hourglass"),
  CANCELED: entry("Отменён", "Платёжная попытка отменена.", "neutral", "cancel"),
  REFUNDED: entry("Возвращён", "Возврат платежа подтверждён.", "waiting", "refund"),
} as const satisfies StatusRegistry;

export const paymentAttemptStatus = {
  CREATED: entry("Создана", "Платёжная попытка создана.", "neutral", "plus"),
  SUBMITTING: entry("Отправка", "Запрос отправляется платёжному провайдеру.", "working", "send"),
  AWAITING_CUSTOMER: entry("Ждёт оплаты", "Ожидается действие плательщика.", "attention", "wallet"),
  PROCESSING: entry("Обработка", "Платёж обрабатывается.", "working", "progress"),
  UNKNOWN: entry("Уточняется", "Результат платежа неизвестен; это не подтверждённый отказ.", "attention", "search"),
  SUCCEEDED: entry("Подтверждена", "Успех платёжной попытки подтверждён.", "success", "check"),
  FAILED: entry("Ошибка", "Платёжная попытка завершилась ошибкой.", "danger", "cancel"),
  EXPIRED: entry("Истекла", "Срок платёжной попытки истёк.", "neutral", "hourglass"),
  CANCELED: entry("Отменена", "Платёжная попытка отменена.", "neutral", "cancel"),
  LEGACY: entry("Архив", "Историческая платёжная запись.", "neutral", "archive"),
} as const satisfies StatusRegistry;

export const refundApprovalStatus = {
  EXPIRED: entry("Истекло", "Срок одобрения намерения возврата истёк.", "neutral", "hourglass"),
  AWAITING_APPROVAL: entry("Ждёт одобрения", "Заявка на возврат ожидает одобрения.", "attention", "clock"),
  APPROVED_WAITING_PROVIDER: entry("Ждёт провайдера", "Возврат одобрен; результат провайдера ещё не подтверждён.", "waiting", "clock"),
} as const satisfies StatusRegistry;

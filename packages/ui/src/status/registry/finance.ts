import { statusEntry as entry, type StatusRegistry } from "../core";

export const financeCaseStatus = {
  OPEN: entry("Открыт", "Финансовый кейс открыт и требует рассмотрения.", "attention", "folder"),
  INVESTIGATING: entry("Проверка", "Финансовая операция проверяется.", "attention", "search"),
  RESOLVED: entry("Решён", "Финансовый кейс завершён.", "success", "check"),
} as const satisfies StatusRegistry;

export const moneyStatus = {
  WAITING: entry("Ждёт оплаты", "Ожидается поступление оплаты.", "waiting", "clock"),
  UNKNOWN: entry("Уточняется", "Результат оплаты ещё не подтверждён.", "attention", "search"),
  CAPTURE_RECORDED: entry("Оплачено", "Поступление денег подтверждено и записано.", "success", "wallet"),
  LATE_CAPTURE: entry("Поздняя оплата", "Поступление зарегистрировано после окна оплаты.", "attention", "clock"),
  REFUNDED: entry("Возвращено", "Возврат подтверждён.", "waiting", "refund"),
  PARTIAL_REFUND: entry("Частичный возврат", "Подтверждён возврат части суммы.", "waiting", "refund"),
  REVIEW: entry("Проверка", "Финансовое состояние требует проверки.", "attention", "search"),
  LEGACY: entry("Архив", "Историческая финансовая запись; итог требует учёта исходных сведений.", "neutral", "archive"),
} as const satisfies StatusRegistry;

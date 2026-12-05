import { statusEntry as entry, type StatusRegistry } from "../core";

export const fulfillmentJob = {
  PENDING: entry("В очереди", "Задача ожидает обработки.", "waiting", "clock"),
  RUNNING: entry("Выполняется", "Задача выполняется.", "working", "progress"),
  DONE: entry("Завершено", "Исторический статус задачи; не равнозначен актуальному подтверждению выдачи.", "neutral", "archive"),
  FAILED: entry("Ошибка", "Задача завершилась ошибкой.", "danger", "cancel"),
  CONFIRMED: entry("Подтверждено", "Результат задачи подтверждён.", "success", "check"),
  RETRY_WAIT: entry("Ждёт повтора", "Задача ожидает повторной попытки.", "attention", "refresh"),
  VERIFY_PENDING: entry("Сверка", "Результат задачи требует подтверждения.", "attention", "search"),
  NEEDS_REVIEW: entry("Нужно решение", "Задача требует решения оператора.", "attention", "alert"),
  SUPERSEDED: entry("Заменено", "Задача заменена более новой ревизией.", "neutral", "layers"),
} as const satisfies StatusRegistry;

import { statusEntry as entry, type StatusRegistry } from "../core";

export const panelInventory = {
  QUEUED: entry("В очереди", "Инвентаризация ожидает запуска.", "waiting", "clock"),
  RUNNING: entry("Сканирование", "Инвентаризация выполняется.", "working", "progress"),
  COMPLETED: entry("Завершено", "Инвентаризация завершена.", "success", "check"),
  CANCELED: entry("Отменено", "Инвентаризация отменена.", "neutral", "cancel"),
  FAILED: entry("Ошибка", "Инвентаризация завершилась ошибкой.", "danger", "cancel"),
} as const satisfies StatusRegistry;

export const panelAdoption = {
  QUEUED: entry("В очереди", "Профиль ожидает проверки перед принятием.", "waiting", "clock"),
  REVIEW: entry("Сверка", "Принятие профиля требует ручной проверки; см. причину.", "attention", "search"),
  ADOPTED: entry("Принят", "Профиль принят по результатам проверки.", "success", "check"),
  REJECTED: entry("Отклонён", "Оператор отклонил это совпадение; автоматическое принятие не выполняется.", "neutral", "cancel"),
} as const satisfies StatusRegistry;

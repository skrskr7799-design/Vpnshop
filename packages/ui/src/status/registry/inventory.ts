import { statusEntry as entry, type StatusRegistry } from "../core";

export const panelInventory = {
  QUEUED: entry("В очереди", "Инвентаризация ожидает запуска.", "waiting", "clock"),
  RUNNING: entry("Сканирование", "Инвентаризация выполняется.", "working", "progress"),
  COMPLETED: entry("Завершено", "Инвентаризация завершена.", "success", "check"),
  CANCELED: entry("Отменено", "Инвентаризация отменена.", "neutral", "cancel"),
  FAILED: entry("Ошибка", "Инвентаризация завершилась ошибкой.", "danger", "cancel"),
} as const satisfies StatusRegistry;

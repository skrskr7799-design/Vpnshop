import { statusEntry as entry, type StatusRegistry } from "../core";

export const supportStatus = {
  OPEN: entry("Ожидание", "Обращение ожидает ответа поддержки.", "waiting", "clock", {"label":"Ждёт поддержки","description":"Ожидается ответ сотрудника поддержки."}),
  WAITING_CUSTOMER: entry("Нужен ответ", "Поддержка ожидает вашего ответа.", "attention", "message", {"label":"Ждёт клиента","description":"Ожидается ответ клиента."}),
  IN_PROGRESS: entry("В работе", "Поддержка работает над обращением.", "working", "progress"),
  RESOLVED: entry("Решено", "Обращение отмечено решённым; его можно открыть снова.", "success", "check"),
  CLOSED: entry("Закрыто", "Обращение закрыто окончательно.", "neutral", "lock"),
} as const satisfies StatusRegistry;

export const supportPriority = {
  LOW: entry("Низкий", "Низкий приоритет обращения.", "neutral", "priorityLow"),
  NORMAL: entry("Обычный", "Обычный приоритет обращения.", "working", "priorityNormal"),
  HIGH: entry("Высокий", "Высокий приоритет обращения.", "attention", "priorityHigh"),
  URGENT: entry("Срочный", "Срочный приоритет обращения.", "danger", "priorityUrgent"),
} as const satisfies StatusRegistry;

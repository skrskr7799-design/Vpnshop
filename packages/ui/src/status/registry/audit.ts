import { statusEntry as entry, type StatusRegistry } from "../core";

export const auditOutcome = {
  SUCCEEDED: entry("Выполнено", "Действие выполнено.", "success", "check"),
  DENIED: { ...entry("Отклонено", "Действие не разрешено.", "danger", "shield"), shieldVariant: "x" },
  FAILED: entry("Ошибка", "Действие завершилось ошибкой.", "danger", "cancel"),
} as const satisfies StatusRegistry;

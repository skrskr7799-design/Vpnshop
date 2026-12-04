const caseCaptions: Readonly<Record<string, string>> = { OPEN: "Открыта", INVESTIGATING: "На проверке", RESOLVED: "Завершена" };
const reasons: Readonly<Record<string, string>> = {
  PANEL_DISABLED: "Выдача через Remnawave отключена", PANEL_UNAVAILABLE: "Панель недоступна",
  PANEL_PROBE_FAILED: "Не удалось проверить панель", NO_HEARTBEAT: "Нет отчёта обработчика",
  WORKER_STALE: "Нет свежего отчёта обработчика", WORKER_NOT_READY: "Обработчик не готов",
  JOBS_OVERDUE: "Есть просроченные задачи выдачи", PAYMENTS_STUCK: "Есть платежи на сверке",
  STALE_REVISION: "Относится к прошлой ревизии", VERSION_CONFLICT: "Данные изменились",
};
export function financeCaseStatus(value: unknown): string | undefined {
  return typeof value === "string" && Object.hasOwn(caseCaptions, value) ? caseCaptions[value] : undefined;
}
export function reasonDescription(value: string): string {
  return Object.hasOwn(reasons, value) ? reasons[value]! : "Причина в подробностях";
}
export function filterCaption(value: string, options?: readonly (string | { value: string; label: string })[], fallback?: string): string {
  const option = options?.find(item => typeof item !== "string" && item.value === value);
  if (option && typeof option !== "string") return option.label;
  return fallback ?? (value === "true" ? "Да" : value === "false" ? "Нет" : value);
}

// User-entered text and identifiers are not enum values, even if they match a known code.
const literalFields = new Set(["name", "username", "mztName", "displayName", "periodName", "subject", "title", "body", "message", "text", "publicReply", "reason", "email", "contactEmail", "customer", "actorUsername", "code"]);
export function isLiteralField(key: string): boolean { return literalFields.has(key); }

// Subscription rights have their own vocabulary; do not reuse order/support states.
const subscriptionRights: Readonly<Record<string, string>> = {
  ACTIVE: "Действует", HELD: "Приостановлена", SCHEDULED: "Запланирована",
  EXPIRED: "Срок истёк", EMPTY: "Отсутствует", LEGACY_REVIEW: "Требует проверки",
};
export function subscriptionRightCaption(value: string): string {
  return Object.hasOwn(subscriptionRights, value) ? subscriptionRights[value]! : "Состояние неизвестно";
}

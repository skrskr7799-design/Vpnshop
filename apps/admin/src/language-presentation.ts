import { lookupStatus } from "@vpn/ui/status/core";
import { financeCaseStatus as financeRegistry } from "@vpn/ui/status/registry/finance";
import { subscriptionRight } from "@vpn/ui/status/registry/subscriptions";
export const diagnosticReasons: Readonly<Record<string, string>> = {
  PANEL_ROUTE_UNVERIFIED: "Не подтверждена идентичность панели", PANEL_CHECK_UNAVAILABLE: "Проверка панели недоступна",
  PANEL_CONTRACT_MISMATCH: "Неподдерживаемая версия панели", PANEL_SQUAD_UNKNOWN: "Сквад не найден",
  PANEL_UNAUTHORIZED: "Панель отклонила авторизацию",
  PANEL_DISABLED: "Выдача через Remnawave отключена", PANEL_UNAVAILABLE: "Панель недоступна",
  PANEL_PROBE_FAILED: "Не удалось проверить панель", NO_HEARTBEAT: "Нет отчёта обработчика",
  WORKER_STALE: "Нет свежего отчёта обработчика", WORKER_NOT_READY: "Обработчик не готов",
  JOBS_OVERDUE: "Есть просроченные задачи выдачи", PAYMENTS_STUCK: "Есть платежи на сверке",
  STALE_REVISION: "Относится к прошлой ревизии", VERSION_CONFLICT: "Данные изменились",
  DETAIL_REDACTED: "Технические подробности скрыты",
  PROVIDER_REJECTED: "Провайдер отклонил создание платежа", CREATE_OUTCOME_UNKNOWN: "Результат создания платежа неизвестен",
  EXTERNAL_ID_CONFLICT: "Конфликт идентификатора платежа", LOOKUP_DEADLINE: "Истёк срок сверки платежа",
  UNKNOWN_EXTERNAL_PAYMENT: "Платёж не найден при сверке", LOOKUP_IDENTITY_MISMATCH: "Данные платежа не совпадают",
  LOOKUP_UNAVAILABLE: "Сверка платежа недоступна", CAPTURE_DISCOVERED_BY_LOOKUP: "Поступление обнаружено при сверке",
  INVALID_TARGET_PROFILE: "Некорректный целевой профиль", PANEL_IDENTITY_CONFLICT: "Конфликт привязки профиля",
  BOUND_USER_MISSING: "Связанный профиль не найден", PANEL_BINDING_CHANGED: "Привязка профиля изменилась",
  ATTEMPT_BUDGET_EXHAUSTED: "Исчерпаны попытки обработки", PANEL_INSTALLATION_CONFLICT: "Конфликт экземпляра панели",
  STAGING_SQUAD_UNAPPROVED: "Группа панели не подтверждена", PANEL_ACCESS_WRITES_DISABLED: "Изменения доступа на панели отключены",
  PANEL_IDENTITY_UNVERIFIED: "Требуется повторная проверка контактов клиента",
  COMMERCIAL_POLICY_REQUIRED: "Проверьте разрешение владельца и группу коммерческой выдачи, затем повторите проверку",
  COMMERCIAL_PAYMENT_REVIEW: "Сверьте оплату, возвраты и оплаченный период до повторной проверки",
  COMMERCIAL_DEVICE_CONFLICT: "Лимит покупки расходится с действующей политикой устройств. Требуется решение владельца",
  COMMERCIAL_DISCOVERY_PENDING: "Дождитесь поиска профиля и проверьте расхождения сверки",
  PANEL_LOOKUP_INCOMPLETE: "Не удалось подтвердить отсутствие профиля на панели",
  PANEL_EXISTING_PROFILE_REVIEW: "Требуется проверка существующего профиля", PANEL_PROFILE_DRIFT: "Обнаружено расхождение профиля",
  PANEL_EXTENSION_RETAINED: "Сохранено продление на панели", PANEL_LIMITED: "Профиль ограничен на панели",
  MANUAL_DISABLE_REVIEW: "Требуется проверка ручного отключения", PROFILE_MISMATCH_BEFORE_ENABLE: "Профиль не совпадает перед включением",
  REVISION_CHANGED: "Ревизия изменилась", LATE_WRITE_RECHECK: "Требуется повторная проверка записи", OPERATOR_VERIFY: "Проверка запрошена оператором",
  LEASE_DEADLINE: "Недостаточно времени в аренде задачи", SYNC_INTERRUPTED: "Синхронизация прервана",
  PANEL_CONTACT_CONFLICT: "Конфликт контактов профиля", PANEL_EXTENSION_OBSERVED: "Обнаружено продление на панели",
  PANEL_EXPIRED_EXTENSION_OBSERVED: "Обнаружено продление истёкшего профиля", MATCHED: "Профиль соответствует условиям",
};
export function financeCaseStatus(value: unknown): string | undefined {
  const presentation = lookupStatus(financeRegistry, value, "admin");
  return presentation.known ? presentation.label : undefined;
}
export function reasonDescription(value: string): string {
  return Object.hasOwn(diagnosticReasons, value) ? diagnosticReasons[value]! : "Причина в подробностях";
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
export function subscriptionRightCaption(value: string): string {
  return lookupStatus(subscriptionRight, value, "admin").label;
}

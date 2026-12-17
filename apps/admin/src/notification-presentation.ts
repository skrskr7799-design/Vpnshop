/** Categories describe only the existing server notification kinds. */
export const notificationFilters = [
  {value:"all",label:"Все события"},
  {value:"support",label:"Поддержка"},
  {value:"registration",label:"Регистрация"},
  {value:"finance",label:"Платежи"},
  {value:"operations",label:"Работа сервисов"},
  {value:"other",label:"Другие события"},
] as const;
export type NotificationFilter = typeof notificationFilters[number]["value"];
export function notificationCategory(kind: string): Exclude<NotificationFilter,"all"> {
  switch (kind) {
    case "CREATED": case "CUSTOMER_REPLY": case "REOPENED": case "CLOSED": case "SUPPORT_EVENT": return "support";
    case "REGISTRATION_REVIEW": return "registration";
    case "PAYMENT_CASE": return "finance";
    case "FULFILLMENT_REVIEW": case "WORKER_STALE": case "WORKER_NOT_READY": return "operations";
    default: return "other";
  }
}
/** Preserve server order and identity; this is a filter of the received page,
 * not a new event store, global search, or acknowledgement. */
export function notificationPageEvents<T extends {id:string;kind:string}>(rows: readonly T[], filter: NotificationFilter): T[] {
  const seen = new Set<string>();
  return rows.filter(row => {
    if (seen.has(row.id)) return false;
    seen.add(row.id);
    return filter==="all" || notificationCategory(row.kind)===filter;
  });
}

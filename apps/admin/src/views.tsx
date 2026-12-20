import { SubscriptionIcon, ReceiptIcon, BanknoteIcon, CardIcon, QueueIcon, MonitorIcon, TicketIcon, TagIcon, ClipboardIcon, UserCogIcon, UserIcon, CalendarIcon, ClockIcon, ServerIcon, ActivityIcon, SearchIcon, ListIcon, UsersIcon, AlertTriangleIcon, PlusIcon, FileTextIcon } from "@vpn/ui/atelier";
import type { ComponentType } from "react";
import { Identity, RecordReference, RecordFacts, RecordCard, RecordList, SessionRecord, sessionRecordIdentity, shortReference } from "@vpn/ui/records";
import { FilterIcon, CopyIcon, RefreshIcon, ArrowLeftIcon, ArrowRightIcon } from "@vpn/ui/atelier";
import { currentOffers, sessionGroups } from "./operational-presentation";
import "@vpn/ui/records/style.css";
import "./list-toolbar.css";
import { ListRefreshButton, ReadListToolbar, readDenied } from "./ReadListToolbar";
import { ticketCustomerIdentity } from "./ticket-presentation";
import { adminDayKey, adminNumber, adminTime, isRecordTimeField } from "./format-presentation";
import { compareImpact, impactValueKind } from "./impact-presentation";
import { geometryAttributes } from "@vpn/ui/geometry";
import { conversionFraction } from "./dashboard-presentation";
import { LivingMetric, metricCount } from "@vpn/ui/living-metrics";
import "@vpn/ui/living-metrics/style.css";
import { EventLogEntry, TimelineEntry } from "@vpn/ui/events";
import { auditEventPresentation } from "./event-presentation";
import { recordedAuditChange } from "./support-audit-presentation";
import "./support-audit.css";
import { metricAttention } from "@vpn/ui/status/registry/services";
import { observationPresentation } from "./status-presentation";
import { StatusView } from "@vpn/ui/status";
import { lookupStatus } from "@vpn/ui/status/core";
import { supportStatus as ticketStates, supportPriority as ticketPriorities } from "@vpn/ui/status/registry/support";
import { financeCaseStatus as financeStates } from "@vpn/ui/status/registry/finance";
import { sessionState, sessionContext } from "@vpn/ui/status/registry/security";
import { auditOutcome } from "@vpn/ui/status/registry/audit";
import { offerSale, offerPublication } from "@vpn/ui/status/registry/offers";
import { contextualStatus, contextualCaption, nestedStatusSource } from "./status-presentation";
import { Disclosure, Breadcrumbs, Button, Card, CodeDisplay, DataTable, FormField, Icon, IconButton, InfoTip, Input, Select, MetricCard, PageHeader, Pagination,
  Timeline, Conversation, ConversationDay, ConversationMessage, ActionRail, DataListCount, DataListHeader, FilterSwitch, EventLog, ImpactPreview, type ImpactAppearance, type IconName } from "@vpn/ui";
import { formatMinorAmount, supportCategory, supportPriority, supportStatus } from "@vpn/shared";
import { EmptyState as SemanticEmptyState } from "@vpn/ui/empty";
import { QuietLoad, StructuralSkeleton, type SkeletonLayout } from "@vpn/ui/loading";
import "@vpn/ui/loading/style.css";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router";
import { inNotificationCenter } from "./NotificationCenter";
import { api, adminError, ApiError } from "./api";
import { ErrorSignal } from "@vpn/ui/error-signal";
import type { ErrorPresentation } from "@vpn/shared/errors/core";
import { reasonDescription, filterCaption, isLiteralField } from "./language-presentation";
import { reviewedReason, serviceDiagnosticFacts, serviceDiagnosticLabels, serviceObservationTitle } from "./diagnostic-presentation";
import { useCan, useSession } from "./session-context";

export type Row = Record<string, unknown> & { id: string };
type SubscriptionCounts = Record<"total" | "ACTIVE" | "EXPIRED" | "HELD" | "SCHEDULED" | "REVIEW" | "UNLIMITED", number>;
export type Page = { enabled?: boolean; sessionCounts?: { active: number; history: number }; counts?: SubscriptionCounts; unlimitedCount?: number; items: Row[]; nextCursor: string | null };
export function useAdmin<T>(path: string, polling?: number) {
  const session = useSession();
  return useQuery({ queryKey: ["admin", session?.user.id, path], queryFn: ({ signal }) => api<T>(path, { signal }),
    enabled: Boolean(session), retry: false, refetchInterval: polling });
}

export function RequestState({ state, layout, label, metricLabels, retryInToolbar = false }: { state: { isPending: boolean; isFetching?: boolean; error: unknown; refetch: () => unknown }; layout?: SkeletonLayout; label?: string; metricLabels?: readonly string[]; retryInToolbar?: boolean }) {
  if (state.isPending) return layout ? <StructuralSkeleton layout={layout} label={label} metricLabels={metricLabels} /> : <QuietLoad label={label} />;
  return state.error ? <ErrorSignal presentation={adminError(state.error, "read")} appearance="block">{!retryInToolbar && <Button variant="secondary" disabled={state.isFetching} onClick={() => void state.refetch()}><RefreshIcon size={16} />Обновить</Button>}</ErrorSignal> : null;
}
const labels: Record<string, string> = {
  publicReply: "Ответ клиенту", incidentId: "Идентификатор инцидента", days: "Количество дней", affectedPeriodId: "Затронутый период",
  activationPolicyVersion: "Версия правил активации", allowActivationWithoutReference: "Активация без номера",
  independentlyVerified: "Независимая проверка", registrationId: "Заявка",
  registrationEnabled: "Новые регистрации", emailRegistrationEnabled: "Регистрация по email", telegramRegistrationEnabled: "Регистрация через Telegram", googleRegistrationEnabled: "Регистрация через Google",
  fulfillmentLagWarnSeconds: "Порог задержки выдачи (сек)", paymentLagWarnSeconds: "Порог задержки платежа (сек)", disposition: "Результат проверки", policy: "Политика",
  adminCommandId: "Административное начисление · команда", manual: "Ручная проверка",
  subscriptionFacts: "Сведения", currentPeriod: "Текущий период", nextPeriod: "Следующий период", periods: "Периоды",
  observationFresh: "Актуальное подтверждение", nextCheckAt: "Следующая проверка", termType: "Тип срока", nextBoundaryAt: "Следующее изменение периода",
  entityId: "ID объекта", commandId: "ID команды", panelBinding: "Привязка к панели",
  binding: "Привязка к панели", canChange: "Изменения на панели разрешены", holds: "Удержания доступа",
  legacy: "Унаследованная неподтверждённая подписка", legacyUnverified: "Унаследованная неподтверждённая подписка",
  panelInstance: "Экземпляр панели", confirmedAt: "Привязка подтверждена", confirmedRevision: "Подтверждённая ревизия",
  disabledByShop: "Отключено магазином", releasedAt: "Удержание снято", source: "Источник",
  _count: "Количество связанных записей", channel: "Канал оплаты",
  effectiveEndAt: "Доступ до",
  panelExpiresAt: "Срок на панели", paidEndsAt: "Оплаченные права до", localEndAt: "Локальный срок до",
  resultEndsAt: "Срок после принятия",
  adoptionState: "Принятие профиля", adoptionCode: "Результат принятия",
  offset: "Проверено", expectedTotal: "Всего на панели", matched: "Совпало", unbound: "Без привязки",
  conflicts: "Расхождения привязок", remoteUserId: "ID панели", errorCode: "Код ошибки",
  purchasePauseUntil: "Ограничение покупок до", dueAt: "Запланировано на", finishedAt: "Выполнено", publicationId: "Публикация",
  registration: "Новые регистрации", payments: "Новые платежи", support: "Новые обращения", maintenance: "Обслуживание",
  runtimeConfigVersion: "Версия публичной конфигурации", remnawave: "Remnawave", smtp: "SMTP", google: "Google",
  telegram: "Telegram", platega: "Platega",
  lastSessionAt: "Последний вход", lastActivityAt: "Последняя зафиксированная активность", loginMethod: "Способ входа", coverage: "Оплаченный период",
  periodName: "Название тарифа", endsAt: "Окончание периода",
  subscriptionLinkAllowed: "Выдача ссылок по умолчанию", subscriptionLinkPolicy: "Политика ссылки",
  identities: "Способы входа", provider: "Провайдер", verifiedAt: "Подтверждён",
  title: "Тема", body: "Сообщение", readAt: "Прочитано",
  subject: "Тема", customer: "Клиент", priority: "Приоритет", assignee: "Ответственный", unread: "Новые события",
  mztName: "Имя MZT", username: "Имя пользователя", displayName: "Отображаемое имя", contactEmail: "Контакт",
  activation: "Активация", emailVerified: "Почта подтверждена", lastLoginAt: "Последний вход",
  activeSessions: "Активные сессии", temporaryUntil: "Первичная смена пароля сотрудника до",
  state: "Состояние", isActive: "В продаже", subscription: "Подписка", ready: "Готов к обработке", author: "Автор",
  adjustment: "Корректировка", serial: "Порядковый номер", orderPrice: "Стоимость заказа",
  id: "ID", status: "Статус", email: "Контакт", userId: "Пользователь", orderId: "Заказ", amountMinor: "Сумма (мин. ед.)",
  amount: "Сумма (мин. ед.)", currency: "Валюта", captured: "Поступления", allocated: "Зачтено",
  unallocated: "Не распределено", refunded: "Возвраты", chargebackDebits: "Списания по спорам",
  chargebackReversals: "Восстановлено по спорам", net: "Итого", active: "Действует", paid: "Зачтено заказов",
  open: "Открыто", panelReady: "Подтверждено панелью", total: "Всего", new: "Новые",
  code: "Код", name: "Название", deviceLimit: "Устройства", attempts: "Попытки", revision: "Ревизия",
  createdAt: "Создано", updatedAt: "Обновлено", providerTime: "Время провайдера", reasonCode: "Причина",
  caseId: "Дело", approvedBy: "Подтвердил", lastUsedAt: "Последнее использование", label: "Название ключа",
  receivedAt: "Получено", action: "Действие", actorId: "ID сотрудника", actorUsername: "Сотрудник", permission: "Разрешение",
  version: "Версия", category: "Категория", kind: "Тип", role: "Роль", enrollmentState: "Второй фактор",
  errors: "Ошибки", overdue: "Просрочено", stuck: "Требует сверки", awaiting: "Ожидает оплаты",
  durationMonths: "Месяцы", publishedAt: "Публикация", withdrawnAt: "Снятие", currentRevision: "Текущая ревизия",
  leaseUntil: "Захват задачи до", nextAttemptAt: "Следующая попытка", expiresAt: "Истекает", observedAt: "Проверено",
  startAt: "Начало", endAt: "Конец", delivery: "Выдача", right: "Право", reason: "Причина",
  blockedReason: "Причина блокировки", blockedAt: "Заблокировано", lease: "Захват задачи", job: "Задача", money: "Оплата",
  snapshot: "Условия заказа", allocation: "Распределение", period: "Период", observations: "Наблюдения",
  entitlement: "Право", owner: "Владелец", count: "Количество",
  comparison: "Сверка", lastSeenAt: "Активность", idleExpiresAt: "Срок бездействия до", userAgent: "Устройство", revokedAt: "Отозвана", current: "Текущая",
};
const domainLabels: Record<string, string> = {
  UNLIMITED: "∞ Бессрочно", FINITE: "Срочная",
  PASSKEY: "Ключ доступа", EMAIL: "Email", GOOGLE: "Google", TELEGRAM: "Telegram", PLATEGA: "Platega", CRYPTO: "Криптовалюта", TELEGRAM_STARS: "Telegram Stars",
  WEBHOOK: "Уведомление провайдера", LOOKUP: "Запрос к провайдеру",
  SERVICE: "Сервисное уведомление", MARKETING: "Маркетинговое уведомление", COMPENSATE: "Начисление дней", REVOKE_SESSIONS: "Завершение сеансов",
  ROTATE: "Перевыпуск ссылки", UNLINK_ONE: "Отвязка устройства", UNLINK_ALL: "Отвязка всех устройств",
  PANEL_VISIBLE_CANDIDATE: "Совпадение по подтверждённым контактам",
  PANEL_NO_VISIBLE_MATCH: "Среди доступных профилей совпадений нет",
  PANEL_CONTACT_SUPERSEDED: "Заменено результатом нового адресного поиска",
  PANEL_ADOPTION_REJECTED: "Отклонено оператором",
  PANEL_ALREADY_BOUND: "Профиль уже привязан",
  PANEL_INACTIVE_PROFILE: "Профиль неактивен или срок истёк",
  PANEL_LOOKUP_INCOMPLETE: "Поиск неполный, проверьте доступ и повторите сверку",
  PANEL_AUTH_FAILED: "Проверьте полномочия токена панели",
  PANEL_ADOPTION_LOCAL_RIGHTS: "Проверьте локальные права и заказы",
  PANEL_IDENTITY_UNVERIFIED: "Нет пригодного подтверждённого контакта",
  PANEL_ADOPTION_PARAMETERS: "Проверьте лимит устройств и идентификаторы групп",
  PANEL_ADOPTION_PROOF_CHANGED: "Профиль изменился, повторите сверку",
  PANEL_CONTACT_CONFLICT: "Контакты не совпадают с подтверждёнными",
  PANEL_CANDIDATE_STALE: "Отчёт устарел, запустите сверку заново",
  PANEL_READ_FAILED: "Не удалось прочитать профиль панели",
  PANEL_PROFILE_ADOPTED: "Профиль принят",
  PANEL_CONTACT_CANDIDATE: "Возможное совпадение контактов", PANEL_CONTACT_AMBIGUOUS: "Неоднозначное совпадение контактов",
  PANEL_CONTACT_LOCAL_SUBSCRIPTION: "Есть локальная подписка", UNBOUND_PANEL_USER: "Профиль без привязки",
  PANEL_IDENTITY_CONFLICT: "Идентификаторы расходятся", ADOPTED: "Профиль принят",
  PAYMENT: "Оплата", DELIVERY: "Выдача доступа", ACCESS: "Подключение", OTHER: "Другой вопрос",
  GENERAL: "Общий вопрос", SUBSCRIPTION: "Подписка", TECHNICAL: "Техническая проблема", ACCOUNT: "Аккаунт",
  CAPTURE: "Поступление", REFUND: "Возврат", CHARGEBACK_DEBIT: "Списание по спору", CHARGEBACK_REVERSAL: "Возврат списания",
  OWNER: "Владелец", ADMIN: "Администратор", SUPPORT: "Поддержка", CUSTOMER: "Клиент", STAFF: "Сотрудник",
};
const label = (key: string) => Object.prototype.hasOwnProperty.call(labels, key) ? labels[key]! : key;

export function valueText(value: unknown): ReactNode {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Да" : "Нет";
  if (typeof value === "string") {
    return Object.hasOwn(domainLabels, value) ? <span title={value}>{domainLabels[value]}</span> : value;
  }
  if (typeof value === "number") return adminNumber(value);
  if (Array.isArray(value)) return value.length ? <ul>{value.map((item, index) => <li key={index}>{valueText(item)}</li>)}</ul> : "—";
  return <Facts data={value as Record<string, unknown>} />;
}
export function optionCaption(value: string): string {
  return Object.hasOwn(domainLabels, value) ? domainLabels[value]! : value;
}
function fieldText(key: string, value: unknown, source?: string): ReactNode {
  if (typeof value === "string" && (isLiteralField(key) || key === "id" || key.endsWith("Id"))) return value;
  if (isRecordTimeField(key)) return adminTime(value, "audit");
  if (key === "deviceLimit" && value === 0) return "Без ограничения";
  if (value == null) return valueText(value);
  const presentation = contextualStatus(source, key, value);
  if (presentation) return <StatusView presentation={presentation} mode={source?.startsWith("audience-") ? "detailed" : "compact"} />;
  const nested = nestedStatusSource(source, key);
  if (nested && Array.isArray(value)) return value.length ? <ul>{value.map((item, index) => <li key={index}>{item && typeof item === "object" && !Array.isArray(item) ? <Facts data={item as Record<string, unknown>} statusSource={nested}/> : valueText(item)}</li>)}</ul> : "—";
  if (nested && typeof value === "object") return <Facts data={value as Record<string, unknown>} statusSource={nested}/>;
  return valueText(value);
}
function FinanceCaseState({ value }: { value: unknown }) {
  return <StatusView presentation={lookupStatus(financeStates, value, "admin")} mode="compact" />;
}
function ReasonCode({ value }: { value: unknown }) {
  if (value == null || value === "") return "—";
  const code = reviewedReason(value);
  return code ? <Disclosure variant="compact" className="admin-source-diagnostic" label={reasonDescription(code)}><CodeDisplay>{code}</CodeDisplay></Disclosure> : <span>Причина не распознана</span>;
}
function fieldMoney(data: Record<string, unknown>, key: string): string | null {
  const value = data[key];
  if (key !== "amount" && key !== "amountMinor") return null;
  if (typeof data.currency !== "string" || (typeof value !== "number" && typeof value !== "string")) return null;
  return formatMinorAmount(value, data.currency);
}
export function Facts({ data, keys = Object.keys(data), statusContext, statusSource, fieldLabels, optionLabels }: { data: Record<string, unknown>; keys?: string[]; statusContext?: "financeCase"; statusSource?: string; fieldLabels?: Record<string, string>; optionLabels?: Record<string, Record<string, string>> }) {
  return <RecordFacts className="facts" items={keys.map(key => {
    const value = data[key];
    const money = fieldMoney(data, key);
    const identifier = (key === "id" || key.endsWith("Id")) && typeof value === "string";
    const complex = value !== null && typeof value === "object";
    return {
      key, wide: complex || identifier, numeric: money !== null || (typeof value === "number" && !isRecordTimeField(key)),
      label: money !== null ? "Сумма" : fieldLabels?.[key] ?? label(key),
      value: key === "deviceLimit" && value === null && (data.kind === "DEVICES" || "resultEndsAt" in data)
        ? "По настройкам панели" : money !== null ? <span className="admin-money">{money}</span> :
        identifier ? <Identifier value={value} /> : key === "reasonCode" ? <ReasonCode value={value} /> : key === "status" && statusContext === "financeCase" ? <FinanceCaseState value={value} /> : typeof value === "string" && Object.hasOwn(optionLabels?.[key] ?? {}, value) ? optionLabels?.[key]?.[value] : fieldText(key, value, statusSource),
    };
  })}/>;
}
/** Compare corresponding fields without changing the command or the source snapshot. */
export function FactComparison({ prior, next, appearance = "table" }: { prior: Record<string, unknown>; next: Record<string, unknown>; appearance?: ImpactAppearance }) {
  const keys = [...new Set([...Object.keys(prior), ...Object.keys(next)])];
  const display = (data: Record<string, unknown>, key: string) => {
    const kind=impactValueKind(data,key);
    return kind==="missing" ? "Не указано" : kind==="null" ? "Нет значения" : fieldMoney(data,key) ?? fieldText(key,data[key]);
  };
  return <ImpactPreview appearance={appearance} rows={keys.map(key=>({
    key, label:fieldMoney(prior,key)!==null && fieldMoney(next,key)!==null ? "Сумма" : label(key),
    prior:display(prior,key), next:display(next,key), ...compareImpact(prior,next,key),
  }))}/>;
}
const compactColumns: Record<string, string[]> = {
  "/users": ["email", "status", "activation"], "/orders": ["id", "orderPrice", "status", "delivery", "createdAt"],
  "/payments/transactions": ["amountMinor", "kind", "allocation", "id", "providerTime"], "/payments/attempts": ["id", "status", "orderId", "amount", "updatedAt", "nextCheckAt"],
  "/subscriptions": ["customer", "right", "delivery", "termType", "deviceLimit"], "/support/cases": ["subject", "customer", "status", "updatedAt", "unread"],
  "/audit": ["action", "actorId", "createdAt"],
  "/plans": ["name", "deviceLimit", "isActive"], "/staff": ["username", "role", "status", "activeSessions"],
  "/payments/cases": ["id", "kind", "status", "nextCheckAt"], "/jobs": ["status", "nextAttemptAt", "reasonCode", "id"],
  "/operations/inventory": ["status", "offset", "expectedTotal", "createdAt"],
  "/auth/sessions": ["id", "state", "lastSeenAt", "current"],
};

function Identifier({ value }: { value: string }) {
  return <RecordReference value={value} showLabel={false} copy={value.length > 15}/>;
}

function supportActor(row: Row) {
  const name = typeof row.actorName === "string" ? row.actorName.trim() : "";
  return name || (row.author === "STAFF" ? "Сотрудник (не указан)" : "Клиент");
}

function ticketSubject(ticket: Row) {
  return typeof ticket.subject === "string" && ticket.subject.trim() ? ticket.subject : "Обращение";
}
function TicketReference({ ticket }: { ticket: Row }) {
  return <span className="admin-ticket-reference" title={ticket.id}>№ {shortReference(ticket.id)}</span>;
}
function TicketUnread({ value }: { value: unknown }) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0
    ? <span className="admin-ticket-unread" aria-label={`Новые события: ${value}`} title={`Новые события: ${value}`}>{adminNumber(value)}</span> : null;
}
function TicketCustomer({ ticket }: { ticket: Row }) {
  const { name, email } = ticketCustomerIdentity({ customer: ticket.customer, customerIdentities: ticket.customerIdentities });
  return <Identity className="admin-ticket-customer" name={name} missingName="Клиент"
    heading={name ? <strong title={name}>{name}</strong> : undefined}
    contact={email ? <span title={email}>{email}</span> : undefined} />;
}
function SupportTicketIdentity({ ticket }: { ticket: Row }) {
  return <span className="admin-ticket-identity"><TicketReference ticket={ticket}/><strong>{ticketSubject(ticket)}</strong></span>;
}
/** The main compact queue and the nested side queue use the same actual record.
 * A single native link per visible card preserves navigation and keyboard access. */
export function SupportTicketRecord({ ticket, to, returnTo, id, selected }: {
  ticket: Row; to: string; returnTo: string; id?: string; selected?: boolean;
}) {
  const subject = ticketSubject(ticket);
  return <Link className="admin-ticket-record-link" id={id} to={to} state={{ returnTo, focusRow: ticket.id }} aria-current={selected ? "page" : undefined}>
    <RecordCard density="compact" reference={<TicketReference ticket={ticket}/>}
      status={<StatusView presentation={lookupStatus(ticketStates, ticket.status, "admin")} mode="compact"/>}
      title={<span title={subject}>{subject}</span>}
      body={<>
        <div className="admin-ticket-record-customer"><TicketCustomer ticket={ticket}/><TicketUnread value={ticket.unread}/></div>
        <div className="admin-ticket-record-meta">
          {ticket.priority != null && <StatusView presentation={lookupStatus(ticketPriorities, ticket.priority, "admin")} mode="compact"/>}
          {typeof ticket.updatedAt === "string" && <time className="admin-meta" dateTime={ticket.updatedAt}>{adminTime(ticket.updatedAt, "compact")}</time>}
        </div>
      </>}/>
  </Link>;
}
/** Show actual allocation data on demand without expanding every financial row. */
function AllocationCell({ value }: { value: unknown }) {
  if (value === null) return <span className="admin-meta">Нет распределения</span>;
  if (!value || typeof value !== "object" || Array.isArray(value)) return valueText(value);
  const data = value as Record<string, unknown>;
  return <Disclosure variant="compact" className="admin-source-diagnostic admin-allocation-details"
    label={typeof data.orderId === "string" && data.orderId ? "Распределение по заказу" : "Сведения о распределении"}>
    <Facts data={data} />
  </Disclosure>;
}
function CustomerIdentity({ row }: { row: Row }) {
  const name = typeof row.mztName === "string" && row.mztName.trim() ? row.mztName : null;
  return <Identity name={name ?? (typeof row.email === "string" ? row.email : null)} contact={name ? fieldText("email", row.email, "/users") : undefined} />;
}
function SubscriptionFacts({ row }: { row: Row }) {
  return <Disclosure variant="compact" label={"№ " + shortReference(row.id)}>
    <RecordReference label="ID подписки" value={row.id} compact copy/>
    <RecordReference label="ID клиента" value={String(row.userId)} compact copy/>
    <Facts data={row} keys={["endsAt", "currentPeriod", "nextPeriod", "nextBoundaryAt", "panelBinding",
      "observationFresh", "revision", "legacyUnverified", "_count", "createdAt"]}
      fieldLabels={{ endsAt: "Техническая дата окончания" }}/>
  </Disclosure>;
}

function SubscriptionTotals({ counts }: { counts: SubscriptionCounts }) {
  return <section className="mz-actions admin-meta" aria-label="Счётчики подписок">
    <strong>Всего по фильтрам · {adminNumber(counts.total)}</strong>
    {(["ACTIVE", "EXPIRED", "HELD", "SCHEDULED"] as const).map(code =>
      <span key={code}>{contextualCaption("/subscriptions", "right", code)} · {adminNumber(counts[code])}</span>)}
    <span>Выдача · {contextualCaption("/subscriptions", "delivery", "REVIEW")} · {adminNumber(counts.REVIEW)}</span>
    <span>Бессрочных подписок · {adminNumber(counts.UNLIMITED)}</span>
    <span>Показатели права, выдачи и срока пересекаются.</span>
  </section>;
}

export function Table({ rows, columns, destination, compactUsers, priority, emptyTitle, filtered = false, paginated = false, emptyConfirmed = false, support = false, orderList = false, statusSource, allColumns, recordCards = false }: {
  rows: Row[]; columns: string[]; destination?: (row: Row) => string; compactUsers?: boolean; priority?: string[];
  emptyTitle?: string; filtered?: boolean; paginated?: boolean; emptyConfirmed?: boolean; support?: boolean; orderList?: boolean; statusSource?: string; allColumns?: boolean; recordCards?: boolean;
}) {
  const location = useLocation();
  const returnTo = location.pathname + location.search;
  const [localExpanded, setExpanded] = useState(false);
  const expanded = allColumns ?? localExpanded;
  if (!rows.length) {
    const title = paginated ? "На этой странице записей нет" : filtered ? "Ничего не найдено" : emptyTitle ?? "Записей пока нет";
    const description = filtered && !paginated ? <p className="admin-meta">Попробуйте изменить условия поиска или фильтры.</p> : undefined;
    return emptyConfirmed ? <SemanticEmptyState kind={filtered || paginated ? "search" : "quiet"} title={title}>{description}</SemanticEmptyState> : null;
  }
  return <div className={(compactUsers ? "table-scroll admin-compact-users" : "table-scroll table-scroll--records")
    + " admin-table-responsive" + (recordCards ? " admin-compact-records" : "") + (support ? " admin-ticket-table" : "") + (statusSource === "/users" || statusSource === "/staff" || statusSource === "/plans" ? " admin-identity-records" : "")} data-record-kind={statusSource === "/users" ? "customer" : statusSource === "/staff" ? "staff" : statusSource === "/plans" ? "plan" : undefined} data-all-columns={expanded || undefined}>
    {allColumns === undefined && priority && columns.some((key, index) => index !== 0 && !priority.includes(key)) && <Button className="admin-table-expand" variant="secondary" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <ListIcon size={16} />{expanded ? "Краткий вид" : "Все поля"}
    </Button>}
    {support && destination && <div className="admin-ticket-compact-list"><RecordList>
      {rows.map(ticket => <li key={ticket.id}><SupportTicketRecord ticket={ticket} to={destination(ticket)} returnTo={returnTo} id={"compact-row-" + ticket.id}/></li>)}
    </RecordList></div>}
    <DataTable label="Таблица результатов" columns={columns.map(id => ({
      id, label: rows.every(row => fieldMoney(row, id) !== null) ? "Сумма" : label(id),
    }))}>
    {rows.map(row => <tr key={row.id}>{columns.map((key, index) => {
      const value = row[key];
      const isKey = key === "id" || key.endsWith("Id");
      const orderSnapshot = row.snapshot as { name?: string | null; price?: { amountMinor: number; currency: string } } | undefined;
      const orderPrice = key === "orderPrice" ? orderSnapshot?.price : undefined;
      const money = fieldMoney(row, key);
      const numeric = money !== null || Boolean(orderPrice) || (typeof value === "number" && !isKey && !isRecordTimeField(key));
      return <td key={key} data-column={key} data-numeric={numeric || undefined} data-label={money !== null ? "Сумма" : label(key)}
        data-priority={!priority || index === 0 || priority.includes(key) || undefined}
        data-wide={isKey || key === "subscriptionFacts" || key === "reasonCode" || key === "allocation" || key === "createdAt" && compactUsers || undefined}>
        {index === 0 && destination
          ? <Link id={"row-" + row.id} state={{ returnTo, focusRow: row.id }} to={destination(row)}>{statusSource === "/subscriptions" ?
            <Identity className="admin-subscription-customer" name={typeof row.customer === "string" ? row.customer : null}
              contact={<span title={String(row.userId)}>№ {shortReference(String(row.userId))}</span>}/> : compactUsers ? <CustomerIdentity row={row} /> : statusSource === "/staff" && key === "username" ? <Identity name={typeof row.username === "string" ? row.username : null} /> : support && key === "subject" ? <SupportTicketIdentity ticket={row} /> : orderList && key === "id" ? <span className="admin-order-identity"><strong>{orderSnapshot?.name || "Заказ"}</strong><small className="admin-meta" title={row.id}>№ {shortReference(row.id)}</small></span> : key === "id" ? <span className="admin-key-link" title={row.id}><CodeDisplay>{row.id}</CodeDisplay></span> : fieldText(key, value, statusSource)}</Link>
          : statusSource === "/subscriptions" && key === "subscriptionFacts" ? <SubscriptionFacts row={row}/>
          : statusSource === "/subscriptions" && key === "termType" ? <>{valueText(value)}
            {value === "FINITE" && <div className="admin-meta">{adminTime(row.endsAt, "audit")}</div>}</>
          : key === "isActive" && typeof value === "boolean" ? <StatusView presentation={lookupStatus(offerSale, value ? "ACTIVE" : "INACTIVE", "admin")} mode="compact" />
          : support && key === "customer" ? <TicketCustomer ticket={row}/>
          : support && key === "unread" ? <TicketUnread value={value}/>
          : key === "allocation" ? <AllocationCell value={value} />
          : orderPrice ? <span className="admin-money">{currencyMovement(String(orderPrice.amountMinor), orderPrice.currency)}</span>
            : money !== null ? <span className="admin-money">{money}</span>
            : isKey && typeof value === "string" ? <Identifier value={value} /> : key === "reasonCode" ? <ReasonCode value={value} /> : fieldText(key, value, statusSource)}
      </td>;
    })}</tr>)}
  </DataTable></div>;
}
const listEmptyTitles: Record<string, string> = {
  "/users": "Клиентов пока нет", "/orders": "Заказов пока нет", "/subscriptions": "Подписок пока нет",
  "/plans": "Тарифов пока нет", "/support/cases": "Обращений пока нет", "/staff": "Сотрудников пока нет",
  "/users/registrations": "Ожидающих регистраций нет", "/audit": "Событий пока нет", "/payments/transactions": "Финансовых операций пока нет",
  "/payments/attempts": "Попыток оплаты пока нет", "/payments/cases": "Операций для проверки пока нет",
  "/jobs": "Задач выдачи пока нет", "/auth/sessions": "Сеансов пока нет",
};
// Only map known codes to descriptions supported by the event itself. Keep raw code in detail.
// Audit action names and symbols are resolved together in event-presentation.ts.
/** Historical result only. Keep the complete original audit facts beneath the comparison. */
export function AuditRecordDetail({row}:{row:Row}) {
  const change=recordedAuditChange(row);
  return <section className="mz-card panel admin-audit-comparison">
    <h2>Зафиксированные изменения</h2>
    {change ? <ImpactPreview appearance="delta" historical rows={[{key:"recorded-change",...change}]}/> :
      <p className="admin-meta">Сопоставимые значения до и после не зафиксированы в доступном результате. Ниже — исходные сведения записи.</p>}
    <Facts statusSource="/audit" data={row}/>
  </section>;
}
function AuditEvents({ rows }: { rows: Row[] }) {
  const location = useLocation();
  return <EventLog>{rows.map((row, index) => {
    const action = typeof row.action === "string" ? row.action : "";
    const event = auditEventPresentation(action);
    const name = event.label;
    const actor = typeof row.actorUsername === "string" && row.actorUsername ? row.actorUsername :
      typeof row.actorId === "string" ? "Сотрудник № " + shortReference(row.actorId) : "Сотрудник не указан";
    const day = (value: unknown) => adminDayKey(value) ? adminTime(value, "day") : "Дата неизвестна";
    const entity = typeof row.entity === "string" ? ({ plan: "Тариф", staff: "Сотрудник", user: "Клиент", support: "Поддержка", admin: "Админ-панель", payment: "Платёж" } as Record<string, string>)[row.entity] ?? row.entity : null;
    return <Fragment key={row.id}>
      {(index === 0 || adminDayKey(row.createdAt) !== adminDayKey(rows[index - 1]?.createdAt)) && <li className="admin-audit-day"><span>{day(row.createdAt)}</span></li>}
      <EventLogEntry symbol={event.symbol}
      title={<Link id={"row-" + row.id} state={{ returnTo: location.pathname + location.search, focusRow: row.id }}
        to={"/audit/" + row.id}>{name}<ArrowRightIcon size={16} /></Link>}
      actor={actor} dateTime={typeof row.createdAt === "string" ? row.createdAt : undefined}
      timeLabel={adminTime(row.createdAt, "clock-seconds")}>
      {entity && <span className="mz-event-entity">{entity}{typeof row.entityId === "string" && <> · <span title={row.entityId}>{shortReference(row.entityId)}</span></>}</span>}
      {row.outcome != null && <span className="mz-event-outcome"><StatusView presentation={lookupStatus(auditOutcome, row.outcome, "admin")} mode="compact"/></span>}
    </EventLogEntry></Fragment>;
  })}</EventLog>;
}
const listTitles: Record<string, string> = {
  "/audit": "События", "/support/cases": "Обращения", "/users": "Клиенты", "/users/registrations": "Заявки на регистрацию",
  "/orders": "Заказы", "/payments/transactions": "Операции", "/payments/attempts": "Попытки оплаты", "/payments/cases": "Проверка операций",
  "/subscriptions": "Подписки", "/plans": "Тарифы", "/jobs": "Задачи выдачи", "/staff": "Сотрудники", "/auth/sessions": "Сеансы администратора",
};
type FilterOption = string | { value: string; label: string };
type Filter = [key: string, title: string, values?: readonly FilterOption[]];
export function sessionQuery(params: URLSearchParams) {
  const result = new URLSearchParams({section:params.get("section") ?? "all"});
  if (params.get("cursor")) result.set("cursor", params.get("cursor")!);
  return result.toString();
}

export function List({ title, path, columns, filters = [], destination, children, actions, nested = false, hideHeading = false, polling, footer, listTitle, emptyTitle, priority, renderRows, creation }: {
  title: string; path: string; columns: string[]; filters?: Filter[]; destination?: (row: Row) => string;
  children?: ReactNode; actions?: (rows: Row[]) => ReactNode; nested?: boolean; hideHeading?: boolean; polling?: number; footer?: ReactNode; listTitle?: string; emptyTitle?: string; priority?: string[]; renderRows?: (rows: Row[], actionsAvailable: boolean) => ReactNode;
  creation?: { label: string; icon?: IconName | ComponentType<{ size?: number }>; render: (onActivityChange: (active: boolean) => void) => ReactNode };
}) {
  const [params, setParams] = useSearchParams();
  const queryString = new URLSearchParams();
  for (const [key] of filters) if (params.get(key)) queryString.set(key, params.get(key)!);
  if (params.get("cursor")) queryString.set("cursor", params.get("cursor")!);
  const sessions = path.endsWith("/sessions");
  const section = params.get("section") ?? "all";
  const key = sessions ? sessionQuery(params) : queryString.toString();
  const query = useAdmin<Page>(path + (key ? (path.includes("?") ? "&" : "?") + key : ""), polling ?? (path === "/support/cases" ? 30_000 : undefined));
  const [search, setSearch] = useState<Page>();
  const [panel, setPanel] = useState<"search" | "filters" | "create" | null>(null);
  const [creationActive, setCreationActive] = useState(false);
  const [allColumns, setAllColumns] = useState(false);
  const panelId = useId();
  const togglePanel = (next: "search" | "filters" | "create") => { if (!creationActive) setPanel(current => current === next ? null : next); };
  const [finding, setFinding] = useState(false);
  const lookup = useRef<AbortController>(null);
  const location = useLocation();
  const state = location.state as { focusRow?: string } | null;
  useEffect(() => () => lookup.current?.abort(), [path]);
  const [searchError, setSearchError] = useState<ErrorPresentation | null>(null);
  async function find(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const term = String(data.get("term")).trim();
    const kind = String(data.get("kind"));
    lookup.current?.abort();
    const controller = new AbortController();
    lookup.current = controller;
    setFinding(true);
    setSearchError(null);
    try {
      const result = await api<Page>(path + "/search", { method: "POST", signal: controller.signal, body: path === "/users"
        ? kind === "EMAIL" ? { verifiedEmail: term } : { userId: term } : { kind, value: term } });
      if (!controller.signal.aborted) setSearch(result);
    } catch (error) { if (!controller.signal.aborted) setSearchError(adminError(error, "read")); }
    finally { if (!controller.signal.aborted) setFinding(false); }
  }
  const finance = useCan("finance:read");
  // A denied read is not a transient outage: do not expose cached list rows after explicit denial.
  const denied = query.error instanceof ApiError && (query.error.status === 401 || query.error.status === 403);
  const data = denied ? undefined : search ?? query.data;
  const staleList = !search && query.isError && !denied && Boolean(data?.items.length);
  const emptyConfirmed = !denied && !finding && !searchError && (Boolean(search) || (!query.isPending && !query.isError));
  useEffect(() => {
    if (!state?.focusRow || !data || (path === "/users" && location.pathname !== "/users")) return;
    const frame = requestAnimationFrame(() => {
      const tableRow = document.getElementById("row-" + state.focusRow);
      const target = tableRow?.getClientRects().length ? tableRow : document.getElementById("compact-row-" + state.focusRow);
      target?.focus({ preventScroll: path === "/users" });
    });
    return () => cancelAnimationFrame(frame);
  }, [state?.focusRow, data, location.key, location.pathname, path]);
  const canSearch = path === "/users" || path === "/orders";
  const activeFilters = filters.some(([field]) => Boolean(params.get(field)));
  const resolvedPriority = priority ?? compactColumns[path.split("?")[0] ?? path];
  // All ordinary list tables share the same mobile record frame. The existing
  // Identity, ticket, event and custom record renderers keep their own composition.
  const compactRecords = !renderRows && !["/users", "/staff", "/plans", "/support/cases", "/audit"].includes(path);
  const canExpand = !renderRows && path !== "/audit" && Boolean(data?.items.length) && Boolean(resolvedPriority && columns.some((field,index) => index !== 0 && !resolvedPriority.includes(field)));
  const canRefresh = Boolean(data && !search && !denied);
  const actionCount = Number(canSearch) + Number(filters.length > 0) + Number(canRefresh) + Number(canExpand) + Number(Boolean(creation));
  const filterForm = filters.length > 0 && <form key={filters.map(([key]) => params.get(key)).join("|")} className="filters" aria-label="Фильтры списка"
      onSubmit={event => {
        event.preventDefault();
        lookup.current?.abort();
        setFinding(false);
        setSearch(undefined);
        setSearchError(null);
        setPanel(null);
        const data = new FormData(event.currentTarget);
        setParams(Object.fromEntries(filters.flatMap(([key]) => data.get(key) ? [[key, String(data.get(key)).trim()]] : [])));
      }}>
      {filters.map(([key, title, values]) => <FormField key={key} label={title}>{control => values ? <Select menu {...control} name={key} defaultValue={params.get(key) ?? ""}>
        <option value="">Все</option>{values.map(option => {
          const value = typeof option === "string" ? option : option.value;
          const text = filterCaption(value, values, contextualCaption(path, key, value) ?? (Object.hasOwn(domainLabels, value) ? domainLabels[value] : undefined));
          return <option key={value} value={value}>{text}</option>;
        })}
      </Select> : <Input {...control} name={key} defaultValue={params.get(key) ?? ""} />}</FormField>)}
      <Button type="submit" variant="secondary">Применить фильтры</Button>
    </form>;
  return <div className="admin-list-layout">{!hideHeading && (nested ? <h2>{title}</h2> : <PageHeader title={title} />)}{children}
    {actionCount > 0 && <div className="admin-list-toolbar">
      <div className="admin-list-toolbar-label">{data && !denied && <><DataListCount count={data.items.length} formatCount={adminNumber}/>
        {path === "/subscriptions" && !data.counts && data.unlimitedCount !== undefined && <span className="admin-meta">Бессрочных подписок · {adminNumber(data.unlimitedCount)}</span>}{search && <span className="admin-meta">Результаты поиска</span>}</>}</div>
      <ActionRail label="Управление списком" appearance={actionCount > 1 ? "unified" : "individual"}>
        {canSearch && <IconButton icon={SearchIcon} label="Поиск записи" title="Поиск записи" type="button" aria-expanded={panel === "search"} aria-controls={panelId + "-search"} disabled={creationActive} data-selected={Boolean(search) || undefined} onClick={() => togglePanel("search")} />}
        {filters.length > 0 && <IconButton icon={FilterIcon} label={activeFilters ? "Фильтры · применены" : "Фильтры"} title={activeFilters ? "Фильтры · применены" : "Фильтры"} type="button" aria-expanded={panel === "filters"} aria-controls={panelId + "-filters"} disabled={creationActive} data-selected={activeFilters || undefined} onClick={() => togglePanel("filters")} />}
        {canRefresh && <ListRefreshButton state={query} label="Обновить список" />}
        {canExpand && <IconButton icon={ListIcon} label={allColumns ? "Краткий вид" : "Все поля"} title={allColumns ? "Краткий вид" : "Все поля"} type="button" aria-pressed={allColumns} onClick={() => setAllColumns(value => !value)} />}
        {creation && <IconButton icon={creation.icon ?? PlusIcon} label={creation.label} title={creation.label} type="button" aria-expanded={panel === "create"} aria-controls={panelId + "-create"} disabled={creationActive} onClick={() => togglePanel("create")} />}
      </ActionRail>
    </div>}
    {creation && <div id={panelId + "-create"} className="admin-list-panel admin-list-creation" hidden={panel !== "create"}>{creation.render(setCreationActive)}</div>}
    {canSearch && <div id={panelId + "-search"} className="admin-list-panel" hidden={panel !== "search"}><form className="filters admin-record-search" aria-label="Поиск записи" onSubmit={event => void find(event)}>
      <FormField label="Искать по">{control => <Select menu {...control} name="kind"><option value="ORDER">{path === "/users" ? "ID клиента" : "ID заказа"}</option>
        {path === "/users" && <option value="EMAIL">Подтверждённая почта</option>}
        {path === "/orders" && finance && <><option value="MERCHANT_REFERENCE">Идентификатор платежа у продавца</option><option value="TRANSACTION">Ключ финансовой операции</option></>}
      </Select>}</FormField><FormField label="Точное совпадение">{control => <Input {...control} name="term" placeholder={path === "/users" ? "Полный ID или адрес почты" : "Полный идентификатор"} required />}</FormField><Button type="submit" loading={finding}>Найти</Button>
      {search && <Button className="admin-search-reset" variant="secondary" onClick={() => { lookup.current?.abort(); setFinding(false); setSearch(undefined); setSearchError(null); setPanel(null); }}>Вернуться к списку</Button>}
      {searchError && <ErrorSignal presentation={searchError} />}
      <p className="admin-meta">{path === "/users" ? "Поиск по полному ID или подтверждённой почте. Частичное совпадение не используется." : "Введите точное значение выбранного идентификатора."}</p>
    </form></div>}
    {filterForm && <div className="admin-users-filter admin-list-panel" id={panelId + "-filters"} hidden={panel !== "filters"}>
      {filters.some(([field]) => params.has(field)) && <p className="admin-meta admin-filter-values">
        {filters.flatMap(([field, title, values]) => {
          const value = params.get(field);
          return value ? [<span key={field}>{title} · {values ? filterCaption(value, values, contextualCaption(path, field, value) ?? (Object.hasOwn(domainLabels, value) ? domainLabels[value] : undefined)) : value}</span>] : [];
        })}
      </p>}
      {filterForm}
    </div>}
    {sessions && !denied && <FilterSwitch label="Выбор сеансов" value={section} items={[
      {value:"all",label:"Все"},
      {value:"active",label:"Активные",count:data?.sessionCounts && adminNumber(data.sessionCounts.active)},
      {value:"history",label:"История",count:data?.sessionCounts && adminNumber(data.sessionCounts.history)},
    ]} onChange={key => { const next = new URLSearchParams(params); next.set("section", key); next.delete("cursor"); setParams(next); }}/>} 
    {path === "/subscriptions" && data?.counts && !denied && <SubscriptionTotals counts={data.counts}/>}
    {(!search || denied) && <RequestState state={query} layout="records" label="Загружаем список…" retryInToolbar={canRefresh} />}
    {data && (data.items.length > 0 || emptyConfirmed) && <section className="admin-list-results" aria-label={search ? "Результаты поиска" : listTitle ?? listTitles[path] ?? "Список"}>
      {actionCount === 0 ? <DataListHeader title={search ? "Результаты поиска" : listTitle ?? listTitles[path] ?? "Список"} count={data.items.length} formatCount={adminNumber}/> : null}
      {staleList && <p className="mz-load-stale-list" role="status">Показаны последние доступные данные.</p>}
      {data.enabled === false && path.endsWith("/passkeys") ? <p>Просмотр ключей текущего домена недоступен.</p> :
        renderRows && data.items.length ? renderRows(data.items, !query.isError && !staleList && data.enabled !== false) : path === "/audit" && data.items.length ? <AuditEvents rows={data.items} /> :
        <Table recordCards={compactRecords} statusSource={path} rows={data.items} columns={columns} destination={destination} compactUsers={path === "/users"}
          allColumns={allColumns} priority={resolvedPriority} emptyTitle={emptyTitle ?? listEmptyTitles[path]} support={path === "/support/cases"} orderList={path === "/orders"}
          filtered={Boolean(search) || filters.some(([field]) => Boolean(params.get(field)))} paginated={!search && params.has("cursor")} emptyConfirmed={emptyConfirmed} />}
      {!staleList && actions?.(data.items)}
      {!search && <Pagination
        onFirst={params.has("cursor") ? () => { const next = new URLSearchParams(params); next.delete("cursor"); setParams(next); } : undefined}
        onNext={data.nextCursor ? () => { const next = new URLSearchParams(params); next.set("cursor", data.nextCursor!); setParams(next); } : undefined} />}
    </section>}
    {footer}
  </div>;
}
/** Server-classified login metadata only; no raw user-agent or exact address. */
export function SessionCards({ rows, action, otherAction }: { rows: Row[]; action?: (row: Row) => ReactNode; otherAction?: ReactNode }) {
  const [params] = useSearchParams();
  const historyOnly = params.get("section") === "history";
  const groups = sessionGroups(rows);
  const session = (row: Row) => {
    const client = row.client as { deviceType?: unknown; browser?: unknown; os?: unknown } | null | undefined;
    const network = row.network as { prefix?: unknown; source?: unknown } | null | undefined;
    const identity = sessionRecordIdentity(client);
    const state = row.state === "ACTIVE" ? "ACTIVE" : row.state === "EXPIRED" ? "EXPIRED" : row.state === "REVOKED" ? "REVOKED" : "UNKNOWN";
    const current = row.current === true && state === "ACTIVE";
    const meta = [identity.title !== identity.device ? identity.device : "", current ? "" : adminTime(row.lastSeenAt, "compact")].filter(Boolean).join(" · ");
    return <SessionRecord key={row.id} identity={identity} meta={meta || undefined}
      current={current ? <StatusView presentation={lookupStatus(sessionContext, "CURRENT", "admin")} mode="compact"/> : undefined}
      status={<StatusView presentation={lookupStatus(sessionState, state, "admin")} mode="compact"/>}
      facts={[
        {key:"seen",label:"Последняя активность",value:adminTime(row.lastSeenAt, "audit")},
        {key:"expires",label:"Истекает",value:adminTime(row.expiresAt, "audit")},
        ...(state === "ACTIVE" && typeof network?.prefix === "string" && network.prefix ? [{key:"network",label:network.source === "login" ? "Сеть при входе" : "Сеть при выдаче или обновлении сеанса",value:network.prefix}] : []),
        ...(row.loginMethod != null ? [{key:"method",label:"Способ входа",value:valueText(row.loginMethod)}] : []),
      ]}
      details={<Disclosure label="Технические сведения" icon={FileTextIcon}><Facts data={row} keys={["id", "createdAt", "revokedAt", "idleExpiresAt"].filter(key => Object.hasOwn(row, key))} /></Disclosure>}
      action={state === "ACTIVE" && !row.revokedAt ? action?.(row) : undefined}/>;
  };
  const list = (items: Row[], label: string) => <RecordList label={label} className="mz-session-list">{items.map(session)}</RecordList>;
  return <div className="admin-session-groups">
    {groups.current.length > 0 && <section aria-label="Текущий сеанс"><h3 className="admin-session-group-title">Текущий сеанс</h3>{list(groups.current, "Текущий сеанс")}</section>}
    {!historyOnly && <section aria-label="Другие активные сеансы"><h3 className="admin-session-group-title">{groups.current.length ? "Другие активные сеансы" : "Активные сеансы"} <DataListCount count={groups.active.length} formatCount={adminNumber}/></h3>
      {groups.active.length ? list(groups.active, "Активные сеансы") : <p className="admin-meta">На этой странице других активных сеансов нет.</p>}
    </section>}
    {!historyOnly && otherAction}
    {historyOnly ? (groups.history.length ? list(groups.history, "Завершённые сеансы") : <p>На этой странице нет завершённых сеансов.</p>) :
      groups.history.length > 0 && <Disclosure variant="row" className="admin-session-history" label="История сеансов" summaryContent={<span className="admin-session-history-copy"><strong>История сеансов</strong><small>{adminNumber(groups.history.length)} завершённых на странице</small></span>}>
      {list(groups.history, "Завершённые сеансы")}
    </Disclosure>}
    {groups.unknown.length > 0 && <section aria-label="Сеансы с неизвестным состоянием"><h3 className="admin-session-group-title">Неизвестное состояние</h3>{list(groups.unknown, "Сеансы с неизвестным состоянием")}</section>}
  </div>;
}
export const orderColumns = ["id", "orderPrice", "status", "delivery", "userId", "createdAt"];
export const jobColumns = ["status", "nextAttemptAt", "reasonCode", "attempts", "id", "revision", "leaseUntil"];
export const ticketColumns = ["subject", "status", "customer", "category", "priority", "assignee", "unread", "updatedAt", "orderId"];
export const jobFilters: Filter[] = [["status", "Статус", ["PENDING", "VERIFY_PENDING", "NEEDS_REVIEW", "RUNNING", "CONFIRMED", "RETRY_WAIT", "SUPERSEDED", "FAILED"]],
  ["userId", "ID пользователя"], ["overdue", "Просрочено", ["true"]]];
export const orderFilters: Filter[] = [["userId", "ID пользователя"], ["status", "Статус", ["PENDING", "PAID", "FULFILLED", "REFUNDED", "EXPIRED", "CANCELED"]]];
export const ticketFilters: Filter[] = [["search", "Тема или ID"], ["status", "Статус", supportStatus.options],
  ["category", "Категория", supportCategory.options], ["priority", "Приоритет", supportPriority.options],
  ["orderId", "ID заказа"], ["forUserId", "ID клиента"]];

function currencyMovement(value: string, currency: string) {
  return formatMinorAmount(value, currency) ?? `${value} ${currency} (мин. ед.)`;
}
function FinanceSummary({ rows }: { rows: Record<string, unknown>[] }) {
  const kinds = ["captured", "refunded", "chargebackDebits", "chargebackReversals", "unallocated"];
  return <div className="admin-finance">{rows.map(row => <section key={String(row.currency)}>
    <h3>{String(row.currency)}</h3><Facts data={Object.fromEntries(kinds.filter(kind => typeof row[kind] === "string")
      .map(kind => [kind, currencyMovement(String(row[kind]), String(row.currency))]))} />
  </section>)}</div>;
}

type MetricSource<T = unknown> = { state: string; observedAt: string | null; data: T | null; reasonCode?: string | null };
type DashboardData = {
  asOf: string;
  range?: { from: string; to: string };
  users?: MetricSource<Record<string, unknown>>;
  subscriptions?: MetricSource<Record<string, unknown>>;
  orders?: MetricSource<Record<string, unknown>>;
  finance?: MetricSource<Record<string, unknown>[]>;
  payments?: MetricSource<Record<string, unknown>>;
  jobs?: MetricSource<Record<string, unknown>>;
  support?: MetricSource<Record<string, unknown>>;
  panel?: MetricSource;
  worker?: MetricSource;
  alerts: { kind: string; reasonCode: string }[];
};

export function Freshness({ source }: { source: MetricSource }) {
  const code = reviewedReason(source.reasonCode);
  const state = ["FRESH", "STALE", "UNAVAILABLE"].includes(source.state) ? source.state : "unknown";
  return <div className="admin-source-freshness"><div className="mz-observation" data-observation={code === "PANEL_DISABLED" ? "disabled" : state}>
    <StatusView presentation={observationPresentation(source.state, source.reasonCode)} mode="compact" />
    {source.observedAt && adminTime(source.observedAt) !== "—" && <time dateTime={source.observedAt} className="mz-observation-time">Проверено {adminTime(source.observedAt)}</time>}
    <div className="mz-observation-detail">
    {source.reasonCode && <><p>{code ? reasonDescription(code) : "Причина не распознана"}</p>
      {code && <Disclosure variant="compact" className="admin-source-diagnostic" label="Подробности"><CodeDisplay>{code}</CodeDisplay></Disclosure>}</>}
  </div></div></div>;
}

function DashboardMetric({ title, icon, source, field, detailField, severity, zeroLabel, href, horizontal = false, livingScope }: {
  title: string; icon: IconName | ComponentType<{ size?: number }>; source?: MetricSource<Record<string, unknown>>; field: string; detailField?: string;
  severity?: "warning" | "danger"; zeroLabel?: string; href?: string; horizontal?: boolean; livingScope?: string;
}) {
  const value = source?.data?.[field];
  const fresh = source?.state === "FRESH";
  const presentation = fresh && severity && typeof value === "number" && value > 0
    ? lookupStatus(metricAttention, severity === "danger" ? "INTERVENTION" : "ATTENTION", "admin") : undefined;
  const shownValue = fresh ? valueText(value) : "—";
  const detail = !source ? <p className="admin-meta">Нет данных</p> : !fresh ? <Freshness source={source} />
    : presentation ? <StatusView presentation={presentation} mode="compact" />
    : value === 0 && zeroLabel ? <p className="admin-meta">{zeroLabel}</p> : value == null ? <p className="admin-meta">Нет данных</p> : null;
  if (href) return <div className="admin-density-task" data-horizontal={horizontal || undefined} data-positive={fresh && typeof value === "number" && value > 0 || undefined}
    data-zero={fresh && value === 0 || undefined}>
    <Link to={href} className="admin-density-task-link">
      {typeof icon === "string" ? <Icon name={icon} size={19} /> : (()=>{const Glyph=icon;return <Glyph size={19}/>;})()}<span className="admin-density-task-name">{title}</span>
      <strong className="admin-density-task-value">{shownValue}</strong>
      {horizontal && <ArrowRightIcon size={15}/>}
    </Link>
    {detail && <div className="admin-density-task-detail">{detail}</div>}
  </div>;
  return <MetricCard label={title} icon={icon} value={livingScope && fresh && metricCount(value)
    ? <LivingMetric key={livingScope} value={value} format={adminNumber} /> : shownValue}>
    {detail}
    {detailField && fresh && typeof source.data?.[detailField] === "number" &&
      <p className="admin-meta">{label(detailField)} {fieldText(detailField, source.data[detailField])}</p>}
  </MetricCard>;
}

function DashboardSource({ title, source, icon, paired = false, serviceKey }: { title: string; source?: MetricSource; icon: IconName | ComponentType<{ size?: number }>; paired?: boolean; serviceKey?: string }) {
  const data = serviceKey === undefined ? source?.data : serviceDiagnosticFacts(serviceKey, source?.data);
  const hasData = data != null && (serviceKey === undefined || Object.keys(data as Record<string, unknown>).length > 0);
  return <section className="admin-dashboard-source" data-paired={paired || undefined}>
    <h3>{typeof icon === "string" ? <Icon name={icon} size={17} /> : (()=>{const Glyph=icon;return <Glyph size={17}/>;})()}{title}</h3>
    {source ? <><Freshness source={source} />
      {hasData && (source.state !== "UNAVAILABLE" || serviceKey === "panel") && <div className="admin-density-source-data">
        {data && typeof data === "object" && !Array.isArray(data)
          ? <Facts data={data as Record<string, unknown>} fieldLabels={serviceKey === undefined ? undefined : serviceDiagnosticLabels} />
          : valueText(data)}
      </div>}
      </> : <p className="admin-meta admin-density-source-data">Нет данных</p>}
  </section>;
}

function DashboardServices({ dashboard }: { dashboard: DashboardData }) {
  const status = useAdmin<{ asOf: string; services: (MetricSource & { key: string })[] }>("/operations/status", 30_000);
  // The dashboard and service endpoints can be observed at different times.
  const sources = readDenied(status) ? [] : status.data?.services ?? [
    ...(dashboard.panel ? [{ ...dashboard.panel, key: "panel" }] : []),
    ...(dashboard.worker ? [{ ...dashboard.worker, key: "worker" }] : []),
  ];
  return <Card className="admin-density-services">
    <div className="admin-panel-title"><h2><ServerIcon size={19} />Сервисы</h2>
      <Link className="admin-inline-link" to="/operations" aria-label="Все сервисы"><ArrowRightIcon size={17}/></Link></div>
    {status.isError && <RequestState state={status} />}
    {!sources.length && !status.isError && <RequestState state={status} />}
    {sources.map(source => <DashboardSource key={source.key} title={serviceObservationTitle(source.key)} serviceKey={source.key} icon={source.key === "panel" ? ServerIcon : source.key === "worker" ? QueueIcon : ActivityIcon}
      source={status.isError && source.state === "FRESH" ? { ...source, state: "STALE" } : source} />)}
    {status.data && !status.isPending && !status.isError && !sources.length && <SemanticEmptyState kind="observation" density="compact" title="Наблюдений пока нет." />}
  </Card>;
}

function RecentUsers() {
  const users = useAdmin<Page>("/users?limit=3");
  const location = useLocation();
  return <Card className="admin-density-recent">
    <div className="admin-panel-title"><h2><UsersIcon size={19} />Последние клиенты</h2>
      <Link className="admin-inline-link" to="/users">Все клиенты <ArrowRightIcon size={15}/></Link></div>
    <RequestState state={users} layout="compact-records" label="Загружаем клиентов…" />
    {users.data && !users.isError && (users.data.items.length ? <ul className="admin-density-customers">
      {users.data.items.map(row => <li key={row.id} className="admin-density-customer">
        <Link id={"row-" + row.id} className="admin-density-customer-link" state={{ returnTo: location.pathname + location.search, focusRow: row.id }} to={`/users/${row.id}`}>
          <CustomerIdentity row={row} />
        </Link>
        <div className="admin-density-customer-status">{fieldText("status", row.status, "/users")}</div>
        <time className="admin-density-customer-time" dateTime={typeof row.createdAt === "string" ? row.createdAt : undefined}>{adminTime(row.createdAt)}</time>
      </li>)}
    </ul> : !users.isPending && <SemanticEmptyState kind="quiet" density="compact" title="Записей пока нет" />)}
  </Card>;
}

function RegistrationConversion({ data }: { data: DashboardData }) {
  const range = data.range;
  const counts = data.users?.state === "FRESH" ? data.users.data : null;
  if (!range || !counts || typeof counts.new !== "number" || typeof counts.paidInWindow !== "number") return null;
  const filters = new URLSearchParams({ registeredFrom: range.from, registeredTo: range.to });
  const converted = new URLSearchParams(filters);
  converted.set("paidInWindow", "true");
  const fraction = conversionFraction(counts.new, counts.paidInWindow);
  return <Card className="admin-density-conversion">
    <h3>Регистрация → Оплата <InfoTip label="Как считается конверсия" text="Учитываются клиенты, зарегистрированные и оплатившие в одном периоде. Зачтённая оплата учитывается один раз на клиента." /></h3>
    <div className="admin-conversion">
      <Link to={"/users?" + filters}><span>Зарегистрировались</span><strong>{counts.new}</strong>
        {fraction !== null && <svg aria-hidden="true" focusable="false" viewBox="0 0 100 4" preserveAspectRatio="none"><rect width="100" height="4" rx="2" fill="var(--mz-violet)" /></svg>}</Link>
      <Link to={"/users?" + converted}><span>Оплатили</span><strong>{counts.paidInWindow}</strong>
        {fraction !== null && <svg aria-hidden="true" focusable="false" viewBox="0 0 100 4" preserveAspectRatio="none"><rect width="100" height="4" rx="2" fill="var(--mz-line)" />{fraction > 0 && <rect width={fraction * 100} height="4" rx="2" fill="var(--mz-violet)" />}</svg>}</Link>
    </div>
  </Card>;
}

export function Dashboard() {
  const query = useAdmin<DashboardData>("/dashboard", 30_000);
  const finance = useCan("finance:read");
  const services = useCan("ops:read");
  const jobs = useCan("jobs:read");
  const canReadSupport = useCan("support:read");
  const canReadUsers = useCan("users:read");
  const data = query.data;
  const movements = finance ? data?.finance : undefined;
  const livingScope = data?.range ? JSON.stringify([data.range.from, data.range.to]) : undefined;
  return <div className="admin-dashboard">
    <PageHeader title="Админ-панель MZT" description="Управление сервисом, пользователями и подписками." />
    <RequestState state={query} layout="metrics" label="Загружаем показатели…" metricLabels={["Новые клиенты", "Активные подписки", "Зачтённые заказы", ...(finance ? ["Движения по валюте"] : [])]} />
    {data && !query.isError && <>
      <section className="admin-attention" aria-labelledby="admin-attention-title">
        <div className="admin-panel-title"><h2 id="admin-attention-title"><AlertTriangleIcon size={19} />Требуют внимания</h2>
          <time className="admin-meta" dateTime={data.asOf}>Обновлено {adminTime(data.asOf)}</time></div>
        <div className="admin-attention__cards">
          {(jobs || finance) && <Card className="admin-density-operations">
            <h3>Операционные задачи</h3>
            {jobs && <div className="admin-density-job-pair">
              <DashboardMetric href="/jobs?overdue=true" title="Задержки выдачи" icon={ClockIcon} source={data.jobs} field="overdue" severity="warning" zeroLabel="Нет просроченных задач" />
              <DashboardMetric href="/jobs?status=NEEDS_REVIEW" title="Ошибки и сверка выдачи" icon={SearchIcon} source={data.jobs} field="errors" severity="danger" zeroLabel="Нет ошибок выдачи" />
            </div>}
            {finance && <DashboardMetric href="/payments/attempts?stuck=true" horizontal title="Платежи, требующие проверки" icon={CardIcon} source={data.payments} field="stuck" severity="warning" zeroLabel="Нет платежей, требующих проверки" />}
          </Card>}
          {canReadSupport && <Card className="admin-density-support"><DashboardMetric href="/support" horizontal title="Открытые обращения" icon={TicketIcon} source={data.support} field="open" zeroLabel="Нет открытых обращений" /></Card>}
        </div>
        {data.alerts.length ? <ul className="admin-alert-list">{data.alerts.map(({ kind, reasonCode }) =>
          <li key={kind + reasonCode}><ActivityIcon size={16} />
            {kind === "panel" && services ? <Link to="/operations">{reviewedReason(reasonCode) ? reasonDescription(reasonCode) : "Требуется проверка"}</Link>
              : reviewedReason(reasonCode) ? reasonDescription(reasonCode) : "Требуется проверка"}</li>)}</ul>
          : <p className="admin-meta">Нет активных предупреждений по доступным источникам.</p>}
      </section>
      <h2>Показатели магазина</h2>
      <div className="admin-balance-kpis">
        <DashboardMetric title="Новые клиенты" icon={UsersIcon} source={data.users} field="new" detailField="total" livingScope={livingScope} />
        <DashboardMetric title="Активные подписки" icon={SubscriptionIcon} source={data.subscriptions} field="active" detailField="panelReady" livingScope={livingScope} />
        <DashboardMetric title="Зачтённые заказы" icon={ReceiptIcon} source={data.orders} field="paid" livingScope={livingScope} />
        {finance ? <MetricCard label="Движения по валюте" icon={BanknoteIcon} value={movements?.state === "FRESH" && movements.data?.length
          ? <div className="admin-currency-values">{movements.data.map(row => <p key={String(row.currency)}>
            {typeof row.captured === "string" ? currencyMovement(row.captured, String(row.currency)) : "—"}</p>)}</div> : "—"}>
          {movements ? <><p className="admin-meta">Поступления за период</p>{movements.state !== "FRESH" && <Freshness source={movements} />}</> : <p className="admin-meta">Нет данных</p>}
        </MetricCard> : null}
      </div>
      <div className="admin-balance-grid admin-balance-grid--primary">
        <div className="admin-density-work">
          <Card>
            <div className="admin-panel-title"><h2><ActivityIcon size={19} />Рабочие показатели</h2></div>
            <div className="admin-workstream">
              <DashboardSource title="Платежи" icon={CardIcon} source={data.payments} paired />
              <DashboardSource title="Выдача подписок" icon={QueueIcon} source={data.jobs} paired />
            </div>
            {movements?.data?.length && movements.state !== "UNAVAILABLE" ? <FinanceSummary rows={movements.data} /> : null}
          </Card>
          {finance && <RegistrationConversion data={data} />}
        </div>
        {services && <DashboardServices dashboard={data} />}
      </div>
      <div className="admin-balance-grid admin-balance-grid--recent">
        {canReadUsers && <RecentUsers />}
      </div>
    </>}
  </div>;
}

export function Detail({ title, path, children, hideTitle = false }: {
  title: string; path: string; children: (row: Row, refresh: () => unknown) => ReactNode; hideTitle?: boolean;
}) {
  const { id } = useParams();
  const state = useLocation().state as { returnTo?: string; focusRow?: string } | null;
  const registry = path === "/users" && (state?.returnTo === "/subscriptions" || state?.returnTo?.startsWith("/subscriptions?"));
  const fallback = registry ? "/subscriptions" : path === "/support/cases" ? "/support" : path;
  const back = state?.returnTo && (state.returnTo === fallback || state.returnTo.startsWith(fallback + "?")) ? state.returnTo : fallback;
  const query = useAdmin<Row>(path + "/" + encodeURIComponent(id ?? ""));
  return <><Breadcrumbs><Link to={back} state={{ focusRow: state?.focusRow }}><ArrowLeftIcon size={16} />К списку</Link></Breadcrumbs>
    {!hideTitle && <PageHeader title={title} />}<RequestState state={query} layout="detail" label="Загружаем сведения…" />{query.data && !query.isError && children(query.data, query.refetch)}</>;
}
export function PlanDetail({ actions, offerAction }: { actions?: (plan: Row, offers: Row[], publications: Row[], section: "publication" | "schedule" | "management", readUnavailable: boolean) => ReactNode; offerAction?: (plan: Row, offer: Row, readUnavailable: boolean) => ReactNode }) {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const cursor = params.get("cursor");
  const state = useLocation().state as { returnTo?: string; focusRow?: string } | null;
  const back = state?.returnTo && (state.returnTo === "/plans" || state.returnTo.startsWith("/plans?")) ? state.returnTo : "/plans";
  const path = "/plans/" + encodeURIComponent(id ?? "") + "/versions";
  const query = useAdmin<Page & { plan: Row; currentOffers?: Row[]; publications?: Row[] }>(path + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""));
  const data = query.data;
  const current = currentOffers(data?.currentOffers ?? []);
  return <><Breadcrumbs><Link to={back} state={{ focusRow: state?.focusRow }}><ArrowLeftIcon size={16} />К тарифам</Link></Breadcrumbs>
    <PageHeader title="Управление тарифом" description="Действующие условия, расписание и история."/><RequestState state={query} layout="detail" label="Загружаем историю предложений…" retryInToolbar={Boolean(data) && !readDenied(query)} />{data && !readDenied(query) && <>
    {query.isError && <p className="mz-load-stale-list" role="status">Показаны последние доступные данные. Новые операции недоступны до обновления.</p>}
    <section className="mz-card panel admin-plan-overview" {...geometryAttributes("cipher-duo", "panel")}>
      <div className="admin-plan-heading"><div><p className="admin-meta">Тариф</p><h2>{String(data.plan.name ?? "—")}</h2></div>
        <span className="admin-meta">{data.plan.isActive === true ? "Публикация разрешена" : "Публикация отключена"}</span></div>
      <h3>{current.length === 1 ? "Опубликованное предложение" : "Опубликованные предложения"}</h3>
      {current.length ? <ul className="admin-plan-offers">{current.map(offer => {
        const amount = typeof offer.amount === "number" || typeof offer.amount === "string" ? offer.amount : "";
        const price = typeof offer.currency === "string" ? formatMinorAmount(amount, offer.currency, "symbol") : null;
        return <li key={offer.id} className="admin-plan-offer">
          <div className="admin-plan-offer-heading"><span>{String(offer.name ?? data.plan.name ?? "—")}</span>
            {offer.catalogAvailable === true ? <StatusView presentation={lookupStatus(offerPublication, "PUBLISHED", "admin")} mode="compact"/> : <span className="admin-meta">{!data.plan.isActive ? "Тариф выключен" : offer.priceActive === false ? "Цена отключена" : "Доступность неизвестна"}</span>}</div>
          <div className="admin-plan-price"><strong>{price ?? "—"}</strong><span className="admin-meta">/ {String(offer.durationMonths ?? "—")} мес.</span></div>
          <div className="admin-plan-offer-meta"><span><MonitorIcon size={16}/> {String(offer.deviceLimit ?? "—")} устройств</span><span>Версия {String(offer.version ?? "—")}</span></div>
          {offerAction?.(data.plan, offer, query.isError)}
        </li>;
      })}</ul> : <p className="admin-meta">{data.currentOffers ? "Опубликованных предложений пока нет." : "Актуальные предложения неизвестны."}</p>}
      <p className="admin-meta">В каталоге: {data.currentOffers ? adminNumber(current.filter(row => row.catalogAvailable === true).length) : "—"}. Возможность оплаты проверяется отдельно.</p>
      {actions?.(data.plan, current, data.publications ?? [], "publication", query.isError)}
      <Disclosure label="Сведения о тарифе" icon={FileTextIcon}><Facts data={data.plan} keys={["code", "revision", "deviceLimit"]}/></Disclosure>
    </section>
    {actions?.(data.plan, current, data.publications ?? [], "schedule", query.isError)}
    <section className="admin-plan-history" aria-label="История предложений">
      <h2>История предложений</h2>
      <ReadListToolbar label="Управление историей предложений" state={query} context={<DataListCount count={data.items.length} formatCount={adminNumber}/>}
        onFirst={cursor ? () => setParams({}, { state }) : undefined}
        onNext={data.nextCursor ? () => setParams({ cursor: data.nextCursor! }, { state }) : undefined} />
      {(data.items.length > 0 || (!query.isError && !query.isPending)) && <Table recordCards rows={data.items} paginated={Boolean(cursor)} emptyConfirmed={!query.isError && !query.isPending} columns={["id", "version", "name", "amount", "deviceLimit", "durationMonths", "publishedAt", "withdrawnAt"]} />}
    </section>
    {actions?.(data.plan, current, data.publications ?? [], "management", query.isError)}
  </>}</>;
}

export function SupportDetail({ command }: { command?: (ticket: Row, refresh: () => unknown, history: ReactNode) => ReactNode }) {
  const { id } = useParams();
  const [pagination, setPagination] = useSearchParams();
  const cache = useQueryClient();
  const canReadUsers = useCan("users:read");
  const path = "/support/cases/" + encodeURIComponent(id ?? "");
  const query = useAdmin<{ case: Row; readThrough?: string; messages: Page; history: Page }>(path + "?" + pagination, 30_000);
  const through = query.data?.readThrough;
  const unread = query.data?.case.unread;
  useEffect(() => {
    if (query.isError || !through || !unread) return;
    void api(path + "/read", { method: "POST", body: { through } })
      .then(() => cache.invalidateQueries({ predicate: entry => inNotificationCenter(entry.queryKey) || String(entry.queryKey.at(-1)).startsWith("/support/cases?") ||
        entry.queryKey.at(-1) === "/support/cases" })).catch(() => {});
  }, [cache, path, through, unread, query.dataUpdatedAt, query.isError]);
  const state = useLocation().state as { returnTo?: string; focusRow?: string } | null;
  const back = state?.returnTo?.startsWith("/support?") ? state.returnTo : "/support";
  const ticket = query.data?.case;
  const customer = typeof ticket?.customer === "string" && ticket.customer.trim() ? ticket.customer : null;
  const messages = query.data?.messages.items.slice().reverse() ?? [];
  const day = (value: unknown) => adminDayKey(value) ? adminTime(value, "day") : "Дата неизвестна";
  const [copied, setCopied] = useState("");
  function changePage(key: "cursor" | "historyCursor", value?: string) {
    const next = new URLSearchParams(pagination);
    if (value) next.set(key, value);
    else next.delete(key);
    setPagination(next, { state });
  }
  return <><Breadcrumbs><Link to={back} state={{ focusRow: state?.focusRow }}><ArrowLeftIcon size={16} />К обращениям</Link></Breadcrumbs>
    <PageHeader title={String((readDenied(query) ? undefined : query.data?.case.subject) ?? "Обращение")} /><RequestState state={query} label="Загружаем обращение…" />{query.data && !query.isError && <>
    {ticket && <section className="mz-card panel admin-support-summary" {...geometryAttributes("cipher-duo", "panel")}>
      <div className="admin-support-summary-top">
        <div className="admin-support-reference"><span className="admin-meta" title={ticket.id}>№ {shortReference(ticket.id)}</span>
          <IconButton icon={CopyIcon} label="Копировать номер обращения" onClick={() => {
            void navigator.clipboard.writeText(ticket.id).then(() => setCopied(ticket.id)).catch(() => setCopied(""));
          }} />{copied === ticket.id && <span className="admin-meta" role="status">Скопировано</span>}</div>
        {typeof ticket.status === "string" && <StatusView presentation={lookupStatus(ticketStates, ticket.status, "admin")} />}
      </div>
      <div className="admin-support-client">
        <span className="admin-support-avatar" aria-hidden="true">{customer ? Array.from(customer.trim())[0]?.toLocaleUpperCase("ru-RU") : <UserIcon size={22}/>}</span>
        <div className="admin-support-client-identity"><strong>{customer ?? "Не указан"}</strong><span className="admin-meta">Клиент</span></div>
        {canReadUsers && typeof ticket.userId === "string" && <Link className="mz-navigation-link admin-support-profile" to={"/users/" + ticket.userId} aria-label="Профиль клиента">Профиль <ArrowRightIcon size={16}/></Link>}
      </div>
      <dl className="admin-support-primary">
        <div className="admin-support-chip"><dt className="mz-visually-hidden">Категория</dt><dd><TagIcon size={18}/><span>{valueText(ticket.category)}</span></dd></div>
        <div className="admin-support-chip"><dt className="mz-visually-hidden">Приоритет</dt><dd><StatusView presentation={lookupStatus(ticketPriorities, ticket.priority, "admin")} /></dd></div>
      </dl>
      <Disclosure icon={ClipboardIcon} label="Сведения и действия" className="admin-support-details">
        <dl className="admin-support-facts">
          <div><dt><UserCogIcon size={16}/>Ответственный</dt><dd>{ticket.assignee ? valueText(ticket.assignee) : "Не назначен"}</dd></div>
          <div><dt><ClockIcon size={16}/>Обновлено</dt><dd>{adminTime(ticket.updatedAt)}</dd></div>
          <div><dt><CalendarIcon size={16}/>Создано</dt><dd>{adminTime(ticket.createdAt)}</dd></div>
        </dl>
        {typeof ticket.orderId === "string" && <Link className="mz-navigation-link admin-support-order" to={"/orders/" + ticket.orderId}><span>Связанный заказ</span><span>{ticket.orderId} <ArrowRightIcon size={16}/></span></Link>}
        <div className="admin-support-identifiers"><Facts data={ticket} keys={["id", "userId"]} fieldLabels={{id:"ID обращения",userId:"ID пользователя"}}/></div>
        {Array.isArray(query.data.case.customerIdentities) && query.data.case.customerIdentities.length > 0 &&
          <div className="admin-support-identities"><p className="admin-meta">Способы входа клиента</p><ul aria-label="Способы входа клиента">{query.data.case.customerIdentities.map((item,index) => <li key={index}>{String(item)}</li>)}</ul></div>}
      </Disclosure>
    </section>}
    <section className="mz-card panel admin-support-conversation"><h2>Переписка</h2><Conversation scroll={{
      pageKey: path + ":" + (pagination.get("cursor") ?? ""), latestPage: !pagination.has("cursor"), lastMessageId: messages.at(-1)?.id,
    }}>
      {messages.map((message, index) => <Fragment key={message.id}>
        {typeof message.createdAt === "string" && (index === 0 || adminDayKey(messages[index - 1]?.createdAt) !== adminDayKey(message.createdAt)) &&
          <ConversationDay dateTime={message.createdAt} label={day(message.createdAt)} />}
        <ConversationMessage author={String(message.author)}
          sender={supportActor(message)} outgoing={message.author === "STAFF"}
          dateTime={typeof message.createdAt === "string" ? message.createdAt : undefined}
          timeLabel={adminTime(message.createdAt, "clock")} text={String(message.text)} />
      </Fragment>)}
    </Conversation>
      {(query.data.messages.nextCursor || pagination.has("cursor")) && <ActionRail label="Навигация по переписке" appearance={query.data.messages.nextCursor && pagination.has("cursor") ? "unified" : "individual"}>
        {query.data.messages.nextCursor && <Button variant={pagination.has("cursor") ? "quiet" : "secondary"} onClick={() => changePage("cursor", query.data!.messages.nextCursor!)}>Ранее</Button>}
        {pagination.has("cursor") && <Button variant={query.data.messages.nextCursor ? "quiet" : "secondary"} onClick={() => changePage("cursor")}>К новым сообщениям</Button>}
      </ActionRail>}
      {command?.(query.data.case, query.refetch, <>{query.data.history.items.length ? <Timeline appearance="activity">{query.data.history.items.map(entry =>
        <TimelineEntry key={entry.id} presentation={lookupStatus(ticketStates, entry.status, "admin")} dateTime={typeof entry.createdAt === "string" ? entry.createdAt : undefined}
          timeLabel={adminTime(entry.createdAt)}>
          <p className="admin-meta">Автор: {supportActor(entry)}</p>
          {typeof entry.reason === "string" && entry.reason.trim() && <p className="admin-meta">Причина: {entry.reason}</p>}
        </TimelineEntry>)}</Timeline> : <p className="admin-meta">Изменений статуса пока нет.</p>}
      {(pagination.has("historyCursor") || query.data.history.nextCursor) && <ActionRail label="Навигация по истории" appearance={pagination.has("historyCursor") && query.data.history.nextCursor ? "unified" : "individual"}>
        {pagination.has("historyCursor") && <Button variant={query.data.history.nextCursor ? "quiet" : "secondary"} onClick={() => changePage("historyCursor")}>Последние изменения</Button>}
        {query.data.history.nextCursor && <Button variant={pagination.has("historyCursor") ? "quiet" : "secondary"} onClick={() => changePage("historyCursor", query.data!.history.nextCursor!)}>Ранние статусы</Button>}
      </ActionRail>}
    </>)}
    </section>
  </>}</>;
}

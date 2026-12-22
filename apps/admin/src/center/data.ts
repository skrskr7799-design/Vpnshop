import { adminTime } from "../format-presentation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api, ApiError } from "../api";
import { useSession } from "../session-context";

export type Definition = {
  id: string;
  seconds: number;
  group: string;
  source: string;
  unit: string;
  dimension?: string;
};
type Config = { monitoring: boolean; smtp: boolean; panel: boolean };
export type Catalog = { config: Config; periods: number[]; definitions: Definition[] };
export type Reading = {
  id: string;
  status: keyof typeof states;
  value: number | null;
  observedAt: number | null;
  lastSuccess: number | null;
};
export type Snapshot = { values: Reading[]; at: number; config: Config };
export type Series = { points: (number | null)[]; start: number; step: number; status: Reading["status"] };
export const states = {
  available: "Есть данные",
  disabled: "Отключено",
  unavailable: "Недоступно",
  unknown: "Нет данных",
  stale: "Устарело",
  loading: "Загрузка",
};
export const views = {
  overview: "Обзор",
  runtime: "Запросы",
  background: "Задачи",
  integrations: "Интеграции",
  storage: "Хранилище",
  reliability: "Надёжность",
};
export type View = keyof typeof views;
export function useRead<T>(path: string, interval: number | false, enabled = true) {
  const session = useSession()!;
  const client = useQueryClient();
  return useQuery({
    queryKey: ["admin", "center", session.user.id, session.sessionId, path],
    gcTime: 0,
    retry: false,
    enabled,
    refetchInterval: interval,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    queryFn: async ({ signal }) => {
      try {
        return await api<T>("/operations/metrics/" + path, { signal });
      } catch (error) {
        if (!signal.aborted && error instanceof ApiError && [401, 403].includes(error.status)) {
          client.setQueryData(["admin-me"], null);
          void client.invalidateQueries({ queryKey: ["admin-me"] });
        }
        throw error;
      }
    },
  });
}
export function useVisible() {
  const [active, set] = useState(!document.hidden && navigator.onLine);
  useEffect(() => {
    const changed = () => set(!document.hidden && navigator.onLine);
    document.addEventListener("visibilitychange", changed);
    window.addEventListener("offline", changed);
    window.addEventListener("online", changed);
    return () => {
      document.removeEventListener("visibilitychange", changed);
      window.removeEventListener("offline", changed);
      window.removeEventListener("online", changed);
    };
  }, []);
  return active;
}
// Metrics carry Unix seconds, unlike Date.now(). Preserve the shared
// chronograph formatter and reject values outside its four-digit year domain.
export function formatEpoch(v: number | null | undefined, role: "audit" | "clock-seconds" = "audit") {
  if (v == null || !Number.isFinite(v) || v < 0 || v > 253402300799) return "—";
  return adminTime(new Date(v * 1000).toISOString(), role);
}
export function show(v: number | null | undefined, u = "") {
  if (v == null || !Number.isFinite(v)) return "—";
  if (u === "epoch") return formatEpoch(v);
  if (u === "flag") return v === 1 ? "Да" : "Нет";
  if (u === "ratio") return show(v * 100, "%");
  if (u === "B" || u === "B/s") {
    let i = 0;
    while (Math.abs(v) >= 1024 && i < 4) {
      v /= 1024;
      i++;
    }
    u = ["Б", "КиБ", "МиБ", "ГиБ", "ТиБ"][i] + (u === "B/s" ? "/с" : "");
  }
  if (u === "s" && v > 0 && v < 1) {
    v *= 1000;
    u = "мс";
  }
  if (u === "s" && v >= 3600) {
    v /= 3600;
    u = "ч";
  }
  const units: Record<string, string> = { count: "", s: "с", "/s": "/с", "/min": "/мин", "5min": "за 5 мин" };
  return v.toLocaleString("ru-RU", { maximumSignificantDigits: 5 }) + " " + (units[u] ?? u);
}
export const labels: Record<string, string> = {
  queue_depth: "Очередь выдачи",
  expired_leases: "Истёкшие аренды",
  postgres_connections: "Соединения PostgreSQL",
  postgres_max_connections: "Предел PostgreSQL",
  lock_waiters: "Ожидают блокировку",
  jobs_ready: "Готовы",
  jobs_delayed: "Отложены",
  jobs_running: "В работе",
  jobs_abandoned: "Без исполнителя",
  jobs_retry: "Повтор",
  jobs_review: "На проверке",
  assignments_paused: "Приостановлены",
  contact_reviews: "Проверка контактов",
  contact_review_age_unknown: "Возраст неизвестен",
  access_backlog: "Операции доступа",
  access_due: "Доступ · готовы",
  adoption_backlog: "Принятие профилей",
  adoption_due: "Принятие · готовы",
  panel_cooldowns_active: "Все панели · ограничений",
  mail_available: "Письма к отправке",
  mail_delayed: "Отложенные письма",
  mail_exhausted: "Попытки исчерпаны",
  oldest_ready_seconds: "Самая старая задача",
  worker_heartbeat_age_seconds: "Сигнал Worker",
  panel_observation_age_seconds: "Возраст наблюдения",
  wal_archive_age_seconds: "Возраст архива WAL",
  paused_age_seconds: "Пауза",
  ready_lag_seconds: "Задержка выдачи",
  drift_lag_seconds: "Сверка",
  paid_ready_lag_seconds: "Оплаченная выдача",
  contact_review_age_seconds: "Проверка контакта",
  calendar_lag_seconds: "Календарь",
  publication_lag_seconds: "Публикации",
  panel_cooldown_seconds: "Все панели · ожидание",
  mail_ready_seconds: "Старейшее письмо",
  wal_archive_failures: "Ошибки архива WAL",
  wal_bytes_total: "WAL",
  payment_backlog: "Платежи",
  unallocated_captures: "Без распределения",
  panel_drift: "Расхождения",
  campaign_recipients: "Получатели",
  campaign_pending: "Кампании · осталось",
  deadlocks_total: "Взаимоблокировки",
  database_bytes: "База данных",
  temp_bytes_total: "Временные файлы",
  discovery_lag_seconds: "Поиск",
  inventory_lag_seconds: "Инвентаризация",
  postgres_up: "PostgreSQL",
  backup_enabled: "Резервирование",
  panel_enabled: "Панель",
  disk_used_ratio: "Диск",
  backup_age_seconds: "Физическая копия",
  logical_backup_age_seconds: "Логическая копия",
  restore_verification_age_seconds: "Проверка восстановления",
  tls_public: "TLS магазина",
  tls_admin: "TLS консоли",
  worker_progress_ready: "Прогресс Worker",
  worker_listener_fallback: "Резервный опрос",
  panel_admitted: "Допуск панели",
  panel_route_current: "Маршрут подтверждён",
  panel_check_ok: "Проверка панели",
  panel_last_success_timestamp_seconds: "Последний успех",
  smtp_retries_total: "Повторы SMTP",
  smtp_sends_per_minute: "Отправки",
  smtp_retries_per_minute: "Повторы",
  database_growth_bytes_per_second: "Изменение размера",
};
for (const [id, title] of Object.entries({
  public: "Магазин",
  admin: "Админка",
  panel: "Remnawave",
  smtp: "SMTP",
})) {
  for (const [k, v] of Object.entries({
    rate: "запросы",
    events: "события",
    ok: "успех",
    auth: "авторизация",
    limited: "429",
    server: "сервер",
    transport: "сеть",
    rejected: "отклонено",
    webhook_requests_total: "webhook",
    webhook_persistence_failures_total: "ошибки записи webhook",
  }))
    labels[id + "_" + k] = title + " · " + v;
  for (const k of ["p50", "p95", "p99", "4xx", "5xx"]) labels[id + "_" + k] = title + " · " + k;
}
for (const g of ["regular", "slow", "growth"]) {
  labels[g + "_up"] = g + " · сбор";
  labels[g + "_success"] = g + " · снимок";
}
export function title(d: Definition) {
  if (d.id.startsWith("up_")) return "Сбор · " + d.source;
  if (d.group === "growth") {
    const key = d.id.slice(0, -(d.dimension!.length + 1));
    const names: Record<string, string> = {
      table_bytes: "Таблица",
      index_bytes: "Индексы",
      dead_tuples_estimate: "Оценка мёртвых строк",
      live_tuples_estimate: "Оценка живых строк",
      hot_updates_total: "HOT",
      updates_total: "Обновления",
      autovacuum_age_seconds: "Очистка",
      autoanalyze_age_seconds: "Анализ",
    };
    return d.dimension + " · " + names[key];
  }
  return labels[d.id] ?? d.source + " · " + d.dimension + " · 5xx";
}
export function view(d: Definition): View {
  if (d.group === "growth" || /^(database|temp_|wal_bytes|disk)/.test(d.id)) return "storage";
  if (/^(up_|backup|logical|restore|wal_archive|tls_|regular_|slow_|growth_|postgres_up)/.test(d.id))
    return "reliability";
  if (/^(panel_|smtp_|mail_|contact_|discovery_|inventory_)/.test(d.id)) return "integrations";
  if (/^(worker|postgres|deadlocks|lock_|public_|admin_)/.test(d.id)) return "runtime";
  return "background";
}

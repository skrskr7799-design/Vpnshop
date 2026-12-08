import { adminTime, adminDayKey } from "./format-presentation";
import { Status } from "@vpn/ui/status";
import { supportPriority } from "@vpn/ui/status/registry/support";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Dialog, Icon, IconButton, NotificationCount } from "@vpn/ui";
import { EmptyState } from "@vpn/ui/empty";
import { StructuralSkeleton } from "@vpn/ui/loading";
import { useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { api, adminError } from "./api";
import { ErrorSignal } from "@vpn/ui/error-signal";
import { unknownError, type ErrorPresentation } from "@vpn/shared/errors/core";
import { useSession } from "./session";
import { ReadListToolbar, readDenied } from "./ReadListToolbar";

type Entry = { id: string; kind: string; createdAt: string; reference: string; destination: string; priority?: string;
  observedAt?: string; freshness?: "FRESH" | "STALE"; };
type Page = { items: Entry[]; nextCursor: string | null; unreadCount: number; supportAcceptingNew: boolean };

const labels: Record<string, string> = {
  CREATED: "Новое обращение",
  CUSTOMER_REPLY: "Ответ клиента",
  REOPENED: "Обращение открыто повторно",
  CLOSED: "Клиент закрыл обращение",
  SUPPORT_EVENT: "Новое событие обращения",
  REGISTRATION_REVIEW: "Заявка на регистрацию ожидает проверки",
  PAYMENT_CASE: "Платёжная операция требует сверки",
  FULFILLMENT_REVIEW: "Задача выдачи требует проверки",
  WORKER_STALE: "Отметка фонового процесса устарела",
  WORKER_NOT_READY: "Фоновый процесс сообщил о неготовности",
};

const notificationPath = "/notifications";
export const inNotificationCenter = (key: readonly unknown[]) => key[0] === "admin" && key[3] === "notifications";

export function NotificationCenter() {
  const me = useSession();
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [issue, setIssue] = useState<ErrorPresentation | null>(null);
  const anchor = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const trigger = anchor.current;
    const button = trigger?.querySelector(".admin-notification-trigger button");
    if (!open || !trigger || !button) return;
    const placePanel = () => {
      const bounds = button.getBoundingClientRect();
      trigger.style.setProperty("--notification-top", Math.ceil(bounds.bottom + 8) + "px");
      trigger.style.setProperty("--notification-right", Math.round(document.documentElement.clientWidth - bounds.right) + "px");
    };
    placePanel();
    window.addEventListener("resize", placePanel);
    return () => window.removeEventListener("resize", placePanel);
  }, [open]);
  const cache = useQueryClient();
  const allowed = !!me?.permissions.includes("support:read");
  const scope = ["admin", me?.user.id, me?.sessionId ?? me?.security.version, "notifications"] as const;
  const latest = useQuery({ queryKey: scope, enabled: allowed, retry: false, refetchInterval: 30_000,
    queryFn: ({ signal }) => api<Page>(notificationPath, { signal }) });
  const older = useQuery({ queryKey: [...scope, cursor], enabled: allowed && open && !!cursor, retry: false,
    queryFn: ({ signal }) => api<Page>(notificationPath + "?cursor=" + encodeURIComponent(cursor ?? ""), { signal }) });
  if (!allowed || readDenied(latest) || readDenied(older)) return null;
  const page = cursor ? older : latest;
  const refreshState = { ...page, isFetching: page.isFetching || latest.isFetching, isError: page.isError || latest.isError,
    refetch: () => cursor ? Promise.all([latest.refetch(), older.refetch()]) : latest.refetch() };
  const count = latest.data?.unreadCount;
  const stale = latest.isError;
  const caption = count === undefined ? (stale ? "счётчик недоступен" : "загрузка") :
    (stale ? "данные устарели, " : "") + "непрочитанных событий: " + count;
  const today = adminDayKey(new Date().toISOString());

  async function mark(row: Entry) {
    setBusy(row.id);
    setIssue(null);
    let acknowledged = false;
    try {
      await api("/notifications/read", { method: "POST", body: { id: row.id } });
      acknowledged = true;
      await cache.invalidateQueries({ predicate: query => inNotificationCenter(query.queryKey) ||
        String(query.queryKey.at(-1)).startsWith("/support/cases") });
    } catch {
      setIssue(acknowledged ? { kind: "availability", tone: "attention", recovery: "refresh", outcome: "not-applicable",
        title: "Отметка сохранена", description: "Не удалось обновить список уведомлений. Обновите данные." }
        : { ...unknownError({ audience: "admin", intent: "mutation" }),
          description: "Обновите список уведомлений и проверьте отметку о прочтении." });
    }
    finally { setBusy(undefined); }
  }

  function close() {
    setOpen(false);
    setCursor(undefined);
    setIssue(null);
  }

  return <div className="admin-notification-center" ref={anchor}>
    <div className="admin-notification-trigger" data-stale={stale || undefined}>
      <IconButton className="mz-shell-control" icon="bell" label={"Уведомления · " + caption} aria-haspopup="dialog" aria-expanded={open}
        onClick={() => { setOpen(true); void latest.refetch(); }} />
      <NotificationCount count={stale && count === undefined ? "!" : count} className="admin-notification-badge" />
    </div>
    <Dialog open={open} title="Уведомления" className="admin-notification-panel" dismissOnBackdrop onClose={close}>
      <ReadListToolbar label="Управление уведомлениями" state={refreshState} refreshLabel="Обновить уведомления" disabled={Boolean(busy)}
        context={<span className="admin-meta" aria-live={page.isPending ? undefined : "polite"}>{caption}</span>}
        onFirst={cursor ? () => setCursor(undefined) : undefined} firstLabel="К новым"
        onNext={page.data?.nextCursor ? () => setCursor(page.data?.nextCursor ?? undefined) : undefined} nextLabel="Ранее" />
      {page.isPending && <StructuralSkeleton layout="compact-records" label="Загружаем уведомления…" />}
      {(stale || page.isError) && (page.data ? <p role="status">Показаны последние доступные данные.
        <Button variant="secondary" disabled={refreshState.isFetching || Boolean(busy)} onClick={() => void (page.isError ? page : latest).refetch()}>Повторить</Button></p>
        : <ErrorSignal presentation={adminError(page.error ?? latest.error, "read")} appearance="edge">
          <Button variant="secondary" disabled={refreshState.isFetching || Boolean(busy)} onClick={() => void (page.isError ? page : latest).refetch()}>Повторить</Button>
        </ErrorSignal>)}
      {issue && <ErrorSignal presentation={issue} appearance="edge" />}
      {page.data && !page.data.supportAcceptingNew && <p className="admin-meta">Приём новых обращений отключён. История поддержки доступна.</p>}
      {page.data && !page.isPending && !page.isError && !stale && !page.data.items.length && <EmptyState kind={cursor ? "search" : "quiet"} density="compact" title={cursor ? "На этой странице событий нет" : "Непрочитанных событий нет"} icon="bell" />}
      {[true, false].map(currentDay => {
        const rows = page.data?.items.filter(row => (today !== null && adminDayKey(row.createdAt) === today) === currentDay) ?? [];
        return rows.length > 0 && <section className="admin-notification-group" key={String(currentDay)}>
          <h3>{currentDay ? "Сегодня" : "Ранее"}</h3>
          <ul>{rows.map(row => <li key={row.id} className="mz-notification-row">
            <div className="admin-notification-item">
              <Icon name="bell" size={15} />
              <Link to={row.destination} onClick={close}>{labels[row.kind] ?? "Событие"}</Link>
              {row.priority === "URGENT" && <Status registry={supportPriority} value="URGENT" audience="admin" mode="compact" />}
              <span className="admin-meta">
                {row.reference && "№ " + row.reference + " · "}
                {row.observedAt && (row.freshness === "STALE" ? "Последняя отметка worker · " : "Отметка worker · ")}
                <time dateTime={row.observedAt ?? row.createdAt}>{adminTime(row.observedAt ?? row.createdAt, "compact")}</time>
              </span>
            </div>
            <Button variant="secondary" loading={busy === row.id} disabled={!!busy} onClick={() => void mark(row)}>
              {row.destination.startsWith("/support/") ? "Прочитать до этого события" : "Прочитать"}
            </Button>
          </li>)}</ul>
        </section>;
      })}
    </Dialog>
  </div>;
}

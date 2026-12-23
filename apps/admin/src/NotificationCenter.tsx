import { adminTime, adminDayKey, adminNumber } from "./format-presentation";
import { notificationFilters, notificationPageEvents, type NotificationFilter } from "./notification-presentation";
import { Status } from "@vpn/ui/status";
import { supportPriority } from "@vpn/ui/status/registry/support";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Card, Dialog, FormField, Select, IconButton, NotificationCount, buttonClass } from "@vpn/ui";
import { BellIcon } from "@vpn/ui/atelier";
import { EmptyState } from "@vpn/ui/empty";
import { StructuralSkeleton } from "@vpn/ui/loading";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { api, adminError } from "./api";
import { ErrorSignal } from "@vpn/ui/error-signal";
import { unknownError, type ErrorPresentation } from "@vpn/shared/errors/core";
import { useSession } from "./session-context";
import { ReadListToolbar, readDenied } from "./ReadListToolbar";
import { ContextPocket, selectedContextRows } from "@vpn/ui/context-pocket";
import "@vpn/ui/context-pocket/style.css";
import "./notification-context.css";
import { SwipeActions } from "@vpn/ui/swipe-actions";
import "@vpn/ui/swipe-actions/style.css";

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

/** Selection is local to this exact visible page; permission, membership and
 * stale-state changes remount it, and closing the native dialog disposes it. */
function NotificationRows({ rows, today, canSelect, busy, mark, close }: {
  rows: Entry[]; today: string | null; canSelect: boolean; busy?: string;
  mark: (row: Entry) => void; close: () => void;
}) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [revealed, setRevealed] = useState<string>();
  const firstChosen = useRef<HTMLInputElement>(null);
  const chosen = canSelect ? selectedContextRows(rows, selected).filter(row => row.reference) : [];
  const single = chosen.length === 1 ? chosen[0] : undefined;
  function toggle(id: string) {
    if (!canSelect || busy) return;
    setSelected(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  return <>
    <ContextPocket count={chosen.length} onClear={() => { firstChosen.current?.focus({preventScroll:true}); setSelected(new Set()); }}>
      {single && <Link className={buttonClass("secondary")} to={single.destination} onClick={close}>Открыть событие</Link>}
      <NotificationReferenceCopy key={JSON.stringify(chosen.map(row => [row.id,row.reference]))} rows={chosen} disabled={!!busy}/>
    </ContextPocket>
    {[true, false].map(currentDay => {
      const group = rows.filter(row => (today !== null && adminDayKey(row.createdAt) === today) === currentDay);
      return group.length > 0 && <section className="admin-notification-group" key={String(currentDay)}>
        <h3>{currentDay ? "Сегодня" : "Ранее"}</h3>
        <ul>{group.map(row => <li key={row.id} className="mz-notification-row">
          <SwipeActions label={(labels[row.kind] ?? "Событие") + (row.reference ? " № " + row.reference : "")} expanded={revealed===row.id} onExpandedChange={next => setRevealed(next ? row.id : undefined)} disabled={!!busy}
            action={<Button variant="secondary" loading={busy === row.id} disabled={!!busy} onClick={() => mark(row)}>
              {row.destination.startsWith("/support/") ? "Прочитать до этого события" : "Прочитать"}
            </Button>}>
          <div className="admin-notification-item">
            <BellIcon size={15} />
            <Link to={row.destination} onClick={close}>{labels[row.kind] ?? "Событие"}</Link>
            {row.priority === "URGENT" && <Status registry={supportPriority} value="URGENT" audience="admin" mode="compact" />}
            <span className="admin-meta">
              {row.reference && "№ " + row.reference + " · "}
              {row.observedAt && (row.freshness === "STALE" ? "Последняя отметка worker · " : "Отметка worker · ")}
              <time dateTime={row.observedAt ?? row.createdAt}>{adminTime(row.observedAt ?? row.createdAt, "compact")}</time>
            </span>
            {canSelect && row.reference && <label className="admin-notification-select">
              <input ref={chosen[0]?.id === row.id ? firstChosen : undefined} type="checkbox" checked={selected.has(row.id)} disabled={!!busy} onChange={() => toggle(row.id)}
                aria-label={"Выбрать событие " + (labels[row.kind] ?? "Событие") + " № " + row.reference}/>
              Выбрать
            </label>}
          </div>
          </SwipeActions>
        </li>)}</ul>
      </section>;
    })}
  </>;
}

/** Feed and stack are views of the same authorized, already received page. */
function NotificationPageView({ rows,today,canSelect,busy,mark,close }: {
  rows: Entry[]; today: string | null; canSelect: boolean; busy?: string;
  mark: (row: Entry) => void; close: () => void;
}) {
  const [filter,setFilter] = useState<NotificationFilter>("all");
  const [collapsed,setCollapsed] = useState(false);
  const contentId=useId();
  const all=notificationPageEvents(rows,"all");
  const visible=notificationPageEvents(all,filter);
  const first=visible[0];
  const controls=all.length>1 || filter!=="all" || collapsed;
  if (!all.length) return null;
  return <>
    {controls && <div className="admin-notification-feed-controls">
      <FormField label="Тип событий на странице">{control => <Select {...control} value={filter} disabled={!!busy}
        onChange={event => setFilter(event.target.value as NotificationFilter)}>
        {notificationFilters.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </Select>}</FormField>
      <p className="admin-meta" role="status">На странице: {adminNumber(visible.length)} из {adminNumber(all.length)}</p>
      {visible.length>0 && <Button variant="secondary" disabled={!!busy} aria-expanded={!collapsed} aria-controls={contentId}
        onClick={() => setCollapsed(value=>!value)}>{collapsed ? "Развернуть события" : "Свернуть события"}</Button>}
    </div>}
    <div id={contentId}>
      {!first ? <EmptyState kind="search" density="compact" title="На странице нет событий этого типа"/> :
        collapsed ? <div className="admin-notification-stack" data-depth={Math.min(3,visible.length)}>
          {visible.slice(1,3).reverse().map((row,i)=><div key={row.id} className="admin-notification-stack-layer" data-layer={visible.length>=3?2-i:1} aria-hidden="true"/>)}
          <Card className="admin-notification-stack-preview" data-depth={Math.min(3,visible.length)} aria-label="Сводка событий">
          <Button variant="secondary" className="admin-notification-stack-open" disabled={!!busy} aria-label="Развернуть стопку уведомлений" aria-expanded={false} aria-controls={contentId}
            onClick={()=>setCollapsed(false)}><strong>{labels[first.kind] ?? "Событие"}</strong></Button>
          <span className="admin-meta">{first.reference && "№ "+first.reference+" · "}
            <time dateTime={first.observedAt ?? first.createdAt}>{adminTime(first.observedAt ?? first.createdAt,"compact")}</time></span>
          {visible.length>1 && <span className="admin-meta">Ещё {adminNumber(visible.length-1)} на этой странице</span>}
        </Card></div> : <NotificationRows key={JSON.stringify([filter,visible.map(row=>[row.id,row.reference,row.destination])])}
          rows={visible} today={today} canSelect={canSelect} busy={busy} mark={mark} close={close}/>}
    </div>
  </>;
}

function NotificationReferenceCopy({ rows, disabled }: { rows: Entry[]; disabled: boolean }) {
  const [feedback, setFeedback] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText([...new Set(rows.map(row => row.reference))].join("\n"));
      setFeedback("Номера скопированы.");
    } catch { setFeedback("Не удалось скопировать номера."); }
  }
  return <><Button variant="secondary" disabled={disabled} onClick={() => void copy()}>{rows.length === 1 ? "Копировать номер" : "Копировать номера"}</Button>
    {feedback && <span role="status">{feedback}</span>}</>;
}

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
      <IconButton className="mz-shell-control" icon={BellIcon} label={"Уведомления · " + caption} aria-haspopup="dialog" aria-expanded={open}
        onClick={() => { setOpen(true); void latest.refetch(); }} />
      <NotificationCount count={stale && count === undefined ? "!" : count} className="admin-notification-badge" />
    </div>
    <Dialog open={open} title="Уведомления" className="admin-notification-panel" dismissOnBackdrop onClose={close}>
      <ReadListToolbar label="Управление уведомлениями" state={refreshState} refreshLabel="Обновить уведомления" disabled={Boolean(busy)}
        context={<span className="admin-meta" aria-live={page.isPending ? undefined : "polite"}>{caption}</span>}
        onFirst={cursor ? () => setCursor(undefined) : undefined} firstLabel="К новым"
        onNext={page.data?.nextCursor ? () => setCursor(page.data?.nextCursor ?? undefined) : undefined} nextLabel="Ранее" />
      {page.isPending && <StructuralSkeleton layout="compact-records" label="Загружаем уведомления…" />}
      {(stale || page.isError) && (page.data ? <p role="status">Показаны последние доступные данные. Обновите уведомления.</p>
        : <ErrorSignal presentation={adminError(page.error ?? latest.error, "read")} appearance="edge"/>)}
      {issue && <ErrorSignal presentation={issue} appearance="edge" />}
      {page.data && !page.data.supportAcceptingNew && <p className="admin-meta">Приём новых обращений отключён. История поддержки доступна.</p>}
      {page.data && !page.isPending && !page.isError && !stale && !page.data.items.length && <EmptyState kind={cursor ? "search" : "quiet"} density="compact" title={cursor ? "На этой странице событий нет" : "Непрочитанных событий нет"} icon={BellIcon} />}
      {page.data && <NotificationPageView key={JSON.stringify([scope,cursor,stale||page.isError])}
        rows={page.data.items} today={today} canSelect={!stale&&!page.isError} busy={busy} mark={row => void mark(row)} close={close}/>} 
    </Dialog>
  </div>;
}

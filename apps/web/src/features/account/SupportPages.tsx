import { TicketIcon, FileTextIcon, HistoryIcon, ArrowRightIcon, ArrowLeftIcon, RefreshIcon, CheckIcon, ArchiveIcon, MoreHorizontalIcon, XIcon } from "@vpn/ui/atelier";
import "./ticket-dialog.css";
import "./support-workspace.css";
import { shortReference } from "@vpn/ui/records";
import { formatInstant, instantDayKey } from "@vpn/shared/format/temporal";
import { TimelineEntry } from "@vpn/ui/events";
import { ErrorSignal } from "@vpn/ui/error-signal";
import type { ErrorPresentation } from "@vpn/shared/errors/core";
import { accountError } from "./errors";
import { Status } from "@vpn/ui/status";
import { StatusSymbol } from "@vpn/ui/status/symbols";
import { getStatus, lookupStatus } from "@vpn/ui/status/core";
import { supportStatus } from "@vpn/ui/status/registry/support";
import { useProductConfig } from "../../config";
import { ProductLinks } from "../../components/ProductLinks";
import { SupportHeader, CommandDock, Badge, Breadcrumbs, Button, ConfirmDialog, Dialog, PageHeader, Timeline, Conversation, ConversationDay, ConversationMessage, MessageComposer, ActionRail, FormField, Input, Select, Textarea, ConversationWorkspace, useCompactConversationWorkspace } from "@vpn/ui";
import type { CaseSummary, OwnerOrderSummary, Page, SupportDetail } from "@vpn/shared";
import { supportCategory } from "@vpn/shared/support";
import { useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { request } from "../../api/client";
import { date, LoadState, useOwner } from "./account";
import { PageList } from "./CommercePages";
import { supportCaption } from "./language";

const path = "/me/support/cases";
const categories: Record<CaseSummary["category"], string> = {
  PAYMENT: "Оплата", DELIVERY: "Выдача доступа", ACCESS: "Подключение", OTHER: "Другой вопрос",
  GENERAL: "Общий вопрос", SUBSCRIPTION: "Подписка", TECHNICAL: "Техническая проблема", ACCOUNT: "Аккаунт",
};

const categoryCaption = (category: string) => Object.hasOwn(categories, category) ? categories[category as CaseSummary["category"]] : "Другая категория";

const dayLabel = (value: string | undefined) => formatInstant(value, "day") ?? "Дата неизвестна";
const timeLabel = (value: string) => formatInstant(value, "clock") ?? "—";

function useSend() {
  const intent = useRef<{ fingerprint: string; key: string } | null>(null);
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ErrorPresentation | null>(null);
  async function send<T>(url: string, body: object): Promise<T | undefined> {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    const fingerprint = JSON.stringify([url, body]);
    if (intent.current?.fingerprint !== fingerprint) intent.current = { fingerprint, key: crypto.randomUUID() };
    try {
      const result = await request<T>(url, { method: "POST", body, idempotencyKey: intent.current.key });
      intent.current = null;
      return result;
    } catch (error) {
      setError(accountError(error, "support"));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return { send, pending, error };
}

export function SupportPage() {
  const navigate = useNavigate();
  const closed = useProductConfig().data?.availability.support === false;
  const [params] = useSearchParams();
  const orderId = params.get("orderId");
  const [open, setOpen] = useState(Boolean(orderId));
  const orders = useOwner<Page<OwnerOrderSummary>>(open && !closed ? "/orders?limit=25" : null);
  const { send, pending, error } = useSend();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const orderId = values.get("orderId") || undefined;
    const result = await send<{ case: CaseSummary }>(path, {
      category: supportCategory.parse(values.get("category")), subject: String(values.get("subject")).trim(), orderId, message: String(values.get("message")).trim(),
    });
    if (result) navigate(`/account/support/${result.case.id}`);
  }
  return <><PageHeader title="Поддержка" actions={!closed && <Button onClick={() => setOpen(true)}>Новое обращение</Button>} />
    {closed && <p className="mz-muted">Приём новых обращений временно прекращён. Текущие обращения доступны.</p>}
    <Dialog open={open && !closed} title="Новое обращение" busy={pending} onClose={() => setOpen(false)} className="mzt-ticket-create" focusTitle>
      <p className="mz-muted">Укажите заказ, если вопрос касается оплаты или доступа. Не отправляйте пароли, платёжные данные и ссылки для подключения.</p>
      <form className="mzt-form" onSubmit={event => void submit(event)}>
        <FormField label="Тема">{control => <Input {...control} name="subject" maxLength={120} required />}</FormField>
        <FormField label="Категория">{control => <Select {...control} name="category">{Object.entries(categories).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</Select>}</FormField>
        <FormField label="Заказ">{control => <Select {...control} name="orderId" defaultValue={orderId ?? ""}>
          <option value="">Общий вопрос</option>
          {orderId && <option value={orderId}>Заказ {shortReference(orderId)}</option>}
          {orders.data?.items.filter(order => order.id !== orderId).map(order =>
            <option key={order.id} value={order.id}>{order.snapshot.name ?? "MZT"} · {date(order.createdAt)} · {shortReference(order.id)}</option>)}
        </Select>}</FormField>
        {orders.isError && <LoadState pending={false} error={orders.error} retry={orders.refetch} />}
        <FormField label="Сообщение">{control => <Textarea {...control} name="message" rows={4} maxLength={2000} required />}</FormField>
        <div className="mzt-actions"><Button type="submit" loading={pending}>Создать обращение</Button></div>
        {error && <ErrorSignal presentation={error} />}
      </form>
    </Dialog>
    <section className="mzt-help-list"><h2 className="mzt-section-title"><TicketIcon size={19} />Мои обращения</h2>
    <PageList<CaseSummary> path={path} refetchInterval={30_000} compact empty="Обращений пока нет." emptyIcon={TicketIcon}
      emptyDescription={closed ? "Ранее созданные обращения будут отображаться здесь." : "Если потребуется помощь, создайте обращение."} render={ticket =>
      <Link className="mzt-support-row" to={`/account/support/${ticket.id}`}>
        <span className="mzt-support-row-icon"><TicketIcon size={19} /></span>
        <span className="mzt-support-row-main"><strong>{ticket.subject || categoryCaption(ticket.category)}</strong>
          <span className="mzt-support-meta"><Status registry={supportStatus} value={ticket.status} mode="compact" /><span>{categoryCaption(ticket.category)}</span></span>
          <span className="mz-muted">№ {shortReference(ticket.id)} · {date(ticket.updatedAt)}</span>
        </span>
        <span className="mzt-support-row-end">{!!ticket.unread && <span className="mzt-support-unread"><Badge tone="accent"><span className="mzt-support-unread-label">Новые события: </span>{ticket.unread}</Badge></span>}<ArrowRightIcon size={16} /></span>
      </Link>} /></section>
    <ProductLinks kind="support" />
  </>;
}

export function SupportThreadPage() {
  const { id } = useParams();
  // Key form and pagination state by case so back/forward can't submit the previous draft.
  return <SupportThread key={id} ticketPath={`${path}/${id}`} />;
}

function SupportThread({ ticketPath }: { ticketPath: string }) {
  const [cursor, setCursor] = useState<string>();
  const [historyCursor, setHistoryCursor] = useState<string>();
  const pagination = new URLSearchParams();
  if (cursor) pagination.set("cursor", cursor);
  if (historyCursor) pagination.set("historyCursor", historyCursor);
  const cache = useQueryClient();
  const query = useOwner<SupportDetail>(ticketPath + (pagination.size ? "?" + pagination : ""), 30_000);
  const through = query.data?.readThrough;
  const unread = query.data?.case.unread;
  useEffect(() => {
    if (!through || !unread) return;
    void request(`${ticketPath}/read`, { method: "POST", body: { through } })
      .then(() => cache.invalidateQueries({ predicate: entry => entry.queryKey.at(-1) === path })).catch(() => {});
  }, [cache, through, ticketPath, unread, query.dataUpdatedAt]);
  const [draft, setDraft] = useState("");
  const { send, pending, error } = useSend();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim() || pending) return;
    const result = await send(`${ticketPath}/messages`, { message: draft.trim() });
    if (result) {
      setDraft("");
      setCursor(undefined);
      setHistoryCursor(undefined);
      if (!cursor && !historyCursor) await query.refetch();
    }
  }
  const ticket = query.data?.case;
  const messages = query.data?.messages.items.slice().reverse() ?? [];
  const [confirmClose, setConfirmClose] = useState(false);
  const compact = useCompactConversationWorkspace();
  const [dockOpen, setDockOpen] = useState(false);
  const [dockId, setDockId] = useState<string | null>(null);
  const dockRegion = useId();
  const dockTrigger = useRef<HTMLButtonElement>(null);
  function closeDock(restoreFocus = true) {
    setDockOpen(false);
    setDockId(null);
    if (restoreFocus) dockTrigger.current?.focus();
  }
  function toggleDock() {
    if (dockOpen) closeDock();
    else { setDockOpen(true); setDockId(dockId ?? "status"); }
  }
  async function transition(action: "close" | "reopen") {
    const result = await send(`${ticketPath}/status`, { action });
    if (!result) return;
    setConfirmClose(false);
    if (compact) closeDock(false);
    await query.refetch();
    if (compact) dockTrigger.current?.focus();
  }
  return <>{(!compact || !ticket || query.isError) && <Breadcrumbs><Link to="/account/support"><ArrowLeftIcon size={16} />Все обращения</Link></Breadcrumbs>}{(!ticket || query.isError) && <PageHeader title="Обращение" />}
    <LoadState pending={query.isPending} error={query.error} retry={query.refetch} label="Загружаем обращение…" />
    {ticket && !query.isError && <ConversationWorkspace compact={compact} dockOpen={dockOpen} dockRegion={dockRegion} onCloseDock={() => closeDock()}
      className={compact ? "mzt-support-thread mzt-support-workspace" : "mz-card mzt-panel mzt-support-thread"} conversationClassName="mzt-support-chat"
      header={<SupportHeader compact={compact} reference={ticket.id} category={categoryCaption(ticket.category)} subject={ticket.subject || categoryCaption(ticket.category)}
        updated={date(ticket.updatedAt)} status={<Status registry={supportStatus} value={ticket.status} mode={compact ? "compact" : "semantic"} />}
        leading={<Link to="/account/support" className="mz-shell-control mz-conversation-back" aria-label="Все обращения"><ArrowLeftIcon size={20}/></Link>}
        trailing={<Button ref={dockTrigger} variant="quiet" className="mz-icon-button mz-conversation-dock-toggle" aria-label={dockOpen ? "Свернуть действия обращения" : "Действия обращения"} aria-expanded={dockOpen} aria-controls={dockRegion} onClick={toggleDock}>{dockOpen ? <XIcon size={20}/> : <MoreHorizontalIcon size={20}/>}</Button>}/>}
      conversation={<>
        {(cursor || query.data?.messages.nextCursor) && <ActionRail label="Навигация по переписке" appearance={cursor && query.data?.messages.nextCursor ? "unified" : "individual"}>
          {cursor && <Button variant={query.data?.messages.nextCursor ? "quiet" : "secondary"} onClick={() => setCursor(undefined)}>Новые сообщения</Button>}
          {query.data?.messages.nextCursor && <Button variant={cursor ? "quiet" : "secondary"} onClick={() => setCursor(query.data!.messages.nextCursor!)}>Ранние сообщения</Button>}
        </ActionRail>}
        <Conversation appearance="private" scroll={{ pageKey: ticketPath + ":" + (cursor ?? ""), latestPage: !cursor, lastMessageId: messages.at(-1)?.id, followResize: compact }}>
          {messages.map((message, index) => <Fragment key={message.id}>
            {(index === 0 || instantDayKey(messages[index - 1]?.createdAt) !== instantDayKey(message.createdAt)) &&
              <ConversationDay dateTime={message.createdAt} label={dayLabel(message.createdAt)} />}
            <ConversationMessage author={message.author} sender={message.author === "STAFF" ? "Поддержка MZT" : "Вы"}
              outgoing={message.author === "CUSTOMER"} dateTime={message.createdAt} timeLabel={timeLabel(message.createdAt)} text={message.text} />
          </Fragment>)}
        </Conversation>
        {messages.length === 0 && <p className="mz-muted">Сообщений пока нет.</p>}
      </>}
      composer={ticket.status === "CLOSED" ? <p>Обращение закрыто.</p> : ticket.status === "RESOLVED" ? <p>Поддержка отметила обращение решённым. Его можно открыть снова.</p> : <form className="mzt-form mzt-thread-form" onSubmit={event => void submit(event)}>
        <MessageComposer name="message" value={draft} onChange={setDraft} label="Сообщение" hint="Сообщение увидит поддержка MZT. Не отправляйте пароли и ссылки для подключения." sendLabel="Отправить" pending={pending} />
      </form>}
      feedback={error && !confirmClose && <ErrorSignal presentation={error} />}
      dock={<CommandDock label="Обращение" openId={dockId} onOpenChange={setDockId} items={[
        { id: "status", label: "Статус", value: supportCaption(ticket.status), icon: <StatusSymbol symbol={getStatus(supportStatus, ticket.status).symbol} size={20}/>, content: <>
          <Status registry={supportStatus} value={ticket.status} mode="detailed" />
          {ticket.status !== "CLOSED" && <ActionRail label="Действия с обращением" appearance="individual">
        {ticket.status === "RESOLVED" && <Button variant="secondary" loading={pending} onClick={() => void transition("reopen")}><RefreshIcon size={16} />Открыть снова</Button>}
        <Button variant="secondary" disabled={pending} onClick={() => setConfirmClose(true)}><CheckIcon size={16} />Закрыть обращение</Button>
      </ActionRail>}</> },
        { id: "details", label: "Сведения", value: categoryCaption(ticket.category), icon: <FileTextIcon size={28}/>, content: <>
          <p>№ {shortReference(ticket.id)}</p><p>{categoryCaption(ticket.category)}</p><p className="mz-muted">Обновлено: {date(ticket.updatedAt)}</p>
          {ticket.orderId && <Link className="mz-navigation-link" to={`/account/orders/${ticket.orderId}`}>Связанный заказ <ArrowRightIcon size={16} /></Link>}
          {compact && <ProductLinks kind="legal" />}
        </> },
        { id: "history", label: "История", icon: <HistoryIcon size={28}/>, content: <>
        {query.data?.history.items.length === 0 && <p className="mz-muted">Изменений статуса пока нет.</p>}
        <Timeline appearance="activity">{query.data?.history.items.map(entry =>
          <TimelineEntry key={entry.id} presentation={lookupStatus(supportStatus, entry.status)} dateTime={entry.createdAt} timeLabel={date(entry.createdAt)} />)}</Timeline>
        {(historyCursor || query.data?.history.nextCursor) && <ActionRail label="Навигация по истории" appearance={historyCursor && query.data?.history.nextCursor ? "unified" : "individual"}>
          {historyCursor && <Button variant={query.data?.history.nextCursor ? "quiet" : "secondary"} onClick={() => setHistoryCursor(undefined)}>Последние изменения</Button>}
          {query.data?.history.nextCursor && <Button variant={historyCursor ? "quiet" : "secondary"} onClick={() => setHistoryCursor(query.data!.history.nextCursor!)}>Ранние изменения</Button>}
        </ActionRail>}
      </> },
      ]} />}>
      <ConfirmDialog open={confirmClose} appearance="quiet" impact="ordinary" headerIcon={ArchiveIcon} headerContext={"№ " + shortReference(ticket.id)}
        title="Закрыть обращение?" confirmLabel="Закрыть" busy={pending}
        onClose={() => setConfirmClose(false)} onConfirm={() => void transition("close")}>
        <p>Обращение будет закрыто. Переписка останется в истории.</p>
        {error && <ErrorSignal presentation={error} />}
      </ConfirmDialog>
    </ConversationWorkspace>}
  </>;
}

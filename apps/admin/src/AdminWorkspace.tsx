import { pacedReadInterval, retryAfterRemaining } from "@vpn/shared/retry-after";
import { ReadListToolbar, readDenied } from "./ReadListToolbar";
import { MobileCommandDeck } from "@vpn/ui/mobile-command-deck";
import { DashboardIcon, UsersIcon, ReceiptIcon, WalletIcon, SubscriptionIcon, TagIcon, HeadsetIcon, UsersGroupIcon, ServerIcon, QueueIcon, LogListIcon, UserCogIcon, SessionIcon, SearchIcon, LogOutIcon, ClockIcon, MonitorIcon, ShieldIcon, MessageCircleIcon, HistoryIcon, ArrowRightIcon, ArrowLeftIcon, TerminalSquareIcon, UserPlusIcon, FingerprintIcon } from "@vpn/ui/atelier";
import type { ComponentType } from "react";
import "@vpn/ui/mobile-command-deck/style.css";
import { InventoryScanProgress } from "./OperationProgress";
import { OperationCenter } from "./OperationCenter";
import { OperationWatchProvider, useOperationWatch } from "./operation-watch";
import { OperationIsland } from "./OperationIsland";
import { WorkspaceOpening } from "./WorkspaceOpening";
import { productDiagnosticFacts, serviceDiagnosticFacts, serviceDiagnosticLabels, serviceObservationTitle } from "./diagnostic-presentation";
import { Identity, RecordCard, RecordFacts, RecordList, shortReference } from "@vpn/ui/records";
import "@vpn/ui/records/style.css";
import { adminTime, adminNumber, adminTimeContext } from "./format-presentation";
import { parseDisplayInstant } from "@vpn/shared/format/temporal";
import { geometryAttributes } from "@vpn/ui/geometry";
import { serviceConfiguration, secondFactorPresentation } from "./status-presentation";
import { StatusView } from "@vpn/ui/status";
import { StatusSymbol } from "@vpn/ui/status/symbols";
import { lookupStatus } from "@vpn/ui/status/core";
import { supportStatus as ticketStates, supportPriority as ticketPriorities } from "@vpn/ui/status/registry/support";
import { userStatus, staffLifecycle as staffStatus } from "@vpn/ui/status/registry/accounts";
import { staffInvitation, staffRecovery } from "@vpn/ui/status/registry/security";
import { registrationState, accountActivation } from "@vpn/ui/status/registry/activation";
import { deliveryStatus } from "@vpn/ui/status/registry/access";
import { fulfillmentJob } from "@vpn/ui/status/registry/jobs";
import { subscriptionRight } from "@vpn/ui/status/registry/subscriptions";
import { panelInventory, panelAdoption } from "@vpn/ui/status/registry/inventory";
import { adoptionPreview, canRecheckJobRevision, type AdoptionPreview } from "./operations-presentation";
import { NotificationCenter } from "./NotificationCenter";
import { StaffPasskeys, useStaffPasskeyData } from "./StaffPasskeys";
import { EmptyState as SemanticEmptyState } from "@vpn/ui/empty";
import "@vpn/ui/empty/style.css";
import { useProductBrand } from "./config";
import { ActionRail, CommandDock, SecuritySymbol, DataListCount, securityCount, SupportChoice, type CommandDockItem, Badge, BrandMark, Button, Disclosure, CodeDisplay, Dialog, EmptyState, InfoTip, Input, LabyrinthBackground, useMobileKeyboard, PageHeader, QuietSignal, ImpactPreview, SignatureScene, Tabs, Timeline, buttonClass } from "@vpn/ui";
import { supportStatus } from "@vpn/shared";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, NavLink, Navigate, Outlet, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { QuietLoad } from "@vpn/ui/loading";
import { Action } from "./commands";
import { PublicationRecoveryProvider, PublicationRecoveryNotice, recoveryScope, usePublicationRecoveryStore } from "./publication-recovery";
import { DraftNavigationProvider } from "./draft-navigation";
import { RegistrationReview, AccessActions, CustomerCredentials, Invite, OrderActions, PlanActions, PlanOfferAction, PlanCreate, Settings, StaffActions, StaffCreate, UserCreate } from "./actions";
import { api, ApiError, adminError } from "./api";
import { ErrorSignal, type ErrorSignalPresentation } from "@vpn/ui/error-signal";
import { Session, useCan, useSession, type Principal } from "./session-context";
import { AuditRecordDetail, Dashboard, Detail, Facts, jobColumns, jobFilters, List, orderColumns, orderFilters, PlanDetail,
  RequestState, SupportDetail, SupportTicketRecord, sessionQuery, SessionCards, Freshness, type Row, type Page, ticketColumns, ticketFilters, useAdmin, valueText } from "./views";

const Center=lazy(()=>import("./center/Center"));
function CenterRoute(){
  const me=useSession()!;
  return me.user.role==="OWNER"? <Suspense fallback={<QuietLoad label="Загружаем показатели…"/>}><Center key={me.sessionId??me.user.id}/></Suspense>:<Navigate to="/" replace/>;
}
const Audiences = lazy(() => import("./Audiences").then(module => ({default:module.Audiences})));

const groups: { title: string; links: [path: string, title: string, permission: string, icon: ComponentType<{ size?: number } >][] }[] = [
  { title: "Управление магазином", links: [["/", "Обзор", "dashboard:read", DashboardIcon], ["/users", "Пользователи", "users:read", UsersIcon],
    ["/orders", "Заказы", "orders:read", ReceiptIcon], ["/payments", "Финансы", "finance:read", WalletIcon],
    ["/subscriptions", "Подписки", "users:read", SubscriptionIcon], ["/plans", "Тарифы", "plans:read", TagIcon]] },
  { title: "Коммуникации", links: [["/support", "Поддержка", "support:read", HeadsetIcon], ["/segments", "Аудитории", "users:write", UsersGroupIcon]] },
  { title: "Система", links: [["/observability", "Operations Center", "owner", MonitorIcon], ["/operations", "Сервисы", "ops:read", ServerIcon], ["/jobs", "Выдача", "jobs:read", QueueIcon],
    ["/audit", "Журнал действий", "audit:read", LogListIcon], ["/staff", "Сотрудники", "staff:read", UserCogIcon], ["/security", "Сессии", "", SessionIcon]] },
];

function Guard() {
  const me = useQuery({
    queryKey: ["admin-me"], queryFn: async ({ signal }) => {
      try { return await api<Principal>("/me", { signal }); }
      catch (error) { if (error instanceof ApiError && error.status === 401) return null; throw error; }
    }, retry: false, refetchInterval: query => pacedReadInterval(30_000, query.state.error, performance.now()),
    refetchOnWindowFocus: query => retryAfterRemaining(query.state.error, performance.now()) === 0,
    refetchOnReconnect: query => retryAfterRemaining(query.state.error, performance.now()) === 0,
  });
  if (me.isPending) return <WorkspaceOpening />;
  if (me.isError) return <SignatureScene brand={<BrandMark />}>
    <div className="admin-signin"><h1>Администрирование</h1><RequestState state={me} /></div>
  </SignatureScene>;
  if (!me.data) return <Navigate to="/login" replace />;
  const scope=recoveryScope(me.data);
  return <Session.Provider value={me.data}>{scope ? <PublicationRecoveryProvider key={scope}><Shell /></PublicationRecoveryProvider> : <Shell key={me.data.user.id} />}</Session.Provider>;
}

type CustomerSearchResult = { items: { id: string; email: string | null; displayName: string | null }[]; truncated: boolean };

function CustomerSearch() {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<CustomerSearchResult>();
  const [error, setError] = useState<ErrorSignalPresentation | null>(null);
  const request = useRef<AbortController>(null);
  const input = useRef<HTMLInputElement>(null);
  const location = useLocation();
  const returnTo = location.pathname === "/users" ? "/users" + location.search : "/users";

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k" || event.repeat) return;
      if (document.querySelector("dialog[open]:not(.admin-command-palette),.mz-command-deck[data-open=true]")) return;
      event.preventDefault();
      setOpen(true);
      input.current?.focus();
    };
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  useEffect(() => () => request.current?.abort(), []);

  function close() {
    request.current?.abort();
    request.current = null;
    setOpen(false); setTerm(""); setPending(false); setResult(undefined); setError(null);
  }

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = term.trim();
    if (query.length < 2 || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true); setResult(undefined); setError(null);
    try {
      const response = await api<CustomerSearchResult>("/users/search", {
        method: "POST", body: { query }, signal: controller.signal,
      });
      if (!controller.signal.aborted) setResult(response);
    } catch (err) {
      if (!controller.signal.aborted) setError(adminError(err, "read"));
    } finally {
      if (request.current === controller) { request.current = null; setPending(false); }
    }
  }

  return <>
    <Button className="admin-search-trigger mz-shell-control" variant="secondary" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label="Поиск клиентов">
      <SearchIcon size={18} /><span className="admin-search-label">Поиск клиентов</span><kbd aria-hidden="true">Ctrl / ⌘ K</kbd>
    </Button>
    <Dialog open={open} title="Поиск клиентов" onClose={close} className="admin-command-palette">
      <div onKeyDown={event => {
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        const links = Array.from(event.currentTarget.querySelectorAll<HTMLAnchorElement>(".admin-search-results a"));
        if (!links.length) return;
        event.preventDefault();
        const at = links.indexOf(document.activeElement as HTMLAnchorElement);
        const next = event.key === "ArrowDown" ? links[at + 1] : links[at < 0 ? links.length - 1 : at - 1];
        (next ?? input.current)?.focus();
      }}>
      <form className="admin-search-form" onSubmit={event => void search(event)}>
        <label htmlFor="admin-search-query">Почта, имя, Telegram ID, заказ, платёж или UUID подписки</label>
        <Input ref={input} id="admin-search-query" value={term} onChange={event => setTerm(event.target.value)}
          autoComplete="off" maxLength={160} minLength={2} required />
        <Button type="submit" disabled={term.trim().length < 2} loading={pending}><SearchIcon size={18} />Найти</Button>
      </form>
      {error && <ErrorSignal presentation={error} />}
      {result && <div aria-live="polite">
        {!result.items.length && <p>Клиенты не найдены.</p>}
        {result.truncated && <p>Показаны первые результаты. Уточните запрос по идентификатору.</p>}
        {result.items.length > 0 && <><h3>Клиенты</h3><ul className="admin-search-results">
          {result.items.map(item => <li key={item.id}><Link to={"/users/" + item.id + (location.pathname === "/users" ? location.search : "")} state={{ returnTo }} onClick={close}>
            {item.displayName || item.email || item.id}
            {item.displayName && item.email && <small>{item.email}</small>}
          </Link></li>)}
        </ul></>}
      </div>}
      </div>
    </Dialog>
  </>;
}

function Shell() {
  const session = useSession()!;
  const recovery=usePublicationRecoveryStore();
  const brand = useProductBrand();
  const cache = useQueryClient();
  const navigate = useNavigate();
  const [hidden, hide] = useState(false);
  const [error, setError] = useState("");
  useMobileKeyboard();
  const location = useLocation();
  // A new history entry starts closed in the same render, not in a delayed
  // effect that could cancel a user's next opening after navigation.
  const [deckState, setDeckState] = useState({ key: location.key, open: false });
  if (deckState.key !== location.key) setDeckState({ key: location.key, open: false });
  const menu = deckState.key === location.key && deckState.open;
  function setMenu(open: boolean) { setDeckState({ key: location.key, open }); }
  const main = useRef<HTMLElement>(null);
  const visibleGroups = groups.map(group => ({ ...group, links: group.links.filter(([, , perm]) => perm === "owner" ? session.user.role === "OWNER" : !perm || session.permissions.includes(perm)) }));
  const visibleLinks = visibleGroups.flatMap(group => group.links);
  const deckGroups = visibleGroups.map(group => ({ title: group.title, links: group.links.map(([path, label, , icon]) => ({ path, label, icon, quickLabel: path === "/users" ? "Клиенты" : undefined })) }));
  const active = visibleLinks.find(([path]) => path !== "/" && location.pathname.startsWith(path))?.[1] ?? "Обзор";
  // Only a page transition owns main focus. Query/hash navigation (including
  // keyboard-operated tabs) keeps focus with the initiating control.
  useLayoutEffect(() => {
    main.current?.focus({ preventScroll: true });
  }, [location.pathname]);
  useEffect(() => {
    document.title = active + " — " + brand;
  }, [active, brand]);
  function navigateDeck(path: string) {
    setMenu(false);
    navigate(path);
    requestAnimationFrame(() => main.current?.focus({ preventScroll: true }));
  }
  async function logout() {
    recovery?.close();
    hide(true); setError("");
    await cache.cancelQueries({ queryKey: ["admin"] });
    cache.removeQueries({ queryKey: ["admin"] });
    try {
      await api("/auth/logout", { method: "POST" });
      cache.setQueryData(["admin-me"], null);
      navigate("/login", { replace: true });
    } catch { setError("Данные скрыты. Серверный выход пока не подтверждён."); }
  }
  const navigation = (close?: () => void) => <nav className="admin-nav" aria-label="Разделы администрирования">
    {visibleGroups.filter(group => group.links.length).map(group => <section key={group.title}>
      <p>{group.title}</p>
      {group.links.map(([path, title, , NavIcon]) => <NavLink end={path === "/"} key={path} to={path} className="mz-nav-link" onClick={close}>
        <NavIcon size={18} />{title}</NavLink>)}
    </section>)}
  </nav>;
  const timeContext = adminTimeContext(new Date().toISOString());
  const profile = <div className="admin-rail-profile"><span className="admin-rail-name" title={session.user.username ?? session.user.email ?? undefined}>{session.user.username ?? session.user.email}</span>
    <Badge tone="accent">{session.user.role}</Badge>
    <div className="admin-time-context" title="Локальное время браузера. Смещение указано на текущий момент; исторические записи учитывают часовой пояс на дату события. Фильтры с отметкой UTC принимают UTC.">
      <ClockIcon size={15}/><span>Локальное время<br/><span>{timeContext.zone}{timeContext.offset ? ` · ${timeContext.offset}` : ""}</span></span>
    </div>
    <Button variant="quiet" onClick={() => void logout()}><LogOutIcon size={16} />Выйти</Button></div>;
  return hidden ? <SignatureScene brand={<BrandMark />}>
    <div className="admin-signin"><h1>Выход из панели</h1><p role="status">{error || "Выходим…"}</p>
      {error && <Button variant="secondary" onClick={() => void logout()}>Повторить выход</Button>}</div>
  </SignatureScene> : <OperationWatchProvider key={session.sessionId ?? session.security.version}><div className="shell">
    <LabyrinthBackground scene="admin" />
    <a className="skip" href="#main" inert={menu}>Перейти к содержимому</a>
    <aside className="sidebar mz-floating-rail" inert={menu} {...geometryAttributes("cipher-duo", "panel")}><div className="admin-brand"><Link to="/" className="mz-brand-home"><BrandMark variant="wordmark" /></Link><span className="admin-product-brand">Управление</span></div>{navigation()}{profile}</aside>
    <div className="body" inert={menu}><header className="admin-topbar mz-mobile-topbar">
      <div className="admin-topbar__mobile"><Link to="/" className="mz-brand-home"><BrandMark /></Link></div>
      <span className="admin-topbar__context">{active}</span>
      <div className="admin-topbar__identity mz-mobile-tools">{session.permissions.includes("users:read") && <CustomerSearch />}<NotificationCenter /></div>
    </header>
      <main id="main" className="admin-main" ref={main} tabIndex={-1}><OperationIsland/><PublicationRecoveryNotice /><DraftNavigationProvider><Outlet /></DraftNavigationProvider></main></div>
    <MobileCommandDeck label="Разделы администрирования" context="MZT / ADMIN"
      groups={deckGroups} quickPaths={["/", "/users", "/operations"]} pathname={location.pathname}
      open={menu} onOpenChange={setMenu} onNavigate={navigateDeck}
      profile={<div className="admin-deck-profile">
        <Identity name={session.user.username ?? session.user.email} contact={session.user.role === "OWNER" ? "Владелец" : session.user.role === "ADMIN" ? "Администратор" : "Поддержка"} embedded />
        <div className="admin-time-context"><ClockIcon size={15}/><span>Локальное время<br/>{timeContext.zone}{timeContext.offset ? ` · ${timeContext.offset}` : ""}</span></div>
        <Button variant="secondary" onClick={() => void logout()}><LogOutIcon size={16}/>Выйти</Button>
      </div>}/>
  </div></OperationWatchProvider>;
}

function Permit({ permission, children }: { permission: string; children: ReactNode }) {
  return useCan(permission) ? children : <><PageHeader title="Раздел закрыт" />
    <SemanticEmptyState kind="restricted" title="Недостаточно прав"><p>У вашей роли нет разрешения.</p>
      <Link to="/" className={buttonClass("secondary")}>Вернуться к обзору</Link>
    </SemanticEmptyState></>;
}
function CustomerListNavigation() {
  return <nav className="admin-customer-list-nav" aria-label="Разделы клиентов">
    <NavLink end to="/users">Клиенты</NavLink>
    <NavLink to="/users/registrations">Ожидающие регистрации</NavLink>
  </nav>;
}
function Users() {
  const canSeeFinance = useCan("finance:read");
  const canActivate = useCan("users:write");
  const canCreate = useCan("users:create");
  const { pathname, search } = useLocation();
  const listOpen = pathname === "/users";
  const restore = useRef<{ y: number; focusId?: string }>(undefined);
  useEffect(() => {
    if (!listOpen || !restore.current) return;
    const { y, focusId } = restore.current;
    const frame = requestAnimationFrame(() => {
      window.scrollTo(0, y);
      if (focusId) document.getElementById(focusId)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [listOpen]);
  return <><div hidden={!listOpen} onClickCapture={event => {
    const link = (event.target as HTMLElement).closest<HTMLAnchorElement>("a[id^='row-']");
    if (link) restore.current = { y: window.scrollY, focusId: link.id };
  }}><List title="Пользователи" path="/users" columns={["email", "id", "status", "activation", "emailVerified", "createdAt"]}
    filters={[["status", "Статус", ["ACTIVE", "BLOCKED"]], ["activation", "Активация", ["PENDING"]], ["registeredFrom", "Начало периода регистрации (UTC)"],
      ["registeredTo", "Конец периода регистрации (UTC)"], ...(canSeeFinance ?
        [["paidInWindow", "Оплатили в периоде", ["true"]] as [string, string, string[]]] : [])]}
    destination={row => "/users/" + row.id + search}
    creation={canCreate ? { label: "Ручная регистрация", icon: UserPlusIcon, render: onActivityChange => <section className="admin-manual-registration"><h2>Ручная регистрация</h2><p className="admin-meta">Создаёт заявку, а не активный аккаунт. Клиент самостоятельно завершает регистрацию.</p><UserCreate embedded onActivityChange={onActivityChange} /></section> } : undefined}>
    {canActivate && <CustomerListNavigation />}
  </List></div><Outlet /></>;
}
const customerTabs: { value: string; label: string; icon: ComponentType<{ size?: number }>; overflow?: boolean }[] = [
  { value: "overview", label: "Обзор", icon: DashboardIcon }, { value: "subscription", label: "Подписка", icon: SubscriptionIcon },
  { value: "devices", label: "Устройства", icon: MonitorIcon }, { value: "finance", label: "Финансы", icon: WalletIcon, overflow: true },
  { value: "security", label: "Безопасность", icon: ShieldIcon }, { value: "contact", label: "Связь", icon: MessageCircleIcon, overflow: true },
  { value: "journal", label: "Журнал", icon: HistoryIcon, overflow: true },
];

function UserDetails() {
  const { id } = useParams();
  useEffect(() => { window.scrollTo(0, 0); }, [id]);
  return <Detail title="Карточка пользователя" path="/users" hideTitle>
    {row => <CustomerDetails key={row.id} row={row} />}
  </Detail>;
}

function CustomerDetails({ row }: { row: Row }) {
  const location = useLocation();
  const navigate = useNavigate();
  const canSeeSessions = useCan("users:write");
  const canSeeAudit = useCan("audit:read");
  const canSeeOrders = useCan("orders:read");
  const canSeeFinance = useCan("finance:read");
  const canSeeJobs = useCan("jobs:read");
  const canSeeSupport = useCan("support:read");
  const coverage = row.coverage as { delivery?: string; termType?: string; endsAt?: string | null; deviceLimit?: number | null } | null;
  const ends = parseDisplayInstant(coverage?.endsAt);
  const days = coverage?.termType === "UNLIMITED" || ends === null ? null : Math.max(0, Math.ceil((ends - Date.now()) / 86_400_000));
  const counts = row.counts as { orders?: number } | undefined;
  const name = String(row.mztName ?? row.displayName ?? row.email ?? "Клиент");
  const tabs = customerTabs.filter(item => item.value !== "finance" || canSeeOrders || canSeeFinance);
  const tab = tabs.find(item => "#" + item.value === location.hash)?.value ?? "overview";
  const setTab = (value: string) => navigate({ pathname: location.pathname, search: location.search, hash: value === "overview" ? "" : "#" + value },
    { replace: true, state: location.state, preventScrollReset: true });
  return <article className="admin-customer">
    <section className="mz-card customer-summary" {...geometryAttributes("cipher-duo", "panel")} aria-label="Карточка пользователя">
      <Identity appearance="signature" embedded name={typeof (row.mztName ?? row.displayName ?? row.email) === "string" ? name : null}
        heading={<PageHeader title={name} description={row.mztName && row.email ? String(row.email) : undefined} />}/>
      <div className="mz-actions">
        {typeof row.status === "string" && <span className="admin-meta">Аккаунт · <StatusView presentation={lookupStatus(userStatus, row.status, "admin")} /></span>}
        {typeof row.activation === "string" && <span className="admin-meta">Активация · <StatusView presentation={lookupStatus(accountActivation, row.activation, "admin")} /></span>}
        {typeof row.right === "string" && <span className="admin-meta">Подписка · <StatusView presentation={lookupStatus(subscriptionRight, row.right, "admin")} /></span>}
        {coverage && <span className="admin-meta">Выдача · <StatusView presentation={lookupStatus(deliveryStatus, coverage.delivery, "admin")} /></span>}
      </div>
      {coverage && <div className="customer-summary__coverage">
        {coverage.termType === "UNLIMITED" && <span><strong>∞</strong> Бессрочно</span>}
        {days !== null && <span><strong>{adminNumber(days)}</strong> дн. · до {adminTime(coverage.endsAt, "audit")}</span>}
        {coverage.deviceLimit != null && <span><MonitorIcon size={18} />Лимит устройств: {adminNumber(coverage.deviceLimit)}</span>}
      </div>}
    </section>
    <Tabs capsule label="Разделы карточки пользователя" items={tabs} value={tab} onChange={setTab}>
      {tab === "overview" && <section className="mz-card panel"><h2>Профиль</h2><Facts statusSource="/users" data={row}
        keys={["mztName", "email", "emailVerified", "createdAt", "lastSessionAt", "lastActivityAt", "id"].filter(key => Object.hasOwn(row, key))} />
        <AccessActions row={row} section="account" />
      </section>}
      {tab === "subscription" && <>
        <section className="mz-card panel"><h2>Подписка</h2><Facts statusSource="/users" data={row}
          fieldLabels={row.administrativePeriod ? { coverage: "Административное начисление" } : undefined}
          keys={["right", "coverage", "subscription", "subscriptionLinkPolicy"].filter(key => Object.hasOwn(row, key))} />
          <Link className={buttonClass("secondary")} to={`/users/${row.id}/periods`}>Периоды доступа</Link>
        </section>
        <AccessActions row={row} section="subscription" />
      </>}
      {tab === "devices" && <AccessActions row={row} section="devices" />}
      {tab === "finance" && <section className="mz-card panel"><h2>Финансы и заказы</h2>
        {canSeeOrders && typeof counts?.orders === "number" &&
          <p>Всего заказов: {valueText(counts.orders)}</p>}
        {canSeeOrders && <Link className={buttonClass("secondary")} to={`/orders?userId=${row.id}`}>Заказы клиента</Link>}
      </section>}
      {tab === "security" && <section className="mz-card panel admin-customer-security"><h2>Способы входа и сессии</h2>
        {canSeeSessions ? <>
          <CustomerCredentials row={row} />
          <section className="admin-customer-session-actions"><h3>Сеансы клиента</h3>
            <Link className={buttonClass("secondary")} to={`/users/${row.id}/sessions`}>Сессии клиента</Link>
            <Link className={buttonClass("secondary")} to={`/users/${row.id}/passkeys`}>Ключи доступа клиента</Link>
            <Action title="Завершить все сессии клиента" operation="user.sessions.revoke" permission="users:write"
              target={row.id} version={String(row.version)} context={String(row.email ?? row.id)} />
          </section>
        </> : <SemanticEmptyState kind="restricted" density="compact" title="Управление доступом и сеансами недоступно для вашей роли"/>}
      </section>}
      {tab === "contact" && <section className="mz-card panel"><h2>Обращения и сообщения</h2>
        <div className="mz-actions">
          {canSeeSupport && <Link className={buttonClass("secondary")} to={`/support?forUserId=${row.id}`}>Обращения</Link>}
          {canSeeSessions && <Link className={buttonClass("secondary")} to={`/users/${row.id}/notices`}>Сообщения</Link>}
        </div>
        <Action title="Отправить сервисное сообщение" operation="user.notice.send" permission="users:write"
          target={row.id} version={String(row.version)} context={String(row.email ?? row.id)}
          fields={[{ name: "title", label: "Тема" }, { name: "body", label: "Текст", type: "textarea" }]} />
      </section>}
      {tab === "journal" && (canSeeJobs || canSeeAudit ? <section className="mz-card panel"><h2>История операций</h2><div className="mz-actions">
        {canSeeJobs && <Link className={buttonClass("secondary")} to={`/jobs?userId=${row.id}`}>Выдача</Link>}
        {canSeeAudit && <Link className={buttonClass("secondary")} to={`/audit?entityId=${row.id}`}>Аудит</Link>}
      </div></section> : <SemanticEmptyState kind="restricted" density="compact" title="Журнал недоступен для вашей роли" />)}
    </Tabs>
  </article>;
}
function OrderDetails() {
  const finance = useCan("finance:read");
  return <Detail title="Детали заказа" path="/orders">{row => <>
    <section className="mz-card panel"><h2>Условия заказа и текущее состояние</h2>
      <Facts statusSource="/orders" data={row} keys={["id", "status", "allocated", "delivery", "revision", "snapshot", "entitlement", "owner"]} /></section>
    <section className="mz-card panel"><h2>От оплаты до подключения</h2>
      <div className="admin-trace"><Timeline>
        <li><h3>Попытки оплаты</h3><Facts statusSource="/orders" data={row} keys={["attempts"]} />
          {finance && <Link className={buttonClass("secondary")} to={"/orders/" + row.id + "/finance"}>Финансовые операции заказа <ArrowRightIcon size={16}/></Link>}</li>
        <li><h3>Распределение денег и период</h3><Facts data={row} keys={["allocation", "period"]} /></li>
        <li><h3>Задача выдачи</h3><Facts statusSource="/orders" data={row} keys={["job"]} /></li>
        <li><h3>Наблюдения панели</h3><Facts data={row} keys={["observations"]} /></li>
      </Timeline></div>
      <Link className={buttonClass("secondary")} to={"/support?orderId=" + row.id}>Обращения по заказу <ArrowRightIcon size={16}/></Link></section>
    <OrderActions row={row} />
  </>}</Detail>;
}

const movementColumns = ["amountMinor", "kind", "currency", "allocation", "providerTime", "id"];
const attemptColumns = ["status", "amount", "currency", "channel", "provider", "createdAt", "updatedAt", "nextCheckAt", "reasonCode", "expiresAt", "id"];
function FinanceNavigation() {
  return <nav className="admin-customer-list-nav" aria-label="Разделы финансов">
    <NavLink end to="/payments">Финансовые операции</NavLink>
    <NavLink end to="/payments/attempts">Попытки оплаты</NavLink>
    <NavLink to="/payments/cases">Проверка операций</NavLink>
  </nav>;
}
function OrderFinance({ id }: { id: string }) {
  const [params] = useSearchParams();
  const attempts = params.get("kind") === "attempts";
  return <List title="Финансы заказа" path={`/orders/${id}/finance`}
    columns={attempts ? attemptColumns : movementColumns}
    priority={attempts ? ["status", "amount", "updatedAt", "nextCheckAt", "id"] : ["amountMinor", "kind", "allocation", "providerTime", "id"]}
    listTitle={attempts ? "Попытки оплаты" : "Финансовые операции"}
    emptyTitle={attempts ? "Попыток оплаты пока нет" : "Финансовых операций пока нет"}
    filters={[["kind", "Тип записи", [{ value: "transactions", label: "Все денежные операции" },
      { value: "refunds", label: "Возвраты" }, { value: "disputes", label: "Споры по оплате" }, { value: "attempts", label: "Попытки оплаты" }]]]}>
    <Link className="mz-navigation-link" to={`/orders/${id}`}><ArrowLeftIcon size={16}/>К заказу</Link>
    <p className="admin-meta">Попытки оплаты не являются подтверждёнными денежными операциями.</p>
  </List>;
}
function ForId({ render }: { render: (id: string) => ReactNode }) {
  // Scoped path segments are encoded in the API paths and validated at the server.
  const { id } = useParams();
  return render(encodeURIComponent(id ?? ""));
}
// Keep operational information visible; retain every remaining DTO field in technical details.
const staffProfileFields = ["username", "displayName", "email", "enrollmentState", "activeSessions", "lastLoginAt", "temporaryUntil"];
function StaffProfile({ row }: { row: Row }) {
  const name = typeof row.username === "string" ? row.username : null;
  return <section className="mz-card panel" {...geometryAttributes("cipher-duo", "panel")}>
    <Identity appearance="signature" embedded name={name}
      heading={<PageHeader title={name ?? "Сотрудник"} description={typeof row.displayName === "string" ? row.displayName : undefined}/>}
      role={valueText(row.role)} status={<StatusView presentation={lookupStatus(staffStatus, row.status, "admin")}/>}/>
    <Facts statusSource="/staff" data={row} keys={staffProfileFields.filter(key => Object.hasOwn(row,key))} />
  </section>;
}
function StaffOnboarding({ onActivityChange }: { onActivityChange: (active: boolean) => void }) {
  const allowed = useCan("staff:write");
  const [creating, setCreating] = useState(false);
  const [inviting, setInviting] = useState(false);
  useEffect(() => { onActivityChange(creating || inviting); }, [creating, inviting, onActivityChange]);
  useEffect(() => () => onActivityChange(false), [onActivityChange]);
  if (!allowed) return null;
  return <section className="admin-manual-registration"><h2>Добавление сотрудника</h2>
    <p className="admin-meta">Создайте учётную запись с временным паролем или сформируйте приглашение.</p>
    <div className="admin-staff-onboarding"><div inert={inviting}><StaffCreate onActivityChange={setCreating} /></div><div inert={creating}><Invite onActivityChange={setInviting} /></div></div>
  </section>;
}
function PlansList() {
  const allowed = useCan("plans:write");
  return <List title="Тарифы" path="/plans" columns={["name", "deviceLimit", "isActive", "code", "revision"]}
    filters={[["active", "В продаже", ["true", "false"]]]} destination={row => "/plans/" + row.id}
    creation={allowed ? {label:"Создание тарифа", render:onActivityChange => <section className="admin-manual-registration"><h2>Создание тарифа</h2><PlanCreate embedded onActivityChange={onActivityChange}/></section>} : undefined} />;
}
function StaffNavigation() {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const archive = pathname === "/staff" && params.get("status") === "ARCHIVED";
  return <nav className="admin-customer-list-nav" aria-label="Разделы сотрудников">
    <Link to="/staff" aria-current={pathname === "/staff" && !archive ? "page" : undefined}>Сотрудники</Link>
    <Link to="/staff?status=ARCHIVED" aria-current={archive ? "page" : undefined}>Архив</Link>
    <Link to="/staff/invitations" aria-current={pathname === "/staff/invitations" ? "page" : undefined}>Приглашения</Link>
  </nav>;
}
function StaffInvitationRecords({ rows, actionsAvailable }: { rows: Row[]; actionsAvailable: boolean }) {
  const allowed = useCan("staff:write") && actionsAvailable;
  return <RecordList label="Приглашения сотрудников">{rows.map(row => <li key={row.id}>
    <RecordCard density="compact" reference="Приглашение" title={typeof row.email === "string" ? row.email : "—"}
      status={<StatusView presentation={lookupStatus(staffInvitation, row.status, "admin")} mode="compact"/>}
      body={<Facts data={row} keys={["role","expiresAt","id"]}/>}
      action={allowed && row.status === "ACTIVE" ? <Action title={"Отозвать приглашение · " + row.email} triggerLabel="Отозвать приглашение"
        operation="staff.invite.revoke" permission="staff:write" target={row.id} version={String(row.expiresAt)} context={String(row.email)}/> : undefined}/>
  </li>)}</RecordList>;
}
/** Shared presentation for staff and customer managed keys; caller owns authorization and command target. */
function ManagedKeyRecords({ rows, action }: { rows: Row[]; action?: (row: Row) => ReactNode }) {
  return <RecordList label="Ключи доступа">{rows.map(row => <li key={row.id}>
    <RecordCard density="compact" reference={<span className="admin-passkey-symbol"><SecuritySymbol kind="passkey"/>Ключ доступа</span>}
      title={typeof row.label === "string" ? row.label : "—"} body={<Facts data={row} keys={["createdAt","lastUsedAt","id"]}/>}
      action={action?.(row)}/>
  </li>)}</RecordList>;
}
function ManagedStaffKeyRecords({ rows, staff, actionsAvailable }: { rows: Row[]; staff: Row; actionsAvailable: boolean }) {
  const allowed = useCan("staff:write") && actionsAvailable;
  return <>
    <ManagedKeyRecords rows={rows} action={allowed ? row => <Action title={"Отозвать ключ · " + row.label + " · " + shortReference(row.id)} triggerLabel="Отозвать ключ"
      operation="staff.passkey.revoke" payload={{ keyId:row.id }} permission="staff:write" version={String(staff.version)}
      target={staff.id} context={String(staff.username)}/> : undefined}/>
    {allowed && rows.length > 0 && <section className="admin-list-results" aria-label="Действия со всеми ключами">
      <h2>Все ключи</h2>
      <Action title="Отозвать все ключи и завершить сеансы" operation="staff.passkeys.revoke" permission="staff:write"
        version={String(staff.version)} target={staff.id} context={String(staff.username)}/>
    </section>}
  </>;
}
function RegistrationRecords({ rows, actionsAvailable }: { rows: Row[]; actionsAvailable: boolean }) {
  const allowed = useCan("users:write") && actionsAvailable;
  return <RecordList label="Ожидающие регистрации">{rows.map(row => <li key={row.id}>
    <RecordCard density="compact" reference="Заявка на регистрацию" title={typeof row.email === "string" ? row.email : "—"}
      status={<StatusView presentation={lookupStatus(registrationState, row.state, "admin")} mode="compact"/>}
      body={<><Facts data={row} keys={["createdAt","expiresAt"]}/>
        {allowed && row.state === "AWAITING_REVIEW" && typeof row.activationPolicyVersion === "number" && row.multipleClaims !== false &&
          <p className="admin-meta">Есть несколько заявок на этот адрес. Сверьте номер выбранной заявки с клиентом.</p>}
      </>}
      action={allowed ? <ActionRail label={"Действия по заявке · " + row.email} appearance="hybrid" layout="disclosures">
        {row.state === "AWAITING_REVIEW" && <RegistrationReview row={row}/>}
        <Action title={`Отменить заявку ${row.email}`} operation="user.registration.cancel"
          permission="users:write" target={row.id} version={String(row.version)}/>
      </ActionRail> : undefined}/>
  </li>)}</RecordList>;
}
function StaffRecoveryRecords({ rows, staff, actionsAvailable }: { rows: Row[]; staff: Row; actionsAvailable: boolean }) {
  const allowed = useCan("staff:write") && actionsAvailable;
  return <RecordList label="Заявки на сброс TOTP">{rows.map(row => <li key={row.id}>
    <RecordCard density="compact" reference="Дело восстановления" title={typeof row.caseId === "string" ? row.caseId : "—"}
      status={<StatusView presentation={lookupStatus(staffRecovery, row.status, "admin")} mode="compact"/>}
      body={<Facts data={row} keys={["expiresAt","actorId","approvedBy","id"]}/>}
      action={allowed && (row.canApprove === true || row.status === "PENDING") ? <ActionRail label={"Действия по заявке · " + row.caseId} appearance="hybrid" layout="disclosures">
        {row.canApprove === true && <Action title={"Одобрить сброс TOTP · " + row.caseId} triggerLabel="Одобрить сброс TOTP"
          operation="staff.totp.approve" payload={{ requestId:row.id }} permission="staff:write" version={String(staff.version)}
          target={staff.id} context={String(staff.username)}/>}
        {row.status === "PENDING" && <Action title={"Отменить заявку · " + row.caseId} triggerLabel="Отменить заявку"
          operation="staff.totp.cancel" payload={{ requestId:row.id }} permission="staff:write" version={String(staff.version)}
          target={staff.id} context={String(staff.username)}/>}
      </ActionRail> : undefined}/>
  </li>)}</RecordList>;
}
function StaffList() {
  const allowed = useCan("staff:write");
  const [params] = useSearchParams();
  const archive = params.get("status") === "ARCHIVED";
  return <List title={archive ? "Архив сотрудников" : "Сотрудники"} path="/staff"
    listTitle={archive ? "Архив сотрудников" : "Сотрудники"} emptyTitle={archive ? "В архиве пока нет сотрудников" : undefined}
    columns={["username", "role", "status", "activeSessions", "displayName", "enrollmentState", "createdAt", "lastLoginAt"]}
    filters={[["q", "Имя пользователя"], ["role", "Роль", ["OWNER", "ADMIN", "SUPPORT"]], ["status", "Статус", ["ACTIVE", "BLOCKED", "DEACTIVATED", "ARCHIVED"]]]}
    destination={row => "/staff/" + row.id} creation={allowed ? {label:"Добавление сотрудника", icon:UserPlusIcon, render:onActivityChange => <StaffOnboarding onActivityChange={onActivityChange}/>} : undefined}>
    <StaffNavigation/>
  </List>;
}
function OwnSessions() {
  const [securityOpen, setSecurityOpen] = useState<string | null>("sessions");
  const [passwordActive, setPasswordActive] = useState(false);
  const passkeys = useStaffPasskeyData();
  const keyCount = passkeys.keys.isSuccess ? passkeys.keys.data.items.length : undefined;
  const [issue, setIssue] = useState<ErrorSignalPresentation | null>(null);
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState<{ token: string; secret: string }>();
  const [codes, setCodes] = useState<string[]>([]);
  const cache = useQueryClient();
  const me = useSession()!;
  async function change(path: string, method: "POST" | "DELETE") {
    setIssue(null); setBusy(true);
    try { await api(path, { method }); await cache.invalidateQueries(); }
    catch (error) { setIssue(adminError(error, "security")); }
    finally { setBusy(false); }
  }
  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!setup || busy) return;
    const code = new FormData(event.currentTarget).get("code");
    setIssue(null); setBusy(true);
    try {
      const result = await api<{ recoveryCodes: string[] }>("/auth/2fa/enroll/confirm",
        { method: "POST", body: { stageToken: setup.token, code } });
      setSetup(undefined); setCodes(result.recoveryCodes); await cache.invalidateQueries();
    } catch (error) { setIssue(adminError(error, "security")); }
    finally { setBusy(false); }
  }
  const policies = { required: "Обязательна", optional: "По выбору", disabled: "Отключена" };
  const [params] = useSearchParams();
  const sessionSummary = useAdmin<Page>("/auth/sessions?" + sessionQuery(params));
  const activeCount = sessionSummary.isSuccess ? sessionSummary.data.sessionCounts?.active : undefined;
  const sessionList = <List title="Сеансы" nested hideHeading path="/auth/sessions"
    columns={[]} renderRows={(rows, actionsAvailable) => <SessionCards rows={rows} action={actionsAvailable ? row =>
      <Button variant="danger" disabled={busy} onClick={() => void change("/auth/sessions/" + row.id, "DELETE")}>
        <LogOutIcon size={16}/> {row.current ? "Завершить текущую сессию" : "Завершить сеанс"}</Button> : undefined}
      otherAction={actionsAvailable ? <Button variant="danger" disabled={busy} onClick={() => void change("/auth/sessions/revoke-others", "POST")}><LogOutIcon size={16}/>Завершить остальные сессии</Button> : undefined} />} />;
  return <><PageHeader title="Безопасность и сессии"/>
    <section className="mz-card panel">
    {issue && <ErrorSignal presentation={issue} appearance="edge" />}
    <CommandDock embedded className="mz-security-dock" label="Безопасность сотрудника" openId={securityOpen} onOpenChange={setSecurityOpen} lockedOpen={setup || codes.length ? "totp" : passwordActive ? "methods" : undefined} items={[
      { id:"methods", label:"Способы входа", value:passkeys.available && keyCount !== undefined ? "Пароль · " + securityCount(keyCount, ["ключ","ключа","ключей"]) : "Пароль", icon:<SecuritySymbol kind="methods"/>, content:<section className="mz-security-content admin-sign-in-methods">
        <Action title="Изменить пароль" operation="staff.self.password.change" permission="security:self"
          target={me.user.id} version={me.security.version} after={() => window.location.reload()}
          context={me.user.username} retainWhileActive onActivityChange={setPasswordActive}
          triggerPresentation={{variant:"group",description:"Управление учётными данными"}}
          formPresentation={{
            className:"admin-self-password", confirmLabel:"Подтвердить изменение пароля",
            afterReason:() => <QuietSignal tone="attention" title="Потребуется повторный вход">Ключи доступа и второй фактор сохранятся.</QuietSignal>,
            review:facts => <>
              <RecordFacts items={[{key:"account",label:"Учётная запись",value:facts.context ?? facts.targetId},{key:"change",label:"Изменение",value:"Новый пароль"}]}/>
              <QuietSignal tone="attention" title="Потребуется повторный вход">Ключи доступа и второй фактор сохранятся.</QuietSignal>
              <Disclosure variant="compact" label="Технические сведения"><RecordFacts density="compact" items={[
                {key:"target",label:"Идентификатор",value:<CodeDisplay>{facts.targetId}</CodeDisplay>,wide:true},
                {key:"version",label:"Версия",value:facts.expectedVersion},
              ]}/></Disclosure>
            </>,
          }}
          fields={[{ name: "newPassword", type: "password", label: "Новый пароль" },
            { name: "confirmation", type: "password", label: "Повторите новый пароль" }]} />
        {passkeys.available && <Disclosure variant="group" className="admin-sign-in-keys" icon={FingerprintIcon} label="Ключи доступа"
          description={passkeys.keys.isError ? "Нет данных" : keyCount === undefined ? "Загрузка" : securityCount(keyCount, ["ключ","ключа","ключей"])}>
          <StaffPasskeys embedded/>
        </Disclosure>}
      </section> },
      { id:"totp", label:"2FA", value: me.security.policy === "disabled" ? "Отключена" : me.security.enrolled ? "Подключена" : "Не подключена", icon:<SecuritySymbol kind="2fa" state={me.security.policy === "disabled" ? "empty" : me.security.enrolled ? "connected" : me.security.policy === "required" ? "attention" : "empty"}/>, content:<section className="mz-security-content"><h2 className="mz-visually-hidden">Двухфакторная аутентификация</h2>
      <div className="admin-security-state"><p>Политика: {policies[me.security.policy]}</p>
        <StatusView presentation={secondFactorPresentation(me.security.enrolled)} /></div>
      {me.security.policy === "optional" && !setup && codes.length === 0 && (me.security.enrolled ?
        <Action title="Отключить собственную 2FA и завершить сеанс" operation="staff.self.totp.disable"
          permission="security:self" target={me.user.id} version={me.security.version}
          after={() => cache.invalidateQueries({ queryKey: ["admin-me"] })} /> :
        <Action title="Подключить 2FA" operation="staff.self.totp.enroll" permission="security:self" target={me.user.id} version={me.security.version}
          after={async result => {
            if (!result.stageToken) return;
            const response = await api<{ secret: string }>("/auth/2fa/enroll/start", { method: "POST", body: { stageToken: result.stageToken } });
            setSecurityOpen("totp");
            setSetup({ token: result.stageToken, secret: response.secret });
          }} />)}
      {setup && <form onSubmit={event => void confirm(event)}>
        <p>Добавьте ключ в приложение-аутентификатор. <CodeDisplay>{setup.secret}</CodeDisplay></p>
        <label>Код приложения<Input name="code" required autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" /></label>
        <Button type="submit" loading={busy}>Подключить</Button>
        <Button variant="secondary" onClick={() => setSetup(undefined)}>Отмена</Button>
      </form>}
      {codes.length > 0 && <><p>Сохраните резервные коды. Они показаны один раз.</p>
        <ul>{codes.map(code => <li key={code}><CodeDisplay>{code}</CodeDisplay></li>)}</ul>
        <Button onClick={() => setCodes([])}>Коды сохранены</Button></>}
    </section> },
      { id:"sessions", label:"Сеансы", value:activeCount === undefined ? undefined : securityCount(activeCount, ["активный", "активных", "активных"]), icon:<SecuritySymbol kind="sessions"/>, content:sessionList },
    ]}/>
    </section>
  </>;
}
type ServiceStatus = {
  key: string; state: "FRESH" | "STALE" | "UNAVAILABLE"; observedAt: string | null; reasonCode: string | null;
  data: Record<string, unknown> | null;
};

type OperationsStatus = { asOf: string; services: ServiceStatus[]; product?: Record<string, unknown>; panelAccessReview?: number };
const availabilityFields = [
  ["registration", "Регистрация"], ["payments", "Приём платежей"], ["support", "Поддержка"], ["maintenance", "Режим обслуживания"],
] as const;
const integrationFields = [
  ["remnawave", "Remnawave"], ["smtp", "Почтовая отправка"], ["telegram", "Telegram"], ["google", "Google"], ["platega", "Platega"],
] as const;
function ConfigurationStatus({ value, kind }: { value: unknown; kind: "feature" | "integration" | "maintenance" }) {
  return <StatusView presentation={serviceConfiguration(value, kind)} mode="detailed" />;
}
function Operations() {
  const canInvestigate = useCan("jobs:write");
  const canManageAccess = useCan("access:write");
  const service = useAdmin<OperationsStatus>("/operations/status", 30_000);
  const denied = service.error instanceof ApiError && (service.error.status === 401 || service.error.status === 403);
  const snapshot = denied ? undefined : service.data;
  const product = snapshot?.product;
  const diagnosticProduct = productDiagnosticFacts(product);
  const configuration = service.isError ? undefined : diagnosticProduct;
  return <><PageHeader title="Сервисы" description="Состояние фоновых процессов и внешних зависимостей." />
    <RequestState state={service} layout="compact-records" label="Получаем состояние сервисов…" retryInToolbar={Boolean(snapshot)} />
    {snapshot && <><OperationCenter/><ReadListToolbar label="Управление наблюдениями сервисов" state={service} context={<p className="admin-meta"><time dateTime={snapshot.asOf}>Обновлено {adminTime(snapshot.asOf)}</time>{service.isError && " · Последние известные данные"}</p>} />
      <section className="mz-card panel admin-service-section"><h2>Состояние сервисов</h2>
        <p className="admin-meta">Результаты проверок, а не настройки установки.</p>
        {!service.isError && !service.isPending && !snapshot.services.length && <SemanticEmptyState kind="observation" title="Наблюдений пока нет"><p className="admin-meta">Нет данных для оценки.</p></SemanticEmptyState>}
        <div className="admin-service-grid">{snapshot.services.map(source => { const facts = serviceDiagnosticFacts(source.key, source.data); return <section className="admin-service-item" key={source.key}>
          <div className="dashboard-source-heading"><h3>{serviceObservationTitle(source.key)}</h3></div>
          <Freshness source={service.isError && source.state === "FRESH" ? { ...source, state: "STALE" } : source} />
          {Object.keys(facts).length > 0 && <Disclosure variant="compact" className="admin-source-diagnostic" label="Данные проверки"><Facts data={facts} fieldLabels={serviceDiagnosticLabels} /></Disclosure>}
        </section>; })}</div>
        {canInvestigate && <>
          <Link className={buttonClass("secondary")} to="/operations/adoption">Принятие профилей</Link>
          <Link className={buttonClass("secondary")} to="/operations/inventory">Сверка с Remnawave</Link>
        </>}
      </section>
      {product && <section className="mz-card panel admin-service-section"><h2>Доступность магазина</h2>
        <p className="admin-meta">Фактические разрешения продукта по данным сервера. Это не результаты проверок провайдеров.</p>
        <RecordFacts density="balanced" className="admin-service-facts" items={availabilityFields.map(([key, label]) => ({
          key, label, value:<ConfigurationStatus value={configuration?.[key]} kind={key === "maintenance" ? "maintenance" : "feature"}/>
        }))}/>
      </section>}
      {product && <section className="mz-card panel admin-service-section"><h2>Конфигурация интеграций</h2>
        <p className="admin-meta">Интеграции настраиваются на VPS. Наличие конфигурации не гарантирует доступность сервиса.</p>
        <RecordFacts density="balanced" className="admin-service-facts" items={integrationFields.map(([key, label]) => ({
          key, label, value:key === "remnawave" && configuration?.[key] === "PANEL_VERIFIED"
            ? <ConfigurationStatus value={true} kind="feature"/>
            : <ConfigurationStatus value={configuration?.[key]} kind="integration"/>
        }))}/>
        {Object.keys(diagnosticProduct).length > 0 && <Disclosure variant="compact" className="admin-source-diagnostic" label="Технические сведения"><Facts data={diagnosticProduct} /></Disclosure>}
      </section>}
      {canManageAccess && typeof snapshot.panelAccessReview === "number" && <section className="mz-card panel admin-service-section">
        <h2>Управление подключениями</h2>
        <p className="admin-meta">Перевыпуск меняет ссылку доступа, отвязка освобождает зарегистрированные устройства.</p>
        <div className="admin-service-review"><span>Операции, требующие проверки</span><strong>{service.isError ? "—" : snapshot.panelAccessReview}</strong></div>
        <Link className={buttonClass("secondary")} to="/operations/panel-access">История операций подключения</Link>
      </section>}
    </>}
    <Settings integrations={configuration} />
  </>;
}

function InventoryRunRecords({ rows, actionsAvailable }: { rows: Row[]; actionsAvailable: boolean }) {
  const allowed = useCan("bindings:write") && actionsAvailable;
  return <RecordList label="История запусков сверки">{rows.map(row => {
    const apply = row.adoptionAvailable === true;
    const cancel = Number(row.adoptionQueued) > 0;
    return <li key={row.id}>
      <RecordCard density="compact" reference={row.discoveryUserId ? "Адресный поиск" : "Запуск сверки"} title={"Сверка · " + shortReference(row.id)}
        status={<StatusView presentation={lookupStatus(panelInventory, row.status, "admin")} mode="compact"/>}
        body={<>{row.discoveryUserId ? <Facts data={row} keys={["discoveryUserId","errorCode"]} fieldLabels={{discoveryUserId:"Клиент",errorCode:"Результат"}}/> : <InventoryScanProgress row={row}/>}
          <Facts data={row} keys={["matched","unbound","conflicts","adoptionQueued","createdAt"]}
            fieldLabels={{matched:"Совпадения",unbound:"Без привязки",conflicts:"Конфликты",adoptionQueued:"В очереди применения"}}/>
          <Link className={buttonClass("secondary")} to={`/operations/inventory/${row.id}`}>Посмотреть расхождения <ArrowRightIcon size={16}/></Link>
        </>}
        action={allowed && (apply || cancel) ? <ActionRail label={"Действия сверки · " + shortReference(row.id)} appearance="hybrid" layout="disclosures">
          {apply && <Action title={"Применить подтверждаемые совпадения · " + shortReference(row.id)} triggerLabel="Применить совпадения"
            operation="inventory.apply_candidates" permission="bindings:write" target={row.id} version={0}
            context="Каждый профиль проверяется отдельно. Записи с конфликтом остаются на ручной сверке."/>}
          {cancel && <Action title={"Остановить применение · " + shortReference(row.id)} triggerLabel="Остановить применение"
            operation="inventory.cancel_adoption" permission="bindings:write" target={row.id} version={0}
            context={`В очереди ${String(row.adoptionQueued)}. Уже принятые профили сохранятся.`}/>}
        </ActionRail> : undefined}
        detailsLabel="Сведения о запуске"
        details={<Facts data={row} keys={["id","offset","expectedTotal","purchasePauseUntil","errorCode","finishedAt","failures"]}
          fieldLabels={{offset:"Проверено",expectedTotal:"Ожидаемое количество",purchasePauseUntil:"Пауза покупок до",errorCode:"Код ошибки",finishedAt:"Завершён",failures:"Ошибки"}}/>}/>
    </li>;
  })}</RecordList>;
}
/** Show the server's proposed dates without inferring a change to the entitlement. */
function AdoptionImpact({ preview }: { preview: AdoptionPreview }) {
  return <section aria-label="Предварительный результат принятия">
    <h3>Предварительный результат принятия</h3>
    <p className="admin-meta">Срок на панели → предполагаемый итог. Это не подтверждение выдачи или принятия профиля.</p>
    <ImpactPreview appearance="flow" rows={[{key:"expiry",label:"Срок профиля",prior:adminTime(preview.panelExpiresAt),next:adminTime(preview.resultEndsAt),
      state:preview.panelExpiresAt === preview.resultEndsAt ? "unchanged" : "changed"}]}/>
    <Facts data={preview} keys={["paidEndsAt","localEndAt","deviceLimit"]}
      fieldLabels={{paidEndsAt:"Конец оплаченных периодов",localEndAt:"Локальный срок",deviceLimit:"Лимит устройств"}}/>
    {preview.resolvable ? <QuietSignal tone="info" title="Предварительно возможно принятие">При подтверждении локальные оплаченные периоды сохранятся. Worker повторно проверит условия.</QuietSignal> :
      <QuietSignal tone="attention" title="Принятие недоступно">Предварительный результат не разрешает подтверждение. Требуется повторная сверка.</QuietSignal>}
  </section>;
}
function InventoryFindingRecords({ rows, actionsAvailable, candidates = false }: { rows: Row[]; actionsAvailable: boolean; candidates?: boolean }) {
  const allowed = useCan("bindings:write") && actionsAvailable;
  return <RecordList label="Записи расхождений">{rows.map(row => {
    const preview = adoptionPreview(row.adoptionPreview);
    const eligible = allowed && row.adoptionAvailable === true;
    const recheck = row.code === "PANEL_CONTACT_LOCAL_SUBSCRIPTION" || Boolean(row.adoptionPreview);
    const title = recheck ? "Перепроверить конфликт" : "Принять профиль";
    const reopen = allowed && row.reopenAvailable === true;
    const summary = row.contactSummary && typeof row.contactSummary === "object" ? row.contactSummary as { expiresAt?: string; deviceLimit?: number | null; methods?: string[] } : null;
    return <li key={row.id}>
      <RecordCard density="compact" reference={candidates ? "Существующий профиль" : "Расхождение панели"} title={candidates && typeof row.customerName === "string" ? row.customerName : "Профиль · " + String(row.remoteUserId ?? "—")}
        status={row.adoptionState == null ? <span className="mz-muted">Принятие не запрошено</span> : <StatusView presentation={lookupStatus(panelAdoption,row.adoptionState,"admin")} mode="compact"/>}
        body={<><Facts data={row} keys={["code","remoteUserId","userId"]}
          fieldLabels={{code:"Вид расхождения",remoteUserId:"ID профиля панели",userId:"ID клиента"}}/>
          {summary && <RecordFacts density="compact" items={[
            { key:"matches",label:"Совпадение",value:Array.isArray(summary.methods) ? summary.methods.map(method => method === "EMAIL" ? "Email" : "Telegram").join(" · ") || "—" : "—" },
            { key:"expires",label:"Срок профиля",value:summary.expiresAt ? adminTime(summary.expiresAt) : "—" },
            { key:"limit",label:"Лимит устройств",value:summary.deviceLimit === null ? "Наследуется" : summary.deviceLimit === 0 ? "Без ограничения" : String(summary.deviceLimit ?? "—") },
          ]}/>}
          {preview && <AdoptionImpact preview={preview}/>}
          {row.adoptionPreview != null && !preview && <QuietSignal tone="attention" title="Предварительные данные недоступны">Перепроверьте конфликт перед подтверждением.</QuietSignal>}
        </>}
        action={eligible || reopen ? <ActionRail label={"Действия расхождения · " + shortReference(row.id)} appearance="hybrid" layout="disclosures">
          {eligible && <Action title={title + " · " + shortReference(row.id)} triggerLabel={title}
            operation="inventory.adopt_candidate" permission="bindings:write" target={row.id} version={0}
            context="Worker заново сверит подтверждённые контакты, профиль и уникальность. Если данные изменились, потребуется новый поиск."/>}
          {eligible && row.rejectionAvailable === true && <Action title="Отклонить кандидат" operation="inventory.reject_candidate"
            permission="bindings:write" target={row.id} version={0}
            context="Совпадение останется в истории и продолжит блокировать создание дубликата."/>}
          {reopen && <Action title="Пересмотреть отклонение" operation="inventory.reopen_candidate"
            permission="bindings:write" target={row.id} version={0}
            context="Будет поставлен новый адресный поиск; автоматический режим может принять новое подтверждённое совпадение."/>}
          {eligible && preview?.resolvable === true && <Action key={preview.approval} title="Подтвердить принятие с сохранением прав"
            operation="inventory.adopt_candidate" permission="bindings:write" target={row.id} version={0} payload={{ approval: preview.approval }}
            context="Локальные оплаченные периоды сохранятся. При необходимости срок профиля будет увеличен."
            formPresentation={{className:"admin-adoption-confirmation",review:({targetId,expectedVersion,reason}) => <>
              <Facts data={{id:targetId,version:expectedVersion,...(reason && {reason})}} fieldLabels={{id:"ID расхождения"}}/>
              <AdoptionImpact preview={preview}/>
            </>}}/>}
        </ActionRail> : undefined}
        detailsLabel="Сведения о расхождении"
        details={<Facts data={row} keys={["id","adoptionCode","createdAt"]}
          fieldLabels={{adoptionCode:"Результат проверки"}}/>}/>
    </li>;
  })}</RecordList>;
}
function AdoptionQueue() {
  const [state, setState] = useState("pending");
  const [, setParams] = useSearchParams();
  return <><PageHeader title="Принятие профилей" description="Найденные существующие подписки, решения и конфликты." />
    <Tabs label="Состояние принятия" items={[
      {value:"pending",label:"Ожидают"}, {value:"conflicts",label:"Конфликты"},
      {value:"adopted",label:"Принятые"}, {value:"rejected",label:"Отклонённые"},
    ]} value={state} onChange={next => { setState(next); setParams({}); }}>
      <List key={state} title="Кандидаты" path={"/operations/adoption/" + state} nested hideHeading polling={5_000}
        listTitle="Профили" emptyTitle="Нет записей в этой категории" columns={[]}
        renderRows={(rows, actionsAvailable) => <InventoryFindingRecords rows={rows} actionsAvailable={actionsAvailable} candidates/>}/>
    </Tabs>
    <Link className="mz-navigation-link" to="/operations/inventory">История сверок <ArrowRightIcon size={16}/></Link>
  </>;
}
function Inventory() {
  const watch = useOperationWatch();
  const state = useAdmin<{ items: import("./views").Row[]; configured: boolean; discovery?: boolean; pageSize: number; cadenceSeconds: number }>("/operations/inventory", watch.ownsPolling && watch.target?.kind === "inventory" ? undefined : 5_000);
  const health = useAdmin<OperationsStatus>("/operations/status", 30_000);
  const panelHealth = health.data?.services.find(source => source.key === "panel");
  const canStart = Boolean(state.data?.configured && !state.isError && !health.isError && panelHealth?.state === "FRESH" && panelHealth.reasonCode !== "PANEL_DISABLED");
  const current = readDenied(state) ? undefined : state.data?.items.find(row => !row.discoveryUserId && ["QUEUED", "RUNNING"].includes(String(row.status)));
  return <><PageHeader title="Сверка с Remnawave" description="Чтение профилей и поиск расхождений в привязках. Применение изменений выполняется отдельно." />
    <Link className={buttonClass("secondary")} to="/operations/adoption">Принятие профилей</Link>
    <RequestState state={state} label="Получаем состояние сверки…" />
    {state.data && !readDenied(state) && <section className="mz-card panel">
      {state.isError && <p className="mz-load-stale-list" role="status">Показано последнее доступное состояние сверки. Обновите данные перед новой операцией.</p>}
      <div className="admin-panel-title"><h2>Текущий процесс</h2>
        <InfoTip label="Как считаются расхождения" text="Сверка сравнивает полученную страницу профилей с локальными привязками. Подтверждение контактов и конфликтов выполняется отдельно." />
      </div>
      <p className="admin-meta">До {state.data.pageSize} записей на запрос с паузой от {state.data.cadenceSeconds} с.</p>
      {current && <div className="admin-inventory-progress">
        <InventoryScanProgress row={current} showStatus/>
        <Facts data={current} keys={["matched", "unbound", "conflicts", "purchasePauseUntil"]} />
        <Link className={buttonClass("secondary")} to={`/operations/inventory/${current.id}`}>Посмотреть расхождения <ArrowRightIcon size={16}/></Link>
      </div>}
      {!state.data.configured ? <p className="admin-meta">Сверка не настроена. Подключите чтение профилей в конфигурации VPS. История остаётся доступна.</p> :
        !canStart && <p className="admin-meta">Новый запуск недоступен до успешной проверки Remnawave. История остаётся доступна.</p>}
      {canStart && state.data.discovery && <Action title="Найти профиль клиента" operation="inventory.start" target="panel" version={0}
        permission="jobs:write" fields={[{ name: "userId", label: "Идентификатор клиента VPNShop" }]} />}
      {canStart && !current && <Action title="Начать предварительную сверку" operation="inventory.start" target="panel" version={0} permission="jobs:write"
        fields={[{ name: "pauseNewPurchases", label: "Приостановить новые покупки и изменения подключения до 15 минут", type: "checkbox" }]} />}
      {current && <Action readUnavailable={state.isError} title="Остановить сверку" operation="inventory.cancel" target={current.id} version={0} permission="jobs:write" />}
    </section>}
    <List title="История сверок" path="/operations/inventory" nested polling={5_000} listTitle="Запуски сверки" emptyTitle="Сверок пока нет" columns={[]}
      renderRows={(rows, actionsAvailable) => <InventoryRunRecords rows={rows} actionsAvailable={actionsAvailable}/>}/>
  </>;
}

export default function AdminWorkspace() {
  return <Routes>
    <Route element={<Guard />}>
      <Route index element={<Dashboard />} />
      <Route path="users" element={<Users />}>
        <Route path=":id" element={<UserDetails />} />
      </Route>
      <Route path="users/registrations" element={<Permit permission="users:write">
        <List title="Ожидающие регистрации" path="/users/registrations" columns={["email", "state", "createdAt", "expiresAt"]}
          renderRows={(rows, actionsAvailable) => <RegistrationRecords rows={rows} actionsAvailable={actionsAvailable}/>}>
          <CustomerListNavigation />
          <p className="admin-meta">Заявки ещё не являются активными аккаунтами.</p>
          <p>Проверьте личность клиента по доверенному каналу. Для подтверждения по номеру сверьте его с формой регистрации клиента. Не запрашивайте пароль.</p>
        </List>
      </Permit>} />
      <Route path="users/:id/periods" element={<ForId render={id => <List title="Периоды доступа" path={`/users/${id}/periods`}
        columns={["orderId", "adminCommandId", "serial", "termType", "startAt", "endAt", "effectiveEndAt", "deviceLimit", "adjustment"]} />} />} />
      <Route path="users/:id/notices" element={<Permit permission="users:write"><ForId render={id =>
        <List title="Сервисные сообщения клиента" path={`/users/${id}/notices`}
          columns={["title", "body", "createdAt", "readAt"]}>
          <Link className="mz-navigation-link" to={`/users/${id}`}><ArrowLeftIcon size={16}/>К карточке клиента</Link>
        </List>} /></Permit>} />
      <Route path="users/:id/sessions" element={<Permit permission="users:write">
        <Detail title="Сессии клиента" path="/users">{user => <List title="Сеансы" nested path={`/users/${user.id}/sessions`}
          columns={[]} listTitle="Сеансы клиента" emptyTitle="Сеансов пока нет" renderRows={(rows, actionsAvailable) => <SessionCards rows={rows} action={actionsAvailable ? row =>
            <Action title={"Завершить сеанс · " + shortReference(row.id)} operation="user.session.revoke" permission="users:write"
              target={user.id} version={String(user.version)} payload={{ sessionId: row.id }} /> : undefined} />}>
          <Link className="mz-navigation-link" to={`/users/${user.id}`}><ArrowLeftIcon size={16}/>К карточке клиента</Link>
        </List>}</Detail></Permit>} />
      <Route path="users/:id/passkeys" element={<Permit permission="users:write">
        <Detail title="Ключи доступа клиента" path="/users">{user => <List title="Ключи текущего домена" nested path={`/users/${user.id}/passkeys`}
          columns={["label","createdAt","lastUsedAt","id"]} emptyTitle="Ключей текущего домена пока нет"
          renderRows={(rows, actionsAvailable) => <ManagedKeyRecords rows={rows} action={actionsAvailable ? row =>
            <Action title={"Отозвать ключ · " + row.label + " · " + shortReference(row.id)} triggerLabel="Отозвать ключ"
              operation="user.passkey.revoke" payload={{ keyId:row.id }} permission="users:write" version={String(user.version)}
              target={user.id} context={String(user.email ?? user.id)}/> : undefined}/>}
          actions={() => <section className="admin-list-results" aria-label="Действия со всеми ключами">
            <h2>Все ключи</h2>
            <Action title="Отозвать все ключи клиента" operation="user.passkeys.revoke" permission="users:write"
              version={String(user.version)} target={user.id} context="Включая ключи прежних доменов. Все сеансы клиента завершатся."/>
          </section>}>
          <p>Отзыв любого ключа завершит все сеансы клиента. Массовый отзыв включает ключи прежних доменов.</p>
          <Link className="mz-navigation-link" to={`/users/${user.id}`}><ArrowLeftIcon size={16}/>К карточке клиента</Link>
        </List>}</Detail></Permit>} />
      <Route path="orders" element={<List title="Заказы" path="/orders" columns={orderColumns} filters={orderFilters}
        destination={row => "/orders/" + row.id} />} />
      <Route path="orders/:id" element={<OrderDetails />} />
      <Route path="orders/:id/finance" element={<Permit permission="finance:read"><ForId render={id => <OrderFinance id={id} />} /></Permit>} />
      <Route path="payments" element={<Permit permission="finance:read"><List title="Финансовые операции" path="/payments/transactions"
        columns={movementColumns}
        filters={[["currency", "Валюта", ["RUB", "USD", "XTR"]], ["unallocated", "Не распределено", ["true"]]]}>
        <FinanceNavigation /><p className="admin-meta">Денежные операции по каждой валюте отдельно. Поступления, возвраты и споры не смешиваются с попытками оплаты.</p><Link className={buttonClass("secondary")} to="/payments/attempts?stuck=true">Платежи, требующие проверки <ArrowRightIcon size={16}/></Link></List></Permit>} />
      <Route path="payments/attempts" element={<Permit permission="finance:read">
        <List title="Попытки оплаты" path="/payments/attempts"
          columns={["id", "orderId", "status", "amount", "currency", "reasonCode", "channel", "updatedAt", "nextCheckAt"]}
          filters={[["stuck", "Требуют сверки", ["true"]]]} destination={row => "/orders/" + row.orderId}>
          <FinanceNavigation /><p className="admin-meta">Записи платёжных попыток. Зачисление средств проверяется отдельно.</p>
        </List>
      </Permit>} />
      <Route path="payments/cases" element={<Permit permission="finance:read"><List title="Проверка операций" path="/payments/cases"
        columns={["id", "kind", "status", "priority", "nextCheckAt", "updatedAt"]}
        filters={[["status", "Статус", ["OPEN", "INVESTIGATING", "RESOLVED"]]]} destination={row => "/payments/cases/" + row.id}><FinanceNavigation /></List></Permit>} />
      <Route path="payments/cases/:id" element={<Permit permission="finance:read">
        <Detail title="Проверка операции" path="/payments/cases">{row => <><section className="mz-card panel"><Facts data={row} statusContext="financeCase" /></section>
          <Action title="Записать результат разбора" operation="payment.case_review" permission="finance:reconcile"
            target={row.id} version={String(row.version)} fields={[{ name: "disposition", label: "Результат проверки", options: [{ value: "INVESTIGATING", label: "Продолжить проверку" }, { value: "RESOLVED", label: "Завершить проверку" }] }]} />
        </>}</Detail>
      </Permit>} />
      <Route path="subscriptions" element={<List title="Подписки" path="/subscriptions"
        columns={["customer", "right", "delivery", "termType", "deviceLimit", "subscriptionFacts"]}
        filters={[["userId", "ID пользователя"], ["right", "Право", ["ACTIVE", "EXPIRED", "HELD", "SCHEDULED"]],
          ["delivery", "Выдача", ["REVIEW"]], ["term", "Тип срока", ["FINITE", "UNLIMITED"]]]}
        destination={row => "/users/" + row.userId + "#subscription"} />} />
      <Route path="jobs" element={<List title="Выдача подписок" path="/jobs" columns={jobColumns} filters={jobFilters}
        destination={row => "/jobs/" + row.id} />} />
      <Route path="jobs/:id" element={<Detail title="Задача выдачи" path="/jobs">{row =>
        <RecordCard density="balanced" reference="Задача выдачи" title={"Задача · " + shortReference(row.id)}
          status={<StatusView presentation={lookupStatus(fulfillmentJob,row.status,"admin")} mode="compact"/>}
          body={<Facts statusSource="/jobs" data={row} keys={Object.keys(row).filter(key=>key!=="status" && key!=="managedOffer")}/>}
          action={canRecheckJobRevision(row.revision, row.currentRevision) ? <><ManagedCreate row={row}/><Action title="Запросить повторную проверку"
            operation="job.requeue" permission="jobs:write" target={row.id} version={String(row.revision)}/></> : undefined}/>
      }</Detail>} />
      <Route path="plans" element={<PlansList />} />
      <Route path="plans/:id" element={<PlanDetail offerAction={(plan, offer, readUnavailable) => <PlanOfferAction plan={plan} offer={offer} readUnavailable={readUnavailable}/>} actions={(plan, offers, publications, section, readUnavailable) => <PlanActions key={section + plan.id} plan={plan} offers={offers} publications={publications} section={section} readUnavailable={readUnavailable} />} />} />
      <Route path="support" element={<SupportQueue />}>
        <Route path=":id" element={<SupportDetail command={(ticket, _refresh, history) => <SupportActions key={ticket.id} ticket={ticket} history={history} />} />} />
      </Route>
      <Route path="audit" element={<Permit permission="audit:read"><List title="Журнал действий" path="/audit"
        columns={["action", "actorId", "permission", "entityId", "reason", "commandId", "createdAt"]}
        filters={[["action", "Действие"], ["entity", "Объект"], ["actorId", "ID сотрудника"], ["entityId", "ID объекта"]]} destination={row => "/audit/" + row.id} /></Permit>} />
      <Route path="audit/:id" element={<Permit permission="audit:read"><Detail title="Запись аудита" path="/audit">
        {row => <AuditRecordDetail row={row}/>}
      </Detail></Permit>} />
      <Route path="staff" element={<Permit permission="staff:read"><StaffList /></Permit>} />
      <Route path="staff/:id" element={<Permit permission="staff:read"><Detail title="Сотрудник" path="/staff" hideTitle>{row => <>
        <StaffProfile row={row} /><StaffActions key={row.id} row={row} />
        <Disclosure variant="group" icon={TerminalSquareIcon} label="Техническая информация" description="Идентификаторы и служебные данные">
          <Facts statusSource="/staff" data={row} keys={Object.keys(row).filter(key => !staffProfileFields.includes(key) && key !== "role" && key !== "status" && key !== "resets")} />
        </Disclosure>
      </>}</Detail></Permit>} />
      <Route path="staff/invitations" element={<Permit permission="staff:read">
        <List title="Приглашения сотрудников" path="/staff/invitations" columns={["email","role","status","expiresAt","id"]}
          emptyTitle="Приглашений пока нет" renderRows={(rows, actionsAvailable) => <StaffInvitationRecords rows={rows} actionsAvailable={actionsAvailable}/>}><StaffNavigation/></List>
      </Permit>} />
      <Route path="staff/:id/passkeys" element={<Permit permission="staff:read">
        <Detail title="Ключи сотрудника" path="/staff">{staff => <List title="Ключи доступа" nested path={`/staff/${staff.id}/passkeys`}
          columns={["label","createdAt","lastUsedAt","id"]} emptyTitle="Ключей доступа пока нет"
          renderRows={(rows, actionsAvailable) => <ManagedStaffKeyRecords rows={rows} staff={staff} actionsAvailable={actionsAvailable}/>}/>}</Detail>
      </Permit>} />
      <Route path="staff/:id/resets" element={<Permit permission="staff:read">
        <Detail title="Восстановление TOTP" path="/staff">{staff => <List title="Заявки на сброс TOTP" nested path={`/staff/${staff.id}/resets`}
          columns={["caseId","status","expiresAt","actorId","approvedBy","id"]} emptyTitle="Заявок на сброс TOTP пока нет"
          renderRows={(rows, actionsAvailable) => <StaffRecoveryRecords rows={rows} staff={staff} actionsAvailable={actionsAvailable}/>}/>}</Detail>
      </Permit>} />
      <Route path="staff/:id/sessions" element={<Permit permission="staff:read">
        <Detail title="Сессии сотрудника" path="/staff">{staff => <List title="Сеансы" nested path={`/staff/${staff.id}/sessions`}
          columns={[]} listTitle="Сеансы сотрудника" emptyTitle="Сеансов пока нет" renderRows={(rows, actionsAvailable) => <SessionCards rows={rows} action={actionsAvailable ? row =>
            <Action key={row.id} title={"Отозвать сеанс · " + shortReference(row.id)} operation="staff.session.revoke"
              permission="staff:write" version={String(staff.version)} target={staff.id} payload={{ sessionId: row.id }} /> : undefined} />} />}
        </Detail></Permit>} />
      <Route path="security" element={<OwnSessions />} />
      <Route path="segments" element={<Permit permission="users:write"><Suspense fallback={<QuietLoad label="Загружаем аудитории…"/>}><Audiences /></Suspense></Permit>} />
      <Route path="observability" element={<CenterRoute />} />
      <Route path="operations" element={<Operations />} />
      <Route path="operations/adoption" element={<Permit permission="jobs:write"><AdoptionQueue /></Permit>} />
      <Route path="operations/inventory" element={<Permit permission="jobs:write"><Inventory /></Permit>} />
      <Route path="operations/inventory/:id" element={<Permit permission="jobs:write"><ForId render={id =>
        <List title="Расхождения панели" path={`/operations/inventory/${id}/findings`} polling={5_000} columns={[]} listTitle="Расхождения панели" emptyTitle="Расхождений пока нет"
          renderRows={(rows, actionsAvailable) => <InventoryFindingRecords rows={rows} actionsAvailable={actionsAvailable}/>}>
          <Link className="mz-navigation-link" to="/operations/inventory"><ArrowLeftIcon size={16}/>Все запуски</Link>
        </List>} /></Permit>} />
      <Route path="operations/panel-access" element={<Permit permission="access:write">
        <List title="История операций подключения" path="/operations/panel-access" listTitle="Операции подключения" emptyTitle="Операций подключения пока нет"
          columns={["kind", "status", "userId", "updatedAt", "id"]} priority={["kind", "status", "updatedAt"]}
          filters={[["status", "Состояние", [{ value: "REVIEW", label: "Требует сверки" },
            { value: "QUEUED", label: "В очереди" }, { value: "DISPATCHED", label: "Проверяется" },
            { value: "CONFIRMED", label: "Подтверждено" }, { value: "CANCELED", label: "Отменено" }]]]}
          destination={row => `/users/${row.userId}#devices`}>
          <p>По умолчанию показаны операции с неопределённым результатом. Откройте карточку клиента для повторной проверки данных Remnawave.</p>
        </List>
      </Permit>} />
      <Route path="*" element={<><PageHeader title="Страница не найдена" /><EmptyState title="Проверьте адрес">
        <Link to="/" className={buttonClass("secondary")}>Вернуться к обзору</Link>
      </EmptyState></>} />
    </Route>
  </Routes>;
}


function useAssignees() {
  return useAdmin<{ items: { id: string; username: string }[] }>("/support/assignees");
}

function SupportQueue() {
  const { pathname } = useLocation();
  return pathname === "/support" ? <SupportCaseList /> : <div className="admin-support-workspace">
    <aside aria-label="Список обращений"><SupportRail /></aside><section><Outlet /></section>
  </div>;
}

function SupportCaseList() {
  const staff = useAssignees();
  const options = [{ value: "unassigned", label: "Без назначения" },
    ...(staff.data?.items ?? []).map(row => ({ value: row.id, label: row.username }))];
  return <List title="Обращения" path="/support/cases" columns={ticketColumns}
    filters={[...ticketFilters, ["assigneeId", "Ответственный", options]]} destination={row => "/support/" + row.id}>
    {staff.isError && <RequestState state={staff} />}
  </List>;
}

function SupportRail() {
  const { pathname, state } = useLocation();
  const returnTo = typeof state?.returnTo === "string" && state.returnTo.startsWith("/support?") ? state.returnTo : "/support";
  const filters = new URLSearchParams(returnTo.split("?")[1] ?? "");
  const query = useAdmin<{ items: Row[] }>("/support/cases" + (filters.size ? "?" + filters : ""), 30_000);
  return <section className="mz-card panel">
    <h2>Обращения</h2>
    <RequestState state={query} />
    {query.data && !query.isError && <ReadListToolbar label="Управление очередью обращений" state={query} context={<DataListCount count={query.data.items.length} formatCount={adminNumber}/>} />}
    {query.data && !query.isError && (query.data.items.length ? <div className="admin-support-list"><RecordList>
      {query.data.items.map(ticket => {
        const to = "/support/" + ticket.id;
        return <li key={ticket.id}><SupportTicketRecord ticket={ticket} to={to} returnTo={returnTo} selected={pathname === to}/></li>;
      })}
    </RecordList></div> : <p className="admin-meta">Обращений нет.</p>)}
  </section>;
}

function SupportActions({ ticket, history }: { ticket: { id: string; [key: string]: unknown }; history: ReactNode }) {
  const staff = useAssignees();
  const assigned = typeof ticket.assigneeId === "string" ? ticket.assigneeId : "";
  const options = (staff.data?.items ?? []).map(row => ({ value: row.id, label: row.username }));
  const canManage = useCan("support:write");
  const canReply = useCan("support:reply");
  const common = { target: ticket.id, version: String(ticket.updatedAt), context: String(ticket.subject ?? ticket.id) };
  const replyAvailable = ticket.status !== "CLOSED" && ticket.status !== "RESOLVED";
  const statusOptions = ticket.status === "RESOLVED" ? ["OPEN", "CLOSED"] : supportStatus.options.filter(status => status !== ticket.status);
  return <>
    {replyAvailable && (canReply || canManage) && <Action key={ticket.id + ":reply"} {...common} title="Ответить" inlineReply
      operation={canReply ? "support.reply" : "support.action"} permission={canReply ? "support:reply" : "support:write"}
      fields={[{ name: "publicReply", label: "Ответ клиенту", type: "textarea", hint: "Сообщение увидит клиент." }]} />}
    {!replyAvailable && <p className="admin-meta">{ticket.status === "CLOSED" ? "Обращение закрыто." : "Обращение решено. Для ответа сначала откройте его снова."}</p>}
    <CommandDock label="Управление обращением" items={[
      ...(canManage && ticket.status !== "CLOSED" ? [{
        id: "status", label: "Статус", value: lookupStatus(ticketStates, ticket.status, "admin").label, icon: <StatusSymbol symbol={lookupStatus(ticketStates, ticket.status, "admin").symbol} size={20}/>,
        content: <Action key={ticket.id + ":status"} {...common} embedded title="Изменить статус" operation="support.action" permission="support:write"
          fields={[{ name: "status", label: "Новый статус", options: statusOptions.map(value => ({ value, label: lookupStatus(ticketStates, value, "admin").label })) }]}
          renderFields={pending => <SupportChoice key={String(ticket.status)} name="status" label="Новый статус" disabled={pending} options={statusOptions.map(status => ({ value: status, label: lookupStatus(ticketStates, status, "admin").label, icon: <StatusSymbol symbol={lookupStatus(ticketStates, status, "admin").symbol}/> }))}/>} />
      }] : []),
      ...(canManage ? [{
        id: "priority", label: "Приоритет", value: lookupStatus(ticketPriorities, ticket.priority, "admin").label, icon: <StatusSymbol symbol={lookupStatus(ticketPriorities, ticket.priority, "admin").symbol} size={20}/>,
        content: <Action {...common} embedded title="Изменить приоритет" operation="support.action" permission="support:write"
          fields={[{ name: "priority", label: "Приоритет", options: ["LOW", "NORMAL", "HIGH", "URGENT"], value: String(ticket.priority ?? "NORMAL") }]}
          renderFields={pending => <SupportChoice key={String(ticket.priority)} name="priority" label="Приоритет" disabled={pending} value={String(ticket.priority ?? "NORMAL")} options={["LOW", "NORMAL", "HIGH", "URGENT"].map(priority => ({ value: priority, label: lookupStatus(ticketPriorities, priority, "admin").label, icon: <StatusSymbol symbol={lookupStatus(ticketPriorities, priority, "admin").symbol}/> }))}/>} />
      }, {
        id: "operator", label: "Оператор", value: typeof ticket.assignee === "string" && ticket.assignee ? ticket.assignee : "Не назначен", icon: <UserCogIcon size={28}/>,
        content: <><RequestState state={staff}/>{staff.data && <Action key={assigned} {...common} embedded title="Назначить ответственного" operation="support.action" permission="support:write"
          fields={[{ name: "assigneeId", label: "Ответственный", options, required: false, clearable: true, value: assigned }]} />}</>
      }] : []),
      { id: "history", label: "История", icon: <HistoryIcon size={28}/>, content: history },
    ] satisfies CommandDockItem[]} />
  </>;
}

function ManagedCreate({ row }: { row: Row }) {
  const offer = row.managedOffer as { policy: string; version: string; instance: string } | null;
  if (!offer) return null;
  const manual = offer.policy === "NO_CONTACTS_V1";
  return <Action title={manual ? "Разрешить создание без подтверждённых контактов" : "Разрешить создание профиля"}
    operation="job.managed_create" permission="subscription:initial" target={row.id}
    version={offer.version} payload={{ policy: offer.policy }}
    context={`Клиент ${row.userId} · панель ${offer.instance} · ревизия ${row.revision}. ${manual ? "Проверим только имя." : "Проверим имя и подтверждённые контакты."} Принимаю риск дубликата из-за скрытых записей и одновременных изменений. Период останется прежним.`}/>;
}

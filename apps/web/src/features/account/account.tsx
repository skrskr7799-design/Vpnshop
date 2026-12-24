import { geometryAttributes } from "@vpn/ui/geometry";
import { AuthPage } from "../../components/AuthPage/AuthPage";
import { NameSelection } from "../auth/NameSelection";
import { useProductConfig } from "../../config";
import { ProductLinks } from "../../components/ProductLinks";
import { formatMinorAmount } from "@vpn/shared/money-display";
import { formatInstant } from "@vpn/shared/format/temporal";
import type { OwnerSubscription } from "@vpn/shared";
import { skipToken, useQuery } from "@tanstack/react-query";
import { BrandMark, Button, LabyrinthBackground, NotificationCount, PageHeaderAside, useMobileKeyboard } from "@vpn/ui";
import { DashboardIcon, TagIcon, SubscriptionIcon, VpnIcon, ReceiptIcon, HeadsetIcon, UserIcon, BellIcon, LogOutIcon, RefreshIcon } from "@vpn/ui/atelier";
import { MobileCommandDeck, type DeckGroup } from "@vpn/ui/mobile-command-deck";
import "@vpn/ui/mobile-command-deck/style.css";
import { Identity } from "@vpn/ui/records";
import "@vpn/ui/records/style.css";
import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { request } from "../../api/client";
import { pacedReadInterval, retryAfterRemaining } from "@vpn/shared/retry-after";
import { accountError } from "./errors";
import { AccessRecoveryProvider, AccessRecoveryNotice } from "./access-recovery";
import { ErrorSignal } from "@vpn/ui/error-signal";
import { useLogout, useMe } from "../auth/queries";
import "@vpn/ui/status/style.css";
import { StructuralSkeleton, type SkeletonLayout } from "@vpn/ui/loading";
import { QuietLoad, type LoadingMotion } from "@vpn/ui/loading/presentation";
import "@vpn/ui/loading/style.css";
import "./account.css";
import "./account-stability.css";
import "./account-deck.css";
import "./post-release-polish.css";

export function useOwner<T>(path: string | null, refetchInterval?: number | ((data: T | undefined) => number | false)) {
  const { data } = useMe();
  return useQuery({
    queryKey: ["owner", data?.id, data?.sessionId, path],
    queryFn: path ? ({ signal }) => request<T>(path, { signal }) : skipToken,
    enabled: !!data && !!path, retry: false,
    refetchInterval: query => pacedReadInterval(typeof refetchInterval === "function"
      ? query.state.status === "error" ? false : refetchInterval(query.state.data)
      : refetchInterval, query.state.error, performance.now()),
    refetchOnWindowFocus: query => retryAfterRemaining(query.state.error, performance.now()) === 0,
    refetchOnReconnect: query => retryAfterRemaining(query.state.error, performance.now()) === 0,
  });
}

export const date = (value: string | null | undefined) => formatInstant(value, "record") ?? "—";

export function amount(minor: number | string, currency: string) {
  return formatMinorAmount(minor, currency, "symbol") ?? `${minor} ${currency} (мин. ед.)`;
}

export { deviceCountText } from "./language";

const navigation: { path: string; title: string; icon: ComponentType<{ size?: number }> }[] = [
  { path: "/account", title: "Обзор", icon: DashboardIcon },
  { path: "/account/plans", title: "Тарифы", icon: TagIcon },
  { path: "/account/subscription", title: "Подписка", icon: SubscriptionIcon },
  { path: "/account/connect", title: "Подключение", icon: VpnIcon },
  { path: "/account/orders", title: "Заказы", icon: ReceiptIcon },
  { path: "/account/support", title: "Поддержка", icon: HeadsetIcon },
  { path: "/account/security", title: "Профиль", icon: UserIcon },
];

const noticeRoute = { path: "/account/notices", label: "Уведомления", icon: BellIcon } as const;
const deckLinks = navigation.map(({ path, title, icon }) => ({
  path, label: title, icon, quickLabel: path === "/account" ? "Главная" : undefined,
}));
const connectionLink = deckLinks.find(link => link.path === "/account/connect")!;
const contactPaths = new Set(["/account/support", "/account/security"]);
const deckGroups: DeckGroup[] = [
  { title: "Кабинет", links: [connectionLink, ...deckLinks.filter(link => link !== connectionLink && !contactPaths.has(link.path))] },
  { title: "Связь и профиль", links: [...deckLinks.filter(link => contactPaths.has(link.path)), noticeRoute] },
];
const quickPaths = ["/account", "/account/subscription", "/account/support"];

export function displayDelivery(subscription: NonNullable<OwnerSubscription["subscription"]>) {
  return subscription.delivery.status === "READY" && !subscription.delivery.observationFresh ? "WAITING" : subscription.delivery.status;
}

export function AccountShell() {
  const logout = useLogout();
  const { data } = useMe();
  const notices = useOwner<{ unread: number }>(data?.mztNameRequired ? null : "/me/notices/unread", 30_000);
  const unread = notices.isError ? 0 : notices.data?.unread ?? 0;
  const product = useProductConfig().data;
  const brand = product?.product.brandName ?? "MZT";
  const location = useLocation();
  const { pathname } = location;
  const navigate = useNavigate();
  useMobileKeyboard();
  // A history entry always starts closed; same-page navigation must not steal tab focus.
  const [deckState, setDeckState] = useState({ key: location.key, open: false });
  if (deckState.key !== location.key) setDeckState({ key: location.key, open: false });
  const menu = deckState.key === location.key && deckState.open;
  function setMenu(open: boolean) { setDeckState({ key: location.key, open }); }
  const main = useRef<HTMLElement>(null);
  const active = navigation.find(item => item.path !== "/account" && pathname.startsWith(item.path)) ?? navigation[0]!;
  useLayoutEffect(() => {
    main.current?.focus({ preventScroll: true });
  }, [pathname]);
  useEffect(() => {
    document.title = (pathname === noticeRoute.path ? noticeRoute.label : active.title) + " — " + brand;
  }, [pathname, active.title, brand]);
  function navigateDeck(path: string) {
    setMenu(false);
    navigate(path);
    requestAnimationFrame(() => main.current?.focus({ preventScroll: true }));
  }
  const links = (close?: () => void) => <nav className="mzt-nav" aria-label="Разделы кабинета">{navigation.map(({ path, title, icon: NavIcon }) =>
    <NavLink end={path === "/account"} key={path} to={path} className="mz-nav-link" onClick={close}><NavIcon size={18} />{title}</NavLink>)}</nav>;
  const exit = <Button variant="quiet" onClick={() => logout.mutate()}><LogOutIcon size={17} />Выйти</Button>;
  const notice = <Link to={noticeRoute.path} className="mzt-notice-link mz-shell-control"
            aria-label={unread ? "Уведомления, непрочитано: " + unread : "Уведомления"}>
            <noticeRoute.icon size={20} />
            <NotificationCount count={unread} />
          </Link>;
  if (data?.mztNameRequired) return <AuthPage title="Выберите имя"><NameSelection>{exit}</NameSelection></AuthPage>;
  return <div className="mzt-account">
    <LabyrinthBackground />
    <a className="mz-skip" href="#account-main" inert={menu}>Перейти к содержимому</a>
    <aside className="mzt-rail mz-floating-rail" inert={menu} {...geometryAttributes("cipher-duo", "panel")}><div className="mzt-rail__brand"><Link to="/account" className="mz-brand-home"><BrandMark variant="wordmark" /></Link><p className="mzt-product-brand">Личный кабинет</p></div>{links()}<div className="mzt-rail-exit"><p title={data?.mztName ?? data?.email ?? undefined}>{data?.mztName ?? data?.email}</p>{exit}</div></aside>
    <div className="mzt-workspace" inert={menu}>
      <header className="mzt-top mz-mobile-topbar">
        <div className="mzt-top__mobile">
          <NavLink to={connectionLink.path} end className="mzt-quick-connect mz-shell-control" aria-label="Подключение">
            <connectionLink.icon size={20} />
          </NavLink>
          <Link to="/account" className="mz-brand-home"><BrandMark /></Link>
        </div>
        <div className="mzt-top__right mz-mobile-tools">
          {notice}
        </div>
      </header>
      <main id="account-main" className="mzt-content" ref={main} tabIndex={-1}>
        {product?.availability.maintenance && <p><Link to="/maintenance">Техническое обслуживание</Link></p>}
        <PageHeaderAside.Provider value={<span className="mzt-heading-notice">{notice}</span>}>
          <AccessRecoveryProvider key={JSON.stringify([data?.id,data?.sessionId])} enabled={Boolean(data?.id && data?.sessionId)}>
            <AccessRecoveryNotice />
            <Outlet key={data?.sessionId} />
          </AccessRecoveryProvider>
        </PageHeaderAside.Provider>
        <footer><ProductLinks kind="legal" /></footer>
      </main>
    </div>
    <MobileCommandDeck label="Разделы кабинета" context="MZT / ACCOUNT"
      groups={deckGroups} quickPaths={quickPaths} pathname={pathname}
      open={menu} onOpenChange={setMenu} onNavigate={navigateDeck}
      profile={<div className="mzt-deck-profile">
        <Identity name={data?.mztName ?? data?.email} contact="Личный кабинет" embedded />
        <Button variant="secondary" onClick={() => logout.mutate()}><LogOutIcon size={17} />Выйти</Button>
      </div>}/>
  </div>;
}

export function LoadState({ pending, error, retry, layout, label, motion }: { pending: boolean; error: unknown; retry: () => unknown; layout?: SkeletonLayout; label?: string; motion?: LoadingMotion }) {
  if (pending) return layout ? <StructuralSkeleton layout={layout} label={label} /> : <QuietLoad motion={motion} label={label} />;
  if (error) return <ErrorSignal presentation={accountError(error, "read")} appearance="block"><Button variant="secondary" onClick={() => void retry()}><RefreshIcon size={16} />Обновить</Button></ErrorSignal>;
  return null;
}

import { geometryAttributes } from "@vpn/ui/geometry";
import { AuthPage } from "../../components/AuthPage/AuthPage";
import { NameSelection } from "../auth/NameSelection";
import { useProductConfig } from "../../config";
import { ProductLinks } from "../../components/ProductLinks";
import { formatMinorAmount } from "@vpn/shared/money-display";
import { formatInstant } from "@vpn/shared/format/temporal";
import type { OwnerSubscription } from "@vpn/shared";
import { skipToken, useQuery } from "@tanstack/react-query";
import { BrandMark, Button, MobileSidebar, Icon, IconButton, LabyrinthBackground, MobileNavigation, NotificationCount, PageHeaderAside, type IconName } from "@vpn/ui";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { request } from "../../api/client";
import { accountError } from "./errors";
import { AccessRecoveryProvider, AccessRecoveryNotice } from "./access-recovery";
import { ErrorSignal } from "@vpn/ui/error-signal";
import { useLogout, useMe } from "../auth/queries";
import "@vpn/ui/status/style.css";
import { QuietLoad, StructuralSkeleton, type SkeletonLayout } from "@vpn/ui/loading";
import "@vpn/ui/loading/style.css";
import "./account.css";
import "./account-stability.css";

export function useOwner<T>(path: string | null, refetchInterval?: number) {
  const { data } = useMe();
  return useQuery({
    queryKey: ["owner", data?.id, data?.sessionId, path],
    queryFn: path ? ({ signal }) => request<T>(path, { signal }) : skipToken,
    enabled: !!data && !!path, retry: false, refetchInterval,
  });
}

export const date = (value: string | null | undefined) => formatInstant(value, "record") ?? "—";

export function amount(minor: number | string, currency: string) {
  return formatMinorAmount(minor, currency, "symbol") ?? `${minor} ${currency} (мин. ед.)`;
}

export { deviceCountText } from "./language";

const navigation: { path: string; title: string; icon: IconName }[] = [
  { path: "/account", title: "Обзор", icon: "grid" },
  { path: "/account/plans", title: "Тарифы", icon: "layers" },
  { path: "/account/subscription", title: "Подписка", icon: "pulse" },
  { path: "/account/connect", title: "Подключение", icon: "connect" },
  { path: "/account/orders", title: "Заказы", icon: "receipt" },
  { path: "/account/support", title: "Поддержка", icon: "support" },
  { path: "/account/security", title: "Профиль", icon: "users" },
];

const quickLinks = ["/account", "/account/connect", "/account/subscription", "/account/support", "/account/security"]
  .map(path => navigation.find(item => item.path === path)!);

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
  const { pathname } = useLocation();
  const [menu, setMenu] = useState(false);
  const main = useRef<HTMLElement>(null);
  const active = navigation.find(item => item.path !== "/account" && pathname.startsWith(item.path)) ?? navigation[0]!;
  useEffect(() => {
    main.current?.focus({ preventScroll: true });
    document.title = (pathname === "/account/notices" ? "Уведомления" : active.title) + " — " + brand;
  }, [pathname, active.title, brand]);
  const links = (close?: () => void) => <nav className="mzt-nav" aria-label="Разделы кабинета">{navigation.map(({ path, title, icon }) =>
    <NavLink end={path === "/account"} key={path} to={path} className="mz-nav-link" onClick={close}><Icon name={icon} size={18} />{title}</NavLink>)}</nav>;
  const exit = <Button variant="quiet" onClick={() => logout.mutate()}><Icon name="out" size={17} />Выйти</Button>;
  const notice = <Link to="/account/notices" className="mzt-notice-link mz-shell-control"
            aria-label={unread ? "Уведомления, непрочитано: " + unread : "Уведомления"}>
            <Icon name="bell" size={20} />
            <NotificationCount count={unread} />
          </Link>;
  if (data?.mztNameRequired) return <AuthPage title="Выберите имя"><NameSelection>{exit}</NameSelection></AuthPage>;
  return <div className="mzt-account">
    <LabyrinthBackground />
    <a className="mz-skip" href="#account-main">Перейти к содержимому</a>
    <aside className="mzt-rail mz-floating-rail" {...geometryAttributes("cipher-duo", "panel")}><div className="mzt-rail__brand"><Link to="/account" className="mz-brand-home"><BrandMark variant="wordmark" /></Link><p className="mzt-product-brand">Личный кабинет</p></div>{links()}<div className="mzt-rail-exit"><p title={data?.mztName ?? data?.email ?? undefined}>{data?.mztName ?? data?.email}</p>{exit}</div></aside>
    <div className="mzt-workspace">
      <header className="mzt-top mz-mobile-topbar">
        <div className="mzt-top__mobile"><IconButton className="mz-shell-control mz-mobile-menu" icon="menu" label="Открыть меню" aria-expanded={menu} onClick={() => setMenu(true)} />
          <Link to="/account" className="mz-brand-home"><BrandMark /></Link></div>
        <div className="mzt-top__right mz-mobile-tools">
          {notice}
        </div>
      </header>
      <MobileSidebar open={menu} title="Личный кабинет" onClose={() => setMenu(false)}>{links(() => {
        setMenu(false);
        requestAnimationFrame(() => main.current?.focus({ preventScroll: true }));
      })}<div className="mzt-rail-exit">{exit}</div></MobileSidebar>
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
    <MobileNavigation label="Быстрые разделы кабинета">
      {quickLinks.map(({ path, title, icon }) => <NavLink key={path} end={path === "/account"} to={path} aria-label={title}>
        <Icon name={icon} size={19} />{path === "/account/connect" ? "Доступ" : path === "/account/support" ? "Помощь" : title}
      </NavLink>)}
    </MobileNavigation>
  </div>;
}

export function LoadState({ pending, error, retry, layout, label }: { pending: boolean; error: unknown; retry: () => unknown; layout?: SkeletonLayout; label?: string }) {
  if (pending) return layout ? <StructuralSkeleton layout={layout} label={label} /> : <QuietLoad label={label} />;
  if (error) return <ErrorSignal presentation={accountError(error, "read")} appearance="block"><Button variant="secondary" onClick={() => void retry()}><Icon name="refresh" size={16} />Обновить</Button></ErrorSignal>;
  return null;
}

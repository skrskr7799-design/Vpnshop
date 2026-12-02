import { AuthPage } from "../../components/AuthPage/AuthPage";
import { NameSelection } from "../auth/NameSelection";
import { useProductConfig } from "../../config";
import { ProductLinks } from "../../components/ProductLinks";
import type { OwnerSubscription } from "@vpn/shared";
import { skipToken, useQuery } from "@tanstack/react-query";
import { BrandMark, Button, Drawer, ErrorState, Icon, IconButton, LabyrinthBackground, MobileNavigation, PageHeaderAside, Skeleton, type IconName } from "@vpn/ui";
import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { request } from "../../api/client";
import { ApiError } from "../../api/ApiError";
import { useLogout, useMe } from "../auth/queries";
import "./account.css";

export function useOwner<T>(path: string | null, refetchInterval?: number) {
  const { data } = useMe();
  return useQuery({
    queryKey: ["owner", data?.id, data?.sessionId, path],
    queryFn: path ? ({ signal }) => request<T>(path, { signal }) : skipToken,
    enabled: !!data && !!path, retry: false, refetchInterval,
  });
}

export const date = (value: string | null | undefined) => value
  ? new Date(value).toLocaleString("ru-RU", { dateStyle: "medium", timeStyle: "short" }) : "—";

export function amount(minor: number | string, currency: string) {
  return new Intl.NumberFormat("ru-RU", { currency, style: "currency" })
    .format(Number(minor) / (currency === "XTR" ? 1 : 100));
}

const errors: Record<string, string> = {
  MAINTENANCE_MODE: "Магазин на техническом обслуживании.",
  PROVISIONING_UNAVAILABLE: "Подключение новых подписок временно недоступно.",
  SUPPORT_DISABLED: "Приём новых обращений временно прекращён.",
  OFFER_CHANGED: "Предложение изменилось. Проверьте актуальную цену и выберите тариф снова.",
  OFFER_UNAVAILABLE: "Предложение больше недоступно. Выберите другой тариф.",
  PANEL_RECONCILIATION_ACTIVE: "Идёт сверка панели. Повторите позже. Уже принятые платежи обрабатываются.",
  PAYMENTS_DISABLED: "Оплата пока недоступна.", REAUTH_REQUIRED: "Подтвердите вход повторно.",
  PANEL_ACCESS_WRITES_DISABLED: "Изменения на панели отключены.",
  PANEL_ACCESS_PENDING: "Дождитесь сверки предыдущей операции.",
  PANEL_ROTATION_PENDING: "Новая ссылка появится после сверки операции.",
  PANEL_ROTATION_LIMIT: "Самостоятельные перевыпуски исчерпаны. Обратитесь в поддержку.",
  DEVICES_UNAVAILABLE: "Панель пока не предоставила список устройств. Повторите позже.",
  SUBSCRIPTION_LINK_DISABLED: "Получение ссылки отключено. Обратитесь в поддержку.",
  ACCESS_HELD: "Доступ приостановлен.", ACCESS_EXPIRED: "Действующий период отсутствует.",
  ACCESS_NOT_READY: "Выдача ещё не подтверждена. Попробуйте позже.",
  PANEL_UNAVAILABLE: "Подключение временно недоступно. Попробуйте позже.",
  RETRY_REQUIRED: "Сессия обновилась. Подтвердите действие ещё раз.",
  ORDER_CLOSED: "Окно оплаты заказа закрылось.", ATTEMPT_IN_PROGRESS: "По заказу уже есть платёжная попытка.",
  CASE_RESOLVED: "Обращение завершено. Обновите страницу, чтобы увидеть доступные действия.",
  CASE_STATUS_CONFLICT: "Статус изменился. Обновите обращение и повторите действие.",
};
export const errorMessage = (error: unknown) => error instanceof ApiError ?
  errors[error.code] ?? (error.status === 429 ? "Слишком много запросов. Подождите перед повтором." :
    error.status === 404 ? "Запись недоступна." : error.status === 403 ? "Действие запрещено." :
    error.status === 401 ? "Войдите снова." : "Действие не завершилось. Попробуйте позже.")
  : "Связь прервалась. Проверьте соединение.";

export const labels: Record<string, string> = {
  ACTIVE: "Подписка активна", READY: "Доступ подтверждён", WAITING: "Ожидает подтверждения", HELD: "Приостановлено",
  SCHEDULED: "Запланировано", EXPIRED: "Срок истёк", EMPTY: "Периода нет", LEGACY_REVIEW: "Требуется сверка",
  NOT_REQUESTED: "Выдача не начата", REVIEW: "Требуется проверка", OPEN: "Открыт", ALLOCATED: "Зачтён",
  CANCELED: "Отменён", LEGACY: "Историческая запись", UNKNOWN: "Проверяем результат оплаты",
  CAPTURE_RECORDED: "Поступление подтверждено", LATE_CAPTURE: "Позднее поступление",
  REFUNDED: "Возврат подтверждён", PARTIAL_REFUND: "Частичный возврат",
  CREATED: "Создана", SUBMITTING: "Отправляется", AWAITING_CUSTOMER: "Ожидается оплата",
  PROCESSING: "Обрабатывается", SUCCEEDED: "Платёж подтверждён", FAILED: "Отклонена",
  WAITING_CUSTOMER: "Ждём вашего ответа", RESOLVED: "Решено", CLOSED: "Закрыто", IN_PROGRESS: "В работе",
};
export const label = (state: string) => labels[state] ?? state;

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
    document.title = (pathname === "/account/notices" ? "Сервисные сообщения" : active.title) + " — " + brand;
  }, [pathname, active.title, brand]);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => document.documentElement.toggleAttribute("data-mzt-keyboard",
      viewport.scale === 1 && window.innerHeight - viewport.height > 130
      && document.activeElement instanceof HTMLElement
      && document.activeElement.matches("textarea, input:not([type=checkbox]):not([type=radio])"));
    viewport.addEventListener("resize", update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    return () => {
      viewport.removeEventListener("resize", update);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
      document.documentElement.removeAttribute("data-mzt-keyboard");
    };
  }, []);
  const links = (close?: () => void) => <nav className="mzt-nav" aria-label="Разделы кабинета">{navigation.map(({ path, title, icon }) =>
    <NavLink end={path === "/account"} key={path} to={path} className="mz-nav-link" onClick={close}><Icon name={icon} size={18} />{title}</NavLink>)}</nav>;
  const exit = <Button variant="quiet" onClick={() => logout.mutate()}><Icon name="out" size={17} />Выйти</Button>;
  const notice = <Link to="/account/notices" className="mzt-notice-link"
            aria-label={unread ? "Сервисные сообщения, непрочитано: " + unread : "Сервисные сообщения"}>
            <Icon name="bell" size={20} />
            {unread > 0 && <span aria-hidden="true">{Math.min(99, unread)}{unread > 99 ? "+" : ""}</span>}
          </Link>;
  if (data?.mztNameRequired) return <AuthPage title="Выберите имя"><NameSelection>{exit}</NameSelection></AuthPage>;
  return <div className="mzt-account">
    <LabyrinthBackground />
    <a className="mz-skip" href="#account-main">Перейти к содержимому</a>
    <aside className="mzt-rail mz-cut mz-floating-rail"><div className="mzt-rail__brand"><Link to="/account" className="mz-brand-home"><BrandMark variant="wordmark" /></Link><p className="mzt-product-brand">Личный кабинет</p></div>{links()}<div className="mzt-rail-exit"><p title={data?.mztName ?? data?.email ?? undefined}>{data?.mztName ?? data?.email}</p>{exit}</div></aside>
    <div className="mzt-workspace">
      <header className="mzt-top">
        <div className="mzt-top__mobile"><IconButton icon="menu" label="Открыть меню" aria-expanded={menu} onClick={() => setMenu(true)} />
          <Link to="/account" className="mz-brand-home"><BrandMark /></Link></div>
        <div className="mzt-top__right">
          {notice}
        </div>
      </header>
      <Drawer open={menu} title="Личный кабинет" onClose={() => setMenu(false)}>{links(() => {
        setMenu(false);
        requestAnimationFrame(() => main.current?.focus({ preventScroll: true }));
      })}<div className="mzt-rail-exit">{exit}</div></Drawer>
      <main id="account-main" className="mzt-content" ref={main} tabIndex={-1}>
        {product?.availability.maintenance && <p><Link to="/maintenance">Техническое обслуживание</Link></p>}
        <PageHeaderAside.Provider value={<span className="mzt-heading-notice">{notice}</span>}>
          <Outlet key={data?.sessionId} />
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

export function LoadState({ pending, error, retry }: { pending: boolean; error: unknown; retry: () => unknown }) {
  if (pending) return <Skeleton />;
  if (error) return <ErrorState message={errorMessage(error)} retry={retry} />;
  return null;
}

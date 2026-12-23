import { ReceiptIcon, CardIcon, ClockIcon, HeadsetIcon, HistoryIcon, CalendarIcon, ArrowRightIcon, ArrowLeftIcon, MonitorIcon, LinkIcon } from "@vpn/ui/atelier";
import { RecordCard, RecordList, RecordReference, RecordFacts, shortReference } from "@vpn/ui/records";
import "@vpn/ui/records/style.css";
import { formatDuration } from "@vpn/shared/format/duration";
import { offerDisplay } from "@vpn/shared/offer-display";
import { OfferCard } from "@vpn/ui/offers";
import "@vpn/ui/offers/style.css";
import { formatInteger } from "@vpn/shared/format/number";
import { ErrorSignal } from "@vpn/ui/error-signal";
import type { ErrorPresentation } from "@vpn/shared/errors/core";
import { checkoutOrderId, paymentReceipt, commerceFailure } from "./commerce-execution";
import { useQueryClient } from "@tanstack/react-query";
import { Status, StatusView } from "@vpn/ui/status";
import { orderState } from "@vpn/ui/status/registry/orders";
import { moneyStatus } from "@vpn/ui/status/registry/finance";
import { paymentAttemptStatus } from "@vpn/ui/status/registry/payments";
import { deliveryStatus } from "@vpn/ui/status/registry/access";
import { subscriptionPeriodContext } from "@vpn/ui/status/registry/subscriptions";
import { subscriptionHeroStatus, subscriptionConnectionStatus } from "./status-presentation";
import { useMe } from "../auth/queries";
import { useProductConfig } from "../../config";
import { EmptyState } from "@vpn/ui/empty";
import "@vpn/ui/empty/style.css";
import { ProductLinks } from "../../components/ProductLinks";
import { Disclosure, Breadcrumbs, Button, Card, BottomSheet, InfoTip, PageHeader, Pagination,
  SubscriptionChronograph, Timeline, LivingActionButton, LivingActionStatus, buttonClass, type IconName } from "@vpn/ui";
import type { Offer, OwnerDevices, OwnerOrderDetail, OwnerOrderSummary, OwnerPayment, OwnerPeriod, OwnerSubscription, Page, PaymentChannel, RenewalPreview } from "@vpn/shared";
import { useRef, useState, type ReactNode, type ComponentType } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { request } from "../../api/client";
import { ApiError } from "../../api/ApiError";
import { amount, date, deviceCountText, displayDelivery, LoadState, useOwner } from "./account";
import { ConnectionCard } from "./ConnectionPage";
import { ExpiryReminder } from "./ContextualControls";
import { expiryReminder } from "./contextual-controls";
import { OrdersPageHeader, SpatialOrderLink, useSpatialOrder } from "./SpatialOrders";

import { discoveryMessage, discoveryRefreshInterval, registrationLabel } from "./language";

const useSubscription = () => useOwner<OwnerSubscription>("/me/subscription", discoveryRefreshInterval);
function DiscoveryNote({ summary }: { summary: OwnerSubscription }) {
  const message = discoveryMessage(summary.discoveryState);
  return message ? <p className="mz-muted mzt-discovery-note" role="status">{message}</p> : null;
}
const titleOf = (value: { name: string | null }) => value.name ?? "Подписка MZT";
function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <Card className={`mzt-panel ${className}`}>{children}</Card>;
}

// Owner-supplied Atelier Infinity Regular; replace this glyph with the SDK export once available.
function InfinityChronograph({ showLabel = true }: { showLabel?: boolean }) {
  return <div className="mzt-hero-clock">
    <SubscriptionChronograph days={null} warning={false} />
    <div className="mz-chronograph__reading" style={{ position: "absolute" }}>
      <strong aria-hidden="true"><svg data-local-atelier="infinity-regular" xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 24 24" width="1.4em" height="1.4em" fill="none" stroke="currentColor"
        strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" focusable="false"
        style={{ display: "block", marginBlock: "-0.2em" }}>
        <path d="M12 12C9.9 9.1 8.6 7.5 6.2 7.5C3.65 7.5 2.25 9.55 2.25 12S3.65 16.5 6.2 16.5C8.6 16.5 9.9 14.9 12 12S15.4 7.5 17.8 7.5C20.35 7.5 21.75 9.55 21.75 12S20.35 16.5 17.8 16.5C15.4 16.5 14.1 14.9 12 12Z"/>
      </svg></strong>{showLabel && <span>Бессрочно</span>}
    </div>
  </div>;
}

// The existing clock supports an empty dial. Keep its maze and omit the progress ring.
function SubscriptionSummary(props: Parameters<typeof SubscriptionHero>[0]) {
  const sub = props.summary.subscription;
  const unlimited = sub?.termType === "UNLIMITED";
  const specialLimit = sub?.currentPeriod && !sub.currentPeriod.deviceLimit;
  const ready = (unlimited || specialLimit) && sub.rightStatus === "ACTIVE" && displayDelivery(sub) === "READY";
  // Share the finite hero's owner/session-scoped cache; never fetch registrations for an unavailable entitlement.
  const devices = useOwner<OwnerDevices>(ready ? "/me/subscription/devices" : null);
  const deviceCount = ready && devices.isSuccess ? devices.data.total : undefined;
  if (!sub || (!unlimited && !specialLimit)) return <SubscriptionHero {...props} />;
  const days = !unlimited && sub.coverageEndsAt
    ? Math.max(0, Math.ceil((Date.parse(sub.coverageEndsAt) - Date.parse(props.summary.serverTime)) / 86_400_000)) : null;
  const expiring = !!ready && days !== null && days > 0 && days <= 7;
  const delivery = displayDelivery(sub);
  const held = sub.rightStatus === "HELD" || delivery === "HELD";
  const review = sub.rightStatus === "LEGACY_REVIEW" || delivery === "REVIEW";
  const waiting = sub.rightStatus === "ACTIVE" &&
    (delivery === "WAITING" || delivery === "NOT_REQUESTED" || delivery === "SCHEDULED");
  const deliveryOrder = waiting ? sub.currentPeriod?.orderId : null;
  const linkDisabled = ready && sub.linkAllowed === false;
  const primary = held || review ? { path: "/account/support", label: "Написать в поддержку" }
    : deliveryOrder ? { path: "/account/orders/" + deliveryOrder, label: "Открыть заказ" }
    : ready && !linkDisabled ? { path: "/account/connect", label: deviceCount === 0 ? "Подключить устройство" : "Перейти к подключению" }
    : props.onSubscription ? null : { path: "/account/subscription", label: "Управлять подпиской" };
  const detail = held ? "Обратитесь в поддержку для уточнения причины приостановки."
    : review ? "Подключение требует проверки. Обратитесь в поддержку."
    : linkDisabled ? "Подписка действует, но получение ссылки ограничено."
    : ready && !unlimited && sub.coverageEndsAt ? "Действует до " + date(sub.coverageEndsAt)
    : ready ? "Без необходимости продления."
    : deliveryOrder ? "Подписка оформлена. Подготавливаем данные для подключения."
    : sub.rightStatus === "SCHEDULED" ? "Данные для подключения станут доступны после начала подписки и подготовки подключения."
    : sub.rightStatus === "EXPIRED" ? "Срок доступа истёк."
    : "Данные для подключения пока не готовы.";
  return <Card className="mzt-subscription-summary" geometry="cipher-duo" geometrySize="panel">
    <div className="mzt-subscription-summary__detail">
      <StatusView presentation={linkDisabled ? subscriptionConnectionStatus(sub.rightStatus, delivery, sub.linkAllowed) : subscriptionHeroStatus(sub.rightStatus, delivery, expiring)} />
      <h2>{unlimited ? "Бессрочная подписка" : "Подписка"}</h2>
      <p className="mz-muted">{detail}</p>
      {sub.currentPeriod && <div className="mzt-hero-devices"><MonitorIcon size={18} />
        <span className="mzt-hero-devices__label">{registrationLabel(deviceCount, devices.data ? devices.data.limit : sub.currentPeriod.deviceLimit)}</span>
        <InfoTip label="Как учитываются устройства" text="Здесь показаны регистрации устройств. Количество подключений к VPN может отличаться." />
      </div>}
      {primary && <div className="mz-actions mzt-subscription-summary__actions">
        <Link className={buttonClass()} to={primary.path}>{primary.label}</Link>
      </div>}
    </div>
    {unlimited ? <InfinityChronograph /> :
      <div className="mzt-hero-clock"><SubscriptionChronograph days={days} warning={expiring} /></div>}
  </Card>;
}

function SubscriptionHero({ summary, orders = [], onSubscription = false }: {
  summary: OwnerSubscription; orders?: OwnerOrderSummary[]; onSubscription?: boolean;
}) {
  const sub = summary.subscription;
  const period = sub?.currentPeriod;
  const latest = orders[0];
  const pendingOrder = !sub && latest?.orderState === "OPEN" ? latest : null;
  const delivery = sub ? displayDelivery(sub) : null;
  const deliveryOrder = sub?.currentPeriod?.orderId && delivery !== "READY" ? sub.currentPeriod.orderId : null;
  const ready = sub?.rightStatus === "ACTIVE" && delivery === "READY";
  // This endpoint returns registered devices. It cannot report live connections.
  const devices = useOwner<OwnerDevices>(ready ? "/me/subscription/devices" : null);
  const deviceCount = devices.isError ? undefined : devices.data?.total;
  const now = Date.parse(summary.serverTime);
  const day = 86_400_000;
  const days = sub?.coverageEndsAt ? Math.max(0, Math.ceil((Date.parse(sub.coverageEndsAt) - now) / day))
    : sub?.rightStatus === "EXPIRED" ? 0 : null;
  const periodEnd = Date.parse(period?.effectiveEndAt ?? "");
  const periodLength = periodEnd - Date.parse(period?.startAt ?? "");
  const fraction = sub?.rightStatus === "ACTIVE" && periodLength > 0
    && period?.effectiveEndAt === sub.coverageEndsAt ? Math.max(0, Math.min(1, (periodEnd - now) / periodLength)) : undefined;
  // Use the same seven-day horizon as the expiring subscriptions segment.
  const expiring = ready && days !== null && days > 0 && days <= 7;
  const headline = sub?.rightStatus === "HELD" ? "Доступ приостановлен"
    : sub?.rightStatus === "EXPIRED" ? "Подписка истекла" : sub?.rightStatus === "SCHEDULED" ? "Подписка запланирована"
    : delivery === "REVIEW" ? "Подключение на проверке"
    : expiring ? "Подписка скоро истечёт"
    : ready ? "Активная подписка"
    : sub?.rightStatus === "ACTIVE" ? "Готовим подключение"
    : pendingOrder?.moneyStatus === "CAPTURE_RECORDED" ? "Оплата подтверждена"
    : pendingOrder?.moneyStatus === "UNKNOWN" ? "Проверяем оплату"
    : pendingOrder?.moneyStatus === "WAITING" ? "Заказ ожидает оплаты" : "Подключите MZT";
  const detail = sub?.rightStatus === "HELD" ? "Напишите в поддержку, чтобы узнать причину приостановки."
    : sub?.rightStatus === "SCHEDULED" ? "Начало следующего периода указано в подписке."
    : sub?.rightStatus === "EXPIRED" ? "Выберите предложение, чтобы возобновить доступ."
    : ready && sub.coverageEndsAt ? `Действует до ${date(sub.coverageEndsAt)}`
    : delivery === "REVIEW" ? "Подключение требует проверки. Обратитесь в поддержку."
    : sub?.rightStatus === "ACTIVE" ? "Подписка действует. Данные для подключения пока не готовы."
    : pendingOrder ? "Состояние операции и доступные действия указаны в заказе."
    : "Выберите срок подписки и лимит устройств.";
  const primary = sub?.rightStatus === "HELD" || delivery === "REVIEW" ? { path: "/account/support", label: "Написать в поддержку" }
    : (pendingOrder || deliveryOrder) ? { path: "/account/orders/" + (pendingOrder?.id ?? deliveryOrder), label: "Открыть заказ" }
    : expiring || sub?.rightStatus === "EXPIRED" ? { path: "/account/plans?renewal=1", label: expiring ? "Продлить" : "Возобновить подписку" }
    : onSubscription && ready ? { path: "/account/plans?renewal=1", label: "Продлить подписку" }
    : ready && deviceCount === 0 ? { path: "/account/connect", label: "Подключить устройство" }
    : sub?.rightStatus === "ACTIVE" || sub?.rightStatus === "SCHEDULED"
      ? onSubscription ? { path: "/account/connect", label: "Перейти к подключению" }
        : { path: "/account/subscription", label: "Управлять подпиской" }
      : { path: "/account/plans", label: "Выбрать тариф" };
  return <Card className="mzt-subscription-summary" geometry="cipher-duo" geometrySize="panel">
    <div className="mzt-subscription-summary__detail">
      <StatusView presentation={subscriptionHeroStatus(sub?.rightStatus, delivery, expiring, pendingOrder?.moneyStatus)} />
      <h2>{headline}</h2>
      <p className="mz-muted">{detail}</p>
      {period && <div className="mzt-hero-devices"><MonitorIcon size={18} />
        <span className="mzt-hero-devices__label">{registrationLabel(deviceCount, devices.data ? devices.data.limit : period.deviceLimit)}</span>
        <InfoTip label="Как учитываются устройства" text="Здесь показаны регистрации устройств. Количество подключений к VPN может отличаться." />
      </div>}
      <div className="mz-actions mzt-subscription-summary__actions">
        <Link className={buttonClass()} to={primary.path}>{primary.label}</Link>
      </div>
    </div>
    <div className="mzt-hero-clock"><SubscriptionChronograph days={days} fraction={fraction} warning={expiring} />
      {days !== null && <InfoTip label="Как рассчитан срок" text="Оставшиеся дни рассчитаны по дате окончания подписки. Кольцо появляется, когда известны обе границы периода." />}
    </div>
      </Card>;
}

export function DashboardPage() {
  const { data: customer } = useMe();
  const overview = useSubscription();
  const orders = useOwner<Page<OwnerOrderSummary>>("/orders?limit=3");
  const paymentsEnabled = useProductConfig().data?.availability.payments === true;
  const reminder = expiryReminder(overview.data,paymentsEnabled,overview.isError);
  return <div className="mzt-dashboard">
    <PageHeader eyebrow={customer?.mztName ? "Добро пожаловать" : undefined} title={customer?.mztName ?? "Мой кабинет"} breakTitleAtSeparators />
    {customer?.mztName === null && <p><Link to="/account/security">Выбрать имя</Link></p>}
    <LoadState pending={overview.isPending} error={overview.error} retry={overview.refetch} layout="subscription" label="Загружаем подписку…" />
    {overview.data && !overview.isError && <>
      <DiscoveryNote summary={overview.data}/>
      {(overview.data.subscription || !overview.data.discoveryState) && <>
        <SubscriptionSummary summary={overview.data} orders={orders.isError ? undefined : orders.data?.items} />
        {reminder && <ExpiryReminder key={reminder.end} {...reminder}/>}
        <ConnectionCard compact canChooseTariff={orders.isSuccess && !orders.data.items.some(order => order.orderState === "OPEN")} />
      </>}
    </>}
    {!overview.isPending && !orders.isPending && <div className="mzt-account-overview-bottom">
      <Card className="mzt-overview-panel mzt-overview-orders">
        <div className="mzt-panel-heading"><h2><ReceiptIcon size={18} />Последние заказы</h2>
          <Link className="mzt-inline-link" to="/account/orders">Все заказы <ArrowRightIcon size={15} /></Link></div>
        <LoadState pending={false} error={orders.error} retry={orders.refetch} />
        {orders.data && !orders.isError && (orders.data.items.length ? <ul className="mzt-latest-orders">
          {orders.data.items.map(order => <li key={order.id}><Link to={`/account/orders/${order.id}`}>
            <span>{titleOf(order.snapshot)}<small>{date(order.createdAt)}</small></span>
            <span className="mzt-latest-orders__amount">{amount(order.snapshot.price.amountMinor, order.snapshot.price.currency)}
              <small><Status registry={moneyStatus} value={order.moneyStatus} mode="compact" /></small></span>
          </Link></li>)}
        </ul> : <div className="mzt-overview-empty"><span className="mzt-overview-tile"><ReceiptIcon size={23}/></span><div><p>Заказов пока нет.</p><p className="mz-muted">Здесь появится история покупок.</p></div></div>)}
      </Card>
      <Card className="mzt-overview-panel mzt-overview-support">
        <div className="mzt-overview-support-body"><span className="mzt-overview-tile">
          <HeadsetIcon size={27}/>
        </span><div><h2>Поддержка</h2><p className="mz-muted">Поможем с заказом или подключением.</p></div></div>
        <Link className="mzt-inline-link mzt-overview-support-link" to="/account/support">Написать в поддержку <ArrowRightIcon size={16}/></Link>
      </Card>
    </div>}
  </div>;
}

export function PlansPage() {
  const overview = useSubscription();
  const salesClosed = useProductConfig().data?.availability.payments === false;
  const catalog = useOwner<{ offers: Offer[] }>("/plans");
  const navigate = useNavigate();
  const [pending, setPending] = useState<string | null>(null);
  const [choice, setChoice] = useState<Offer>();
  const [section] = useSearchParams();
  const renewal = section.get("renewal") === "1";
  const unlimited = overview.data?.subscription?.termType === "UNLIMITED";
  const estimate = useOwner<RenewalPreview>(!unlimited && renewal && choice
    ? "/me/subscription/renewal?" + new URLSearchParams({ offerVersionId: choice.id }) : null);
  const [error, setError] = useState<ErrorPresentation | null>(null);
  const keys = useRef(new Map<string, string>());
  const [unresolved,setUnresolved]=useState<Offer>();
  const [checkoutBlocked,setCheckoutBlocked]=useState(false);
  const inFlight = useRef(false);
  async function buy(offer: Offer) {
    if (inFlight.current || checkoutBlocked || unresolved && unresolved.id!==offer.id || unlimited && !unresolved) return;
    inFlight.current = true;
    const replay=unresolved?.id===offer.id;
    const key = keys.current.get(offer.id) ?? crypto.randomUUID();
    keys.current.set(offer.id, key);
    setPending(offer.id); setError(null);
    try {
      const orderId = checkoutOrderId(await request<unknown>("/orders", {
        method: "POST", body: { offerVersionId: offer.id }, idempotencyKey: key,
      }));
      setUnresolved(undefined);setCheckoutBlocked(false);
      navigate(`/account/orders/${encodeURIComponent(orderId)}`);
    } catch (err) {
      if (!replay && err instanceof ApiError && err.code === "MZT_PURCHASE_NAME_REQUIRED") {
        navigate("/account/security?purchaseName=1");
        return;
      }
      const failure=commerceFailure(err,"checkout",replay);
      setError(failure.presentation);setUnresolved(failure.unknown?offer:undefined);setCheckoutBlocked(failure.blocked);
      if (!failure.unknown && err instanceof ApiError && ["OFFER_CHANGED", "OFFER_UNAVAILABLE"].includes(err.code)) {
        setChoice(undefined);
        await catalog.refetch();
      }
    } finally { inFlight.current = false; setPending(null); }
  }
  const basePrice = choice && catalog.data?.offers.find(offer => offer.durationMonths === 1 &&
    offer.planId === choice.planId && offer.deviceLimit === choice.deviceLimit && offer.price.currency === choice.price.currency);
  const saving = choice && basePrice ? basePrice.price.amountMinor * choice.durationMonths - choice.price.amountMinor : 0;
  // Do not infer an entitlement from a missing or failed overview. Existing checkout recovery stays visible.
  if (!unresolved && !checkoutBlocked && pending === null && (overview.isPending || overview.isError)) return <>
    <PageHeader title={renewal ? "Продление подписки" : "Тарифы"} description="Выберите срок подписки и количество устройств." />
    <LoadState pending={overview.isPending} error={overview.error} retry={overview.refetch} layout="catalog" label="Проверяем подписку…" />
  </>;
  if (unlimited && overview.isSuccess && !unresolved && !checkoutBlocked && pending === null) return <>
    <PageHeader title="Тарифы" description="Управление подпиской MZT" />
    <div className="mzt-unlimited-plans">
      <EmptyState kind="quiet" title="У вас бессрочная подписка" illustration={<InfinityChronograph showLabel={false} />}>
        <p className="mz-muted">Дополнительное продление не требуется.</p>
        <Link className={buttonClass("secondary")} to="/account/subscription">Моя подписка <ArrowRightIcon size={16} /></Link>
      </EmptyState>
    </div>
  </>;
  return <><PageHeader title={renewal ? "Продление подписки" : "Тарифы"} description="Выберите срок подписки и количество устройств." />
    {!unlimited && <LoadState pending={catalog.isPending} error={catalog.error} retry={catalog.refetch} layout="catalog" label="Загружаем тарифы…" />}
    {error && !choice && <ErrorSignal presentation={error} />}
    {unresolved && !choice && <div className="mzt-actions"><Button variant="secondary" onClick={()=>setChoice(unresolved)}>Вернуться к заказу</Button></div>}
    {!unlimited && !catalog.isPending && !catalog.isError && catalog.data?.offers.length === 0 && <EmptyState kind="quiet" title="Доступных предложений пока нет" />}
    {!unlimited && <div className="mzt-grid mzt-catalog">{catalog.data?.offers.map(offer => <OfferCard key={offer.id}
      {...offerDisplay({name:offer.name,amountMinor:offer.price.amountMinor,currency:offer.price.currency,durationMonths:offer.durationMonths,deviceLimit:offer.deviceLimit})}
      mode="catalog" salesClosed={salesClosed} disabled={Boolean(unresolved && unresolved.id!==offer.id)}
      onChoose={() => { if(!unresolved)setError(null); setChoice(unresolved ?? offer); }}/>)}</div>}
    {unlimited && checkoutBlocked && !choice && <p className="mz-muted">Повтор запроса заблокирован. <Link to="/account/orders">Проверьте список заказов</Link> и обратитесь в поддержку.</p>}
    <BottomSheet className="mzt-checkout-dialog" open={!!choice} title="Проверьте условия" busy={pending !== null} onClose={() => setChoice(undefined)}>
      {choice && <><h3>{choice.name}</h3><RecordFacts density="balanced" className="mzt-checkout-facts" items={[
        {key:"total",label:"Итого",value:<strong>{amount(choice.price.amountMinor, choice.price.currency)}</strong>,numeric:true},
        {key:"duration",label:"Срок",value:formatDuration(choice.durationMonths, "month", "compact") ?? "—"},
        ...(choice.durationMonths > 1 ? [{key:"monthly",label:"В среднем за месяц",value:"≈ "+amount(
          Math.round(choice.price.amountMinor / choice.durationMonths), choice.price.currency),numeric:true}] : []),
        ...(saving > 0 ? [{key:"saving",label:"Экономия против помесячной оплаты",value:amount(saving, choice.price.currency),numeric:true}] : []),
        {key:"devices",label:"Устройства",value:"До "+(formatInteger(choice.deviceLimit) ?? "—"),numeric:true},
      ]}/>
        {renewal && !unlimited && <><LoadState pending={estimate.isPending} error={estimate.error} retry={estimate.refetch} motion="dots" label="Рассчитываем срок продления…" />
          {estimate.data && !estimate.isError && <p>Предварительная дата окончания: {date(estimate.data.estimatedEndAt)}.
            Фактический срок определяется после подтверждения оплаты.</p>}</>}
        <p className="mzt-checkout-note"><ClockIcon size={16} /><span>Цена, срок и лимит сохранятся до даты, указанной в созданном заказе. Способ оплаты выбирается после создания. Списания пока не будет.</span></p>
        <ProductLinks kind="legal" />
        {salesClosed && <p role="status">Покупка временно недоступна.</p>}
        {error && <ErrorSignal presentation={error} />}
        {checkoutBlocked && <p className="mz-muted">Повтор запроса заблокирован. Проверьте список заказов и обратитесь в поддержку.</p>}
        <div className="mz-actions mzt-checkout-actions"><Button variant="quiet" disabled={!!pending} onClick={() => setChoice(undefined)}>Отмена</Button>
          <LivingActionButton working={!!pending} disabled={checkoutBlocked || salesClosed || (unlimited && !unresolved) || (renewal && !unlimited && (!estimate.data || estimate.isError))} onClick={() => void buy(choice)} label={unresolved?"Повторить тот же запрос":"Создать заказ"} /></div></>}
    </BottomSheet>
  </>;
}

export function PageList<T extends { id: string }>({ path, empty, emptyIcon, emptyDescription, render, refetchInterval, timeline = false, compact = false, records = false }: {
  path: string; empty: string; emptyIcon?: IconName | ComponentType<{ size?: number }>; emptyDescription?: string; refetchInterval?: number; timeline?: boolean; compact?: boolean; records?: boolean; render: (item: T) => ReactNode;
}) {
  const [cursor, setCursor] = useState<string>();
  const suffix = cursor ? `?${new URLSearchParams({ cursor })}` : "";
  const query = useOwner<Page<T>>(path + suffix, refetchInterval);
  return <>
    <LoadState pending={query.isPending} error={query.error} retry={query.refetch} layout={compact ? "compact-records" : "records"} label="Загружаем список…" />
    {!query.isPending && !query.isError && query.data?.items.length === 0 && <EmptyState kind={cursor ? "search" : "quiet"} density={compact ? "compact" : "regular"} title={cursor ? "На этой странице записей нет" : empty} icon={emptyIcon}>{!cursor && emptyDescription && <p className="mz-muted">{emptyDescription}</p>}</EmptyState>}
    {query.data && !query.isError && (records ? <RecordList>{query.data?.items.map(item => <li key={item.id}>{render(item)}</li>)}</RecordList> : timeline ? <div className="mzt-history-list"><Timeline>
      {query.data?.items.map(item => <li key={item.id}>{render(item)}</li>)}
    </Timeline></div> : compact ? <ul className="mzt-compact-list">{query.data?.items.map(item => <li key={item.id}>{render(item)}</li>)}</ul> : <div className="mzt-stack">{query.data?.items.map(item => <Panel key={item.id}>{render(item)}</Panel>)}</div>)}
    <Pagination onFirst={cursor ? () => setCursor(undefined) : undefined}
      onNext={query.data?.nextCursor ? () => setCursor(query.data!.nextCursor!) : undefined} />
  </>;
}

function OrderFacts({ order }: { order: OwnerOrderSummary }) {
  return <RecordFacts divided items={[
    {key:"order",label:"Заказ",value:<Status registry={orderState} value={order.orderState}/>},
    {key:"payment",label:"Оплата",value:<Status registry={moneyStatus} value={order.moneyStatus}/>},
    {key:"delivery",label:"Выдача",value:<Status registry={deliveryStatus} value={order.deliveryStatus}/>},
    {key:"created",label:"Создан",value:date(order.createdAt)},
    {key:"expires",label:"Окно оплаты",value:date(order.expiresAt)},
  ]}/>;
}

export function OrdersPage() {
  return <><OrdersPageHeader/><PageList<OwnerOrderSummary> path="/orders" records empty="Заказов пока нет." render={order =>
    <RecordCard density="balanced" reference={<span title={order.id}>Заказ / № {shortReference(order.id)}</span>}
      status={<Status registry={moneyStatus} value={order.moneyStatus} mode="compact"/>}
      title={titleOf(order.snapshot)} icon={ReceiptIcon}
      meta={<>{formatDuration(order.snapshot.durationMonths, "month", "compact") ?? "—"} · до {deviceCountText(order.snapshot.deviceLimit)}<br/>{date(order.createdAt)}</>}
      value={amount(order.snapshot.price.amountMinor, order.snapshot.price.currency)}
      action={<SpatialOrderLink id={order.id} title={titleOf(order.snapshot)}/>}
      detailsLabel="Детали заказа" detailsIcon={ReceiptIcon}
      details={<><RecordReference value={order.id} label="Идентификатор заказа" copy/><OrderFacts order={order}/></>}
    />} /></>;
}

export function OrderPage() {
  const { id } = useParams();
  return <OrderDetail key={id} id={id ?? ""}/>;
}
function OrderDetail({id}:{id:string}) {
  const path = `/orders/${encodeURIComponent(id)}`;
  const cache=useQueryClient();
  const {data:customer}=useMe();
  const query = useOwner<OwnerOrderDetail>(path);
  const order = query.data;
  const spatial=useSpatialOrder(id,Boolean(order && !query.isError));
  const [error, setError] = useState<ErrorPresentation | null>(null);
  const [pending, setPending] = useState(false);
  const key = useRef(new Map<string, string>());
  const sending=useRef(false);
  const [unknownChannel,setUnknownChannel]=useState<PaymentChannel>();
  const [paymentBlocked,setPaymentBlocked]=useState(false);
  const [receipt,setReceipt]=useState<ReturnType<typeof paymentReceipt>["attempt"]>();
  const [refreshFailed,setRefreshFailed]=useState(false);
  const [needsName, setNeedsName] = useState(false);
  async function refreshPayment(){
    try {
      await query.refetch({throwOnError:true});
      await cache.invalidateQueries({queryKey:["owner",customer?.id,customer?.sessionId,path+"/payments"]},{throwOnError:true});
      setRefreshFailed(false);
    } catch {setRefreshFailed(true);}
  }
  async function startPayment(channel: PaymentChannel) {
    if(sending.current || paymentBlocked || refreshFailed || unknownChannel && unknownChannel!==channel ||
      !order?.canStartPayment || !order.allowedChannels.includes(channel))return;
    sending.current=true;
    const replay=unknownChannel===channel;
    const idempotencyKey=key.current.get(channel) ?? crypto.randomUUID();
    key.current.set(channel,idempotencyKey);
    setPending(true);setError(null);setNeedsName(false);
    try {
      const result=paymentReceipt(await request<unknown>(path+"/payments",{
        method:"POST",body:{channel},idempotencyKey,
      }),channel);
      setReceipt(result.attempt);setUnknownChannel(undefined);setPaymentBlocked(false);
      if(result.nextAction.type==="REDIRECT") {
        try {window.location.assign(result.nextAction.url);}
        catch {setRefreshFailed(true);}
      } else await refreshPayment();
    } catch(err) {
      if(!replay && err instanceof ApiError && err.code==="MZT_PURCHASE_NAME_REQUIRED")setNeedsName(true);
      else {
        const failure=commerceFailure(err,"payment",replay);
        setUnknownChannel(failure.unknown?channel:undefined);setPaymentBlocked(failure.blocked);setError(failure.presentation);
      }
    } finally {sending.current=false;setPending(false);}
  }
  return <><Breadcrumbs><Link to="/account/orders"><ArrowLeftIcon size={16} />Все заказы</Link></Breadcrumbs>
    <PageHeader title="Заказ" description="Условия предложения, оплата и состояние выдачи." />
    {needsName && <ErrorSignal appearance="edge" presentation={{ kind: "validation", tone: "attention",
      title: "Требуется имя", description: "Перед оплатой выберите имя." }}>
      <Link to="/account/security?purchaseName=1">Перейти в профиль</Link>
    </ErrorSignal>}
    {error && <ErrorSignal presentation={error}/>}
    {paymentBlocked && <p className="mz-muted">Повтор запроса заблокирован. Обратитесь в поддержку.</p>}
    {receipt && <LivingActionStatus state={{phase:"acknowledged",refresh:refreshFailed?"failed":"current"}}/>}
    {receipt && <p>Ответ по платёжной попытке: <Status registry={paymentAttemptStatus} value={receipt.status}/></p>}
    {refreshFailed && <Button variant="secondary" disabled={pending} onClick={()=>void refreshPayment()}>Обновить данные оплаты</Button>}
    <LoadState pending={query.isPending} error={query.error} retry={query.refetch} layout="detail" label="Загружаем заказ…" />
    {order && !query.isError && <>
      <Panel className="mzt-order-spatial-target"><span ref={spatial} aria-hidden="true" className="mzt-spatial-surface"/><div className="mzt-feature-row mzt-order-summary-heading"><div><h2>{titleOf(order.snapshot)}</h2><p className="mz-muted">{formatDuration(order.snapshot.durationMonths, "month", "compact") ?? "—"} · до {deviceCountText(order.snapshot.deviceLimit)}</p></div>
        <p className="mzt-price">{amount(order.snapshot.price.amountMinor, order.snapshot.price.currency)}</p></div>
        <OrderFacts order={order} />
        <div className="mz-actions"><Link className={buttonClass(order.canStartPayment && order.allowedChannels.length > 0 ? "quiet" : "secondary")} to={`/account/support?orderId=${order.id}`}><HeadsetIcon size={17} />Помощь с заказом</Link></div>
        {order.allowedChannels.length === 0 && <div className="mzt-notice"><ClockIcon size={18} /><p>Оплата сейчас недоступна.</p></div>}
        {order.canStartPayment && order.allowedChannels.map(channel =>
          <LivingActionButton key={channel} working={pending} disabled={paymentBlocked || refreshFailed || Boolean(unknownChannel && unknownChannel!==channel)} onClick={()=>void startPayment(channel)} label={unknownChannel===channel?"Повторить тот же запрос":channel==="SBP"?"СБП":"Карта"}/>)}
      </Panel>
      {order.refunds.length > 0 && <section className="mzt-stack" aria-label="Подтверждённые возвраты">
        <h2 className="mzt-section-title"><ReceiptIcon size={19}/>Подтверждённые возвраты</h2>
        <RecordList label="Возвраты по заказу">{order.refunds.map(refund => <li key={refund.id}>
          <RecordCard density="compact" reference="Возврат" title={amount(refund.amountMinor, refund.currency)}
            body={<RecordFacts density="compact" items={[{key:"confirmed",label:"Подтверждён",value:date(refund.confirmedAt),wide:true}]}/>}/>
        </li>)}</RecordList>
      </section>}
      <h2 className="mzt-section-title"><CardIcon size={19} />Попытки оплаты</h2>
      <PageList<OwnerPayment> key={order.id} path={path + "/payments"} timeline empty="Платёжных попыток пока нет." render={attempt => <>
        <p><Status registry={paymentAttemptStatus} value={attempt.status} /> · {date(attempt.updatedAt)}</p>
        {attempt.confirmedCaptures.length > 0 && <RecordFacts density="compact" items={attempt.confirmedCaptures.map(fact => ({
          key:fact.id,label:"Подтверждённое поступление",wide:true,value:<>{amount(fact.amountMinor, fact.currency)} · {date(fact.confirmedAt)}</>,
        }))}/>}
      </>} />
    </>}
  </>;
}

export function SubscriptionPage() {
  const overview = useSubscription();
  const sub = overview.data?.subscription;
  const delivery = sub ? displayDelivery(sub) : null;
  return <><PageHeader title="Подписка" description="Управляйте подпиской и следите за сроком её действия." />
    <LoadState pending={overview.isPending} error={overview.error} retry={overview.refetch} layout="subscription" label="Загружаем подписку…" />
    {overview.data && !overview.isError && <>
      <DiscoveryNote summary={overview.data}/>
      {(sub || !overview.data.discoveryState) && <SubscriptionSummary summary={overview.data} onSubscription />}
    </>}
    {sub && delivery && !overview.isError && <Panel>
      <h2>Состояние подписки</h2>
      <div className="mzt-subscription-connection"><span className="mz-muted">Подключение</span><StatusView presentation={subscriptionConnectionStatus(sub.rightStatus, delivery, sub.linkAllowed)} /></div>
      <Disclosure className="mzt-disclosure" icon={LinkIcon} label="Подробности подключения">
        <RecordFacts density="compact" items={[
          {key:"observed",label:"Последняя проверка",value:date(sub.delivery.observedAt)},
          {key:"end",label:"Окончание покрытия",value:date(sub.coverageEndsAt)},
          {key:"boundary",label:"Следующее изменение",value:date(sub.nextBoundaryAt)},
        ]}/>
      </Disclosure>
    </Panel>}
    <h2 className="mzt-section-title"><HistoryIcon size={19} />История подписки</h2>
    <PageList<OwnerPeriod> path="/me/subscription/periods" records empty="История пока пуста" emptyIcon={HistoryIcon} emptyDescription="Здесь будут отображаться активации и продления подписки." render={period =>
      <RecordCard density="balanced" reference={<span title={period.id}>Период / № {shortReference(period.id)}</span>}
        status={sub?.currentPeriod?.id === period.id ? <Status registry={subscriptionPeriodContext} value="CURRENT" mode="compact"/> : undefined}
        title={period.snapshot ? titleOf(period.snapshot) : ({ PURCHASE: "Покупка", COMPENSATION: "Компенсация", PANEL: "Синхронизированная подписка", ADMIN: "Изменение подписки" })[period.kind]}
        icon={CalendarIcon} meta={<>{period.termType === "UNLIMITED" && "∞ Бессрочно · "}{date(period.startAt)} — {date(period.effectiveEndAt)}</>}
        value={deviceCountText(period.deviceLimit, false)}
        action={period.orderId ? <Link className="mzt-record-link" to={`/account/orders/${period.orderId}`}>Посмотреть заказ <ArrowRightIcon size={16}/></Link> : undefined}
        detailsLabel="Сведения о периоде" detailsIcon={CalendarIcon}
        details={<>
          <RecordReference value={period.id} label="Идентификатор периода" copy/>
          {period.adjustments.map(item => <p key={item.id}>Изменение срока с {date(item.effectiveAt)}</p>)}
        </>}
      />} />
  </>;
}


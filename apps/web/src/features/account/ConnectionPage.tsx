import { AlertTriangleIcon, CalendarRepeatIcon, KeyIcon, LinkIcon, QrCodeIcon, MonitorIcon, ArrowRightIcon, ChevronDownIcon } from "@vpn/ui/atelier";
import { ConnectionSymbol } from "./connection-symbol";
import { ErrorSignal } from "@vpn/ui/error-signal";
import { DeviceRecord, deviceRecordIcon } from "@vpn/ui/records";
import { EmptyState } from "@vpn/ui/empty";
import "@vpn/ui/empty/style.css";
import "@vpn/ui/records/style.css";
import "./device-record.css";
import { SecretCopyField, DeviceCapacity } from "./ContextualControls";
import type { ErrorPresentation } from "@vpn/shared/errors/core";
import { accountError } from "./errors";
import { accessFailure, accessUnresolved, parseAccessReceipt, type AccessKind } from "./access-execution";
import { useAccessRecovery } from "./access-recovery";
import type { AccessTarget } from "./access-recovery-store";
import { Status, StatusView } from "@vpn/ui/status";
import { panelAccessStatus } from "@vpn/ui/status/registry/access";
import { connectionPresentation } from "./status-presentation";
import { Button, Card, ConfirmDialog, ConfirmationBridge, LivingActionStatus, IconButton, InfoTip, PageHeader, PlatformSelector, type PlatformChoice, buttonClass } from "@vpn/ui";
import qrcode from "qrcode-generator";
import { useEffect, useId, useLayoutEffect, useRef, useState, type Ref } from "react";
import { Link } from "react-router";
import { useProductConfig } from "../../config";
import type { OwnerDevices, OwnerSubscription, PanelAccessManagement } from "@vpn/shared";
import { request } from "../../api/client";
import { deviceCountText, date, displayDelivery, LoadState, useOwner } from "./account";
import { discoveryRefreshInterval } from "./language";

export function makeQr(value: string) {
  const qr = qrcode(0, "M");
  qr.addData(value, "Byte");
  qr.make();
  const cells = qr.getModuleCount();
  let path = "";
  for (let row = 0; row < cells; row++) {
    for (let col = 0; col < cells; col++) if (qr.isDark(row, col)) path += `M${col + 4},${row + 4}h1v1h-1z`;
  }
  return { path, size: cells + 8 };
}

export function ConnectionCard({ compact = false, canChooseTariff = false, disclosureOpen = true }: { compact?: boolean; canChooseTariff?: boolean; disclosureOpen?: boolean }) {
  const query = useOwner<OwnerSubscription>("/me/subscription", summary => discoveryRefreshInterval(summary) || (summary?.subscription ? 10_000 : false));
  const sub = query.data?.subscription;
  const access = useOwner<PanelAccessManagement>(sub?.rightStatus === "ACTIVE" ? "/me/subscription/management" : null, 10_000);
  const rotationPending = access.data?.actions.some(action => action.kind === "ROTATE" && ["QUEUED", "DISPATCHED", "REVIEW"].includes(action.status));
  const [revealed, setRevealed] = useState<{ id: string; url: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<ErrorPresentation | null>(null);
  const requestRef = useRef<AbortController>(null);
  const revealButton = useRef<HTMLButtonElement>(null);
  const privateRoot = useRef<HTMLDivElement>(null);
  const focusDisclosure = useRef(false);
  const restoreRevealFocus = useRef(false);
  const delivery = sub ? displayDelivery(sub) : null;
  const allowed = sub?.linkAllowed !== false;
  const ready = disclosureOpen && allowed && !rotationPending && !query.isError && delivery === "READY" && sub?.rightStatus === "ACTIVE";
  const connection = connectionPresentation(sub?.rightStatus, delivery, Boolean(rotationPending), allowed, ready);
  const periodId = sub?.currentPeriod?.id;
  const visible = ready && revealed?.id === periodId ? revealed : null;
  useEffect(() => {
    setRevealed(current => ready && current?.id === periodId ? current : null);
    const hide = () => { focusDisclosure.current=false; restoreRevealFocus.current=false; requestRef.current?.abort(); setRevealed(null); };
    window.addEventListener("pagehide", hide);
    return () => { window.removeEventListener("pagehide", hide); requestRef.current?.abort(); };
  }, [ready, periodId]);
  // Restore focus only for an intentional handoff or expiry of a focused
  // private control. Never steal focus from another action while awaiting I/O.
  useLayoutEffect(() => {
    if (visible) {
      if (focusDisclosure.current && document.activeElement===document.body) {
        privateRoot.current?.querySelector<HTMLButtonElement>(".mzt-secret-rail button[aria-pressed]")?.focus();
      }
      focusDisclosure.current=false;
    } else {
      if (restoreRevealFocus.current && ready) revealButton.current?.focus();
      restoreRevealFocus.current=false;
      if (!ready) focusDisclosure.current=false;
    }
  }, [visible,ready]);
  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(() => {
      restoreRevealFocus.current=Boolean(privateRoot.current?.contains(document.activeElement));
      setRevealed(null);
    }, 60_000);
    return () => clearTimeout(t);
  }, [visible]);
  async function reveal() {
    if (!periodId || !ready || requestRef.current) return;
    const controller = new AbortController();
    requestRef.current = controller;
    focusDisclosure.current=document.activeElement===revealButton.current;
    setPending(true); setMessage(null);
    try {
      const { subscriptionUrl: url } = await request<{ subscriptionUrl: string }>("/me/subscription/access", { method: "POST", body: {}, signal: controller.signal });
      if (new URL(url).protocol !== "https:") throw new Error();
      if (controller.signal.aborted) return;
      setRevealed({ id: periodId, url });
    } catch (err) {
      focusDisclosure.current=false;
      if (controller.signal.aborted) return;
      setRevealed(null);
      setMessage(accountError(err, "read"));
      await query.refetch();
    } finally { requestRef.current = null; setPending(false); }
  }
  const status = <StatusView presentation={connection} />;
  const revealAction = ready && !visible && <Button ref={revealButton} variant="secondary" loading={pending} onClick={() => void reveal()}>
    <LinkIcon size={17}/>Показать ссылку
  </Button>;
  return <>
    {!compact && <LoadState pending={query.isPending} error={query.error} retry={query.refetch} layout="detail" label="Загружаем сведения о подключении…" />}
    {query.data && !query.isError && <Card className={compact ? "mzt-connection mzt-overview-connection" : "mzt-connection"}>
      <div className="mzt-connection-heading"><h2><KeyIcon size={20} />Данные для подключения</h2>
        {!compact && status}</div>
      <div className="mzt-connection__row">
        <span className="mzt-connection__icon">{compact ? <ConnectionSymbol state={ready ? "ready" : !sub || sub.rightStatus === "HELD" || !allowed ? "locked" : sub.rightStatus === "EXPIRED" ? "expired" : delivery === "REVIEW" ? "review" : "waiting"}/> : <LinkIcon size={20}/>}</span>
        <div>
          <p className="mzt-connection__name">{compact && !ready ? !sub ? "Доступ не активирован" : connection.label : "Ссылка подписки"}</p>
          {ready ? <p className="mz-muted">Для импорта в VPN-клиент</p>
            : <p className="mz-muted">{!sub ? compact ? "Ссылка появится после оформления подписки." : "Выберите тариф, чтобы получить доступ к VPN." : sub.rightStatus === "HELD" ? "Доступ приостановлен. Обратитесь в поддержку." :
              sub.rightStatus === "EXPIRED" ? "Продлите подписку, чтобы получить данные подключения." :
              sub.rightStatus === "SCHEDULED" ? "Данные станут доступны после начала подписки и подготовки подключения." :
              rotationPending ? "Новая ссылка пока не готова." : !allowed ? "Получение ссылки отключено. По вопросам доступа обратитесь в поддержку." :
              delivery === "REVIEW" ? "Подключение требует проверки. Обратитесь в поддержку." : "Мы пока не можем показать ссылку. Проверьте состояние подключения позже."}</p>}
          {!compact && sub?.delivery.observedAt && <p className="mz-muted">Последнее подтверждение {date(sub.delivery.observedAt)}</p>}
        </div>
        {!compact && revealAction}
      </div>
      {compact && <>{revealAction}<div className="mzt-overview-footer">{status}{!sub && canChooseTariff && <Link className="mzt-inline-link" to="/account/plans">Выбрать тариф <ArrowRightIcon size={15}/></Link>}</div></>}
      {message && <ErrorSignal presentation={message} />}
      {visible && <PrivateConnection key={visible.id} value={visible.url} rootRef={privateRoot} onHide={() => {
        restoreRevealFocus.current=true;
        setRevealed(null);
      }}/>}
    </Card>}
  </>;
}

/** Exists only during authorized disclosure. Generate QR on demand. */
function PrivateConnection({ value, onHide, rootRef }: { value: string; onHide: () => void; rootRef: Ref<HTMLDivElement> }) {
  const id = useId();
  const [visible, setVisible] = useState<{ qr: ReturnType<typeof makeQr> } | null>(null);
  const [qrError, setQrError] = useState(false);
  function toggleQr() {
    setQrError(false);
    if (visible) { setVisible(null); return; }
    try { setVisible({ qr: makeQr(value) }); }
    catch { setQrError(true); }
  }
  return <div className="mzt-private" ref={rootRef}>
    <p className="mz-muted">Ссылка даёт доступ к вашей подписке. Данные скроются через минуту.</p>
    <SecretCopyField label="Ссылка подписки" value={value}/>
    <div className="mzt-private-actions">
      <Button variant="secondary" className="mzt-private-qr-toggle" aria-expanded={Boolean(visible)} aria-controls={id} onClick={toggleQr}>
        <QrCodeIcon size={17}/>{visible ? "Скрыть QR" : "Показать QR"}
      </Button>
      <Button variant="quiet" onClick={onHide}>Скрыть данные</Button>
    </div>
    {qrError && <p role="alert" className="mz-muted">Не удалось создать QR-код. Используйте ссылку подписки.</p>}
    <div className="mzt-private-qr" id={id} hidden={!visible}>
      {visible && <><svg className="mzt-qr" role="img" aria-label="QR-код подписки"
            viewBox={`0 0 ${visible.qr.size} ${visible.qr.size}`}>
            <rect width="100%" height="100%" fill="white" /><path fill="black" d={visible.qr.path} />
          </svg><p className="mz-muted">Отсканируйте код на другом устройстве.</p></>}
    </div>
  </div>;
}

const platforms = {
  ios: { label: "iPhone и iPad", source: "App Store" },
  android: { label: "Android", source: "Google Play" },
  androidTv: { label: "Android TV", source: "Google Play на телевизоре" },
  appleTv: { label: "Apple TV", source: "App Store на Apple TV" },
  windows: { label: "Windows", source: "сайта разработчика" },
  mac: { label: "macOS", source: "App Store или сайта разработчика" },
  other: { label: "Другое устройство", source: null },
} satisfies Record<string, { label: string; source: string | null }>;
type Platform = PlatformChoice | "other";

function detectedPlatform(): Platform {
  const ua = navigator.userAgent;
  if (/AppleTV|tvOS/i.test(ua)) return "appleTv";
  if (/Android.*(?:TV|AFT)|GoogleTV/i.test(ua)) return "androidTv";
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  if (/Android/i.test(ua)) return "android";
  if (/Windows/i.test(ua)) return "windows";
  if (/Macintosh/i.test(ua)) return "mac";
  return "other";
}

function RegisteredDevices({ enabled }: { enabled: boolean }) {
  const [open,setOpen]=useState(false);
  const [draft,setDraft]=useState<AccessTarget>();
  const [dialogOpen,setDialogOpen]=useState(false);
  const [inlinePreferred,setInlinePreferred]=useState(false);
  const [localError,setError]=useState<ErrorPresentation|null>(null);
  const {store,state}=useAccessRecovery();
  const {attempt,receipt:observed,refreshFailed,refreshing}=state;
  const target=attempt?.target ?? draft;
  const uncertain=attempt?.phase==="unknown";
  const retryBlocked=attempt?.phase==="unknown" && attempt.retryBlocked;
  const pending=attempt?.phase==="sending" || Boolean(refreshing);
  const error=attempt?.phase==="unknown"?attempt.error:localError;
  const devices=useOwner<OwnerDevices>(enabled && open?"/me/subscription/devices":null,10_000);
  const access=useOwner<PanelAccessManagement>(enabled || target || observed?"/me/subscription/management":null,5_000);
  useEffect(()=>{if(access.data)store.observe(access.data.actions);},[store,access.data]);
  const active=access.data?.actions.find(accessUnresolved);
  const latest=observed ?? access.data?.actions[0];
  const blocked=Boolean(active || observed && accessUnresolved(observed) || uncertain || pending || refreshFailed || access.isError);
  const matchingDevice=target?.kind==="UNLINK_ONE" && Boolean(target.selector) &&
    enabled && open && !devices.isError && devices.data?.items.some(item=>item.selector===target.selector);
  const inline=Boolean(inlinePreferred && matchingDevice);
  const confirmDisabled=Boolean(retryBlocked || !access.data?.enabled ||
    (!uncertain && (!enabled || blocked || target?.kind==="UNLINK_ONE" && !matchingDevice)));
  useEffect(()=>{
    if(inlinePreferred && !matchingDevice)setInlinePreferred(false);
  },[inlinePreferred,matchingDevice]);
  function choose(kind:AccessKind,label:string,selector?:string){
    if(!store.isActive() || !enabled || blocked || target || store.getSnapshot().attempt)return;
    setError(null);setDraft({kind,label,selector,key:crypto.randomUUID()});setInlinePreferred(kind==="UNLINK_ONE");setDialogOpen(true);
  }
  function close(){
    if(store.getSnapshot().attempt?.phase==="sending")return;
    setDialogOpen(false);setInlinePreferred(false);setDraft(undefined);setError(null);
  }
  async function refresh(id:string,alreadyStarted=false){
    if(!alreadyStarted && !store.beginRefresh(id))return;
    try {
      const updated=await access.refetch({throwOnError:true});
      if(!store.isActive())return;
      if(updated.data)store.observe(updated.data.actions);
      if(enabled && open)await devices.refetch({throwOnError:true});
      store.finishRefresh(id,false);
    } catch {store.finishRefresh(id,true);}
  }
  async function submit(){
    if(!target || confirmDisabled)return;
    const claim=store.claim(target);
    if(!claim)return;
    setError(null);
    try {
      const original=claim.target;
      const response=parseAccessReceipt(await request<unknown>("/me/subscription/management",{method:"POST",idempotencyKey:original.key,
        body:{kind:original.kind,...(original.selector && {selector:original.selector})}}),original.kind);
      if(!store.acknowledge(claim,response))return;
      setDraft(undefined);setDialogOpen(false);setInlinePreferred(false);
      await refresh(response.id,true);
    } catch(cause){
      const failure=accessFailure(cause,uncertain);
      store.fail(claim,failure);
      if(store.isActive() && failure.release)setError(failure.presentation);
    }
  }
  const confirmationCopy=target && <>
    <p>{target.kind==="ROTATE" ? "Старая ссылка и выданные через неё данные перестанут работать. Импортируйте новую подписку на своих устройствах." :
      target.kind==="UNLINK_ALL" ? "Все зарегистрированные устройства будут отвязаны. Они смогут зарегистрироваться снова при следующем импорте действующей подписки." :
      "Устройство сможет зарегистрироваться снова при следующем импорте действующей подписки."}</p>
    {target.kind==="ROTATE" && access.data && <p>Доступно перевыпусков: {access.data.remaining} из 2.</p>}
    {target.kind==="UNLINK_ONE" && !matchingDevice && !uncertain && !attempt &&
      <p className="mz-muted">Устройство больше не отображается в списке. Закройте подтверждение и обновите данные.</p>}
    {error && <ErrorSignal presentation={error}/>}
    {retryBlocked && <p className="mz-muted">Повтор запроса заблокирован. Обратитесь в поддержку.</p>}
  </>;
  if(!enabled && !target && !observed)return null;
  return <Card className="mzt-panel">
    <h2 className="mzt-section-title"><MonitorIcon size={20} />Зарегистрированные устройства</h2>
    <p className="mz-muted">Здесь отображаются зарегистрированные устройства, а не текущие VPN-подключения.</p>
    {enabled && access.data?.enabled && <div className="mzt-actions">
      <Button variant="secondary" disabled={blocked || !access.data.linkAllowed || access.data.remaining === 0}
        onClick={() => choose("ROTATE", "Перевыпустить ссылку подписки")}>Перевыпустить ссылку</Button>
      <p>Доступно перевыпусков: {access.data.remaining} из 2.</p>
      <InfoTip label="Что происходит при перевыпуске" text="Старая ссылка перестанет работать. Новую нужно импортировать на своих устройствах." />
    </div>}
    {latest && <div role="status"><Status registry={panelAccessStatus} value={latest.status} mode="detailed" />{latest.status === "REVIEW" && <p className="mz-muted">Обратитесь в поддержку.</p>}</div>}
    {observed && accessUnresolved(observed) && <LivingActionStatus state={{phase:observed.status==="REVIEW"?"unknown":"external-waiting"}} appearance="bare"/>}
    {refreshFailed && <div><p role="status" className="mz-muted">Запрос принят. Не удалось обновить данные.</p>
      <Button variant="secondary" loading={refreshing} onClick={()=>{if(observed)void refresh(observed.id)}}>Обновить данные</Button></div>}
    {attempt?.phase==="sending" && !dialogOpen && <LivingActionStatus state={{phase:"working"}} appearance="edge"/>}
    {uncertain && target && !dialogOpen && <div className="mzt-actions">
      <LivingActionStatus state={{phase:"unknown"}} appearance="edge"/>
      <Button variant="secondary" onClick={()=>{setInlinePreferred(false);setDialogOpen(true)}}>Вернуться к операции</Button>
    </div>}
    {target && !inline && <ConfirmDialog open={dialogOpen} busy={pending} appearance="cipher" impact="critical" headerIcon={target.kind==="ROTATE"?KeyIcon:"unlink"}
      headerContext="Управление VPN-доступом" title={target.label} confirmLabel={uncertain?"Повторить тот же запрос":target.kind==="ROTATE"?"Перевыпустить":"Отвязать"}
      confirmDisabled={confirmDisabled} onClose={close} onConfirm={()=>void submit()}>
      {confirmationCopy}
    </ConfirmDialog>}
    {enabled && <Button variant="secondary" aria-expanded={open} disabled={inline && dialogOpen} onClick={() => setOpen(!open)}>
      {open ? "Скрыть устройства" : "Показать устройства"}
    </Button>}
    {enabled && open && <>
      <LoadState pending={devices.isPending} error={devices.error} retry={devices.refetch} layout="compact-records" label="Получаем зарегистрированные устройства…" />
      {devices.data && <>
        <DeviceCapacity total={devices.data.total} limit={devices.data.limit} stale={devices.isError}/>
        {!devices.isPending && !devices.isError && devices.data.items.length === 0 && <EmptyState kind="quiet" density="compact" icon={MonitorIcon} title={devices.data.total === 0 ? "Зарегистрированных устройств пока нет." : "В полученном списке нет записей."} />}
        {access.data?.enabled && devices.data.total > 0 && <Button variant="danger" disabled={blocked}
          onClick={() => choose("UNLINK_ALL", "Отвязать все устройства")}><AlertTriangleIcon size={16}/>Отвязать все устройства</Button>}
        <ul className="mzt-device-list">{devices.data.items.map((item, index) => <li key={item.selector ?? item.registeredAt + index}>
          <DeviceRecord name={item.model || item.platform || "Модель не указана"} icon={deviceRecordIcon(item.platform)}
            platform={item.model ? item.platform : null} registered={date(item.registeredAt)} updated={date(item.updatedAt)}
            status={devices.isError ? "STALE" : "REGISTERED"}
            action={access.data?.enabled && item.selector ? <IconButton className="mzt-device-unlink" icon="unlink"
              label={"Отвязать "+(item.model || item.platform || "устройство")} title="Отвязать устройство"
              aria-disabled={blocked || Boolean(target)} onClick={event=>{
                if(blocked || target)return;
                // Keep the actual trigger focusable so the existing bridge can restore it on Escape/cancel.
                event.currentTarget.focus({preventScroll:true});
                choose("UNLINK_ONE","Отвязать "+(item.model || item.platform || "устройство"),item.selector);
              }}/> : undefined}/>
          {inline && target && target.selector===item.selector && <ConfirmationBridge open={dialogOpen}
            title={target.label+"?"} icon="unlink" context="Управление VPN-доступом" impact="critical"
            confirmLabel={uncertain?"Повторить тот же запрос":"Отвязать"} busy={pending} confirmDisabled={confirmDisabled}
            onClose={close} onConfirm={()=>void submit()}>{confirmationCopy}</ConfirmationBridge>}
        </li>)}</ul>
        {devices.data.items.length < devices.data.total && <p>Показаны доступные записи списка.</p>}
      </>}
    </>}
  </Card>;
}

export function ConnectionPage() {
  const [platform, setPlatform] = useState(detectedPlatform);
  const [otherDevice, setOtherDevice] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const selection = platforms[platform];
  const paymentsEnabled = useProductConfig().data?.availability.payments === true;
  const overview = useOwner<OwnerSubscription>("/me/subscription");
  const subscription = !overview.isError && overview.data?.subscription;
  const period = subscription && subscription.currentPeriod;
  return <><PageHeader title="Подключение" description="Добавьте подписку MZT в VPN-клиент." />
    <Card className="mzt-panel" id="connect-guide">
      <h2>Выберите платформу</h2>
      <PlatformSelector value={platform === "other" ? null : platform} controls="connect-platform-guide"
        onChange={key => { setPlatform(key); setOtherDevice(false); setQrOpen(false); }} />
      <section id="connect-platform-guide" aria-labelledby="connect-platform-title">
        <div className="mz-platform-content" key={platform}>
          <h3 id="connect-platform-title">Как подключиться{platform !== "other" ? " · " + selection.label : ""}</h3>
          <ol className="mzt-steps">
            <li>{selection.source ? <>Установите из {selection.source} VPN-клиент с импортом подписок по ссылке.</>
              : "На нужном устройстве откройте VPN-клиент, который поддерживает импорт подписок."}</li>
            <li>Импортируйте ссылку подписки или отсканируйте QR-код в приложении, если оно поддерживает QR.</li>
            <li>Обновите список в приложении и выберите доступный профиль.</li>
          </ol>
        </div>
      </section>
      <div className="mzt-connect-action-footer">
        <Button variant="quiet" className="mzt-connect-other" aria-expanded={qrOpen} aria-controls="connect-credentials"
          onClick={() => { setOtherDevice(!qrOpen); setQrOpen(!qrOpen); }}>
          <svg className="mzt-connect-other-symbol" viewBox="0 0 48 48" width={32} height={32} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <circle cx="24" cy="24" r="21" stroke="var(--mz-control-border)" strokeWidth="1.2" strokeDasharray="3 4"/>
            <rect x="12" y="10" width="17" height="28" rx="4"/><path d="M17 14h7M18 33h5M35 19v10M30 24h10"/>
          </svg>
          <span>Подключить другое устройство</span>
          <ArrowRightIcon size={16}/>
        </Button>
        {otherDevice && qrOpen && <p className="mz-muted">Откройте данные подключения ниже, затем нажмите «Показать QR».</p>}
      </div>
    </Card>
    <details className="mz-disclosure mz-disclosure--info mzt-disclosure mzt-connect-details" open={qrOpen}
      onToggle={event => { const open = event.currentTarget.open; setQrOpen(open); if (!open) setOtherDevice(false); }}>
      <summary className="mz-disclosure-trigger">
        <span className="mz-disclosure-icon"><QrCodeIcon size={24}/></span>
        <span className="mz-disclosure-label"><span>Ссылка и QR-код</span><small>Данные для подключения</small></span>
        <span className="mz-disclosure-chevron"><ChevronDownIcon size={16}/></span>
      </summary>
      <div className="mz-disclosure-reveal" id="connect-credentials"><div className="mz-disclosure-content"><ConnectionCard disclosureOpen={qrOpen}/></div></div>
    </details>
    <RegisteredDevices enabled={Boolean(subscription && displayDelivery(subscription) === "READY")} />
    {paymentsEnabled && subscription && subscription.termType !== "UNLIMITED" && ["ACTIVE", "EXPIRED"].includes(subscription.rightStatus) &&
      <Card className="mzt-panel"><h2 className="mzt-section-title"><CalendarRepeatIcon size={20} />Продление</h2>
        {subscription.coverageEndsAt && <p>Доступ до {date(subscription.coverageEndsAt)}{period && ` · ${period.deviceLimit ? "До " : ""}${deviceCountText(period.deviceLimit)}`}</p>}
        <Link className={buttonClass("secondary")} to="/account/plans?renewal=1">Продлить подписку</Link>
      </Card>}
  </>;
}

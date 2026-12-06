import { geometryAttributes } from "@vpn/ui/geometry";
import { ErrorSignal } from "@vpn/ui/error-signal";
import type { ErrorPresentation } from "@vpn/shared/errors/core";
import { securityError } from "../security-errors";
import { Status } from "@vpn/ui/status";
import { emailState } from "@vpn/ui/status/registry/security";
import { NameSelection } from "../NameSelection";
import { CommandDock, SecuritySymbol, securityCount, Badge, Button, Card, ConfirmDialog, EmptyState, Icon, IconButton, PageHeader, Switch, Tooltip } from "@vpn/ui";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { useEffect, useRef, useState } from "react";
import { request } from "../../../api/client";
import { Passkeys, useCustomerPasskeyData } from "../components/Passkeys";
import { LoginMethods, useLoginMethodData } from "../components/LoginMethods";
import { useLogout, useMe } from "../queries";
import { NoticePreferences } from "../../account/NoticesPage";
import { LoadState } from "../../account/account";

type Device = {
  id: string; device: string; createdAt: string; lastSeenAt: string; expiresAt: string; current: boolean;
  loginMethod?: "EMAIL" | "TELEGRAM" | "GOOGLE" | "PASSKEY" | null;
  client?: { deviceType: "mobile" | "tablet" | "desktop" | null; browser: string | null; os: string | null };
  network?: { prefix: string | null; source: "session_issue_or_refresh" | "login"; approximateCity: string | null };
};
const loginLabels = { EMAIL: "Почта и пароль", GOOGLE: "Google", TELEGRAM: "Telegram", PASSKEY: "Ключ доступа" };

function deviceTitle(device: Device) {
  switch (device.client?.deviceType) {
    case "mobile": return "Мобильное устройство";
    case "tablet": return "Планшет";
    case "desktop": return "Компьютер";
    default: return "Устройство";
  }
}
function sessionDate(value: string) {
  const timestamp = new Date(value);
  return Number.isFinite(timestamp.getTime()) ? timestamp.toLocaleString("ru-RU") : "Нет данных";
}

import { motionDisabled, setMotionDisabled } from "../entry";

export function SecurityPage() {
  const [reducedMotion, setReducedMotion] = useState(motionDisabled);
  const { data: user } = useMe();
  const [params] = useSearchParams();
  const { methods, proofs } = useLoginMethodData();
  const passkeys = useCustomerPasskeyData();
  const [securityOpen, setSecurityOpen] = useState<string | null>(() => params.has("error") || params.has("linked") || params.has("reauth") ? "methods" : "sessions");
  const seenProofs = useRef(new Set<string>());
  useEffect(() => {
    if (!proofs.isSuccess) return;
    const fresh = proofs.data.confirmations.filter(proof => !seenProofs.current.has(proof.id));
    fresh.filter(proof => !String(proof.purpose).startsWith("PASSKEY_") || passkeys.available).forEach(proof => seenProofs.current.add(proof.id));
    if (fresh.some(proof => String(proof.purpose).startsWith("PASSKEY_")) && passkeys.available) setSecurityOpen("passkeys");
    else if (fresh.some(proof => !String(proof.purpose).startsWith("PASSKEY_"))) setSecurityOpen("methods");
  }, [proofs.data, proofs.isSuccess, passkeys.available]);
  const usableCount = methods.isSuccess ? methods.data.identities.filter(identity => identity.usable).length : undefined;
  const keyCount = passkeys.keys.isSuccess ? passkeys.keys.data.items.length : undefined;
  const logout = useLogout();
  const [error, setError] = useState<ErrorPresentation | null>(null);
  const [target, setTarget] = useState<Device | "others" | null>(null);
  const [busy, setBusy] = useState(false);
  const devices = useQuery({
    queryKey: ["owner", user?.id, user?.sessionId, "devices"], retry: false,
    queryFn: ({ signal }) => request<{ sessions: Device[] }>("/auth/sessions", { signal }),
  });
  async function revoke(id?: string) {
    setError(null);
    setBusy(true);
    try {
      if (id) await request(`/auth/sessions/${id}`, { method: "DELETE" });
      else await request("/auth/sessions/revoke-others", { method: "POST" });
      await devices.refetch();
      setTarget(null);
    } catch (cause) { setError(securityError(cause, "sessions")); }
    finally { setBusy(false); }
  }
  return <>
    <PageHeader title="Профиль" />
    <section className="mz-card mzt-panel mzt-account-identity" {...geometryAttributes("cipher-duo", "panel")} aria-labelledby="account-identity-title">
      <h2 className="mzt-section-title" id="account-identity-title"><Icon name="users" size={20}/>Аккаунт</h2>
      <div className="mzt-profile-identity mzt-account-name">
        <span className="mzt-profile-icon mzt-account-avatar">
          <svg viewBox="0 0 64 64" width={42} height={42} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true" focusable="false"><circle cx="32" cy="22" r="10"/><path d="M13 53V48Q13 37 32 37Q51 37 51 48V53"/></svg>
        </span>
        <div><span className="mz-muted">Имя</span><strong>{user?.mztName ?? "Не выбрано"}</strong></div>
        {user?.mztName && <span className="mzt-account-name-lock"><Tooltip text="После сохранения имя изменить нельзя">{id => <IconButton icon="lock" label="Имя нельзя изменить" aria-describedby={id}/>}</Tooltip></span>}
      </div>
      {!user?.mztName && params.get("purchaseName") === "1" && <p>Для первой покупки выберите имя.</p>}
      {!user?.mztName && <NameSelection />}
      <div className="mzt-profile-identity mzt-account-email">
        <span className="mzt-profile-icon"><Icon name="mail" size={20} /></span>
        <div><span className="mz-muted">Электронная почта</span><strong>{user?.email ?? "Не добавлена"}</strong>
          {user?.email && <Status registry={emailState} value={user.emailVerified ? "VERIFIED" : "UNVERIFIED"} />}
        </div>
      </div>
    </section>
    <section className="mz-card mzt-panel"><h2 className="mzt-section-title"><Icon name="shield" size={20}/>Безопасность</h2>
      <CommandDock className="mz-security-dock" label="Безопасность аккаунта" openId={securityOpen} onOpenChange={setSecurityOpen} items={[
        { id:"methods", label:"Способы входа", value: methods.isError ? "Нет данных" : usableCount === undefined ? "Загрузка" : securityCount(usableCount, ["способ","способа","способов"]), icon:<SecuritySymbol kind="methods" state={usableCount === undefined ? "unknown" : usableCount ? "connected" : "attention"}/>, content:<LoginMethods embedded/> },
        ...(passkeys.available ? [{ id:"passkeys", label:"Ключи доступа", value: passkeys.keys.isError ? "Нет данных" : keyCount === undefined ? "Загрузка" : securityCount(keyCount, ["ключ","ключа","ключей"]), icon:<SecuritySymbol kind="passkey" state={keyCount === undefined ? "unknown" : keyCount ? "connected" : "empty"}/>, content:<Passkeys embedded/> }] : []),
        { id:"sessions", label:"Сеансы", value: devices.isError ? "Нет данных" : devices.data ? securityCount(devices.data.sessions.length, ["устройство","устройства","устройств"]) : "Загрузка", icon:<SecuritySymbol kind="sessions" state={devices.isError || !devices.data ? "unknown" : devices.data.sessions.some(device => device.current) ? "connected" : "neutral"}/>, content:<section aria-labelledby="sessions-title">
      <h2 className="mz-visually-hidden" id="sessions-title">Активные устройства</h2>
      <p className="mz-muted">Устройства, на которых выполнен вход в кабинет. Не список VPN-подключений.</p>
      <LoadState pending={devices.isPending} error={devices.error} retry={devices.refetch} />
      {!devices.isError && devices.data?.sessions.length === 0 && <EmptyState title="Активных сеансов нет" icon="monitor" />}
      {!devices.isError && !!devices.data?.sessions.length && <ul className="mzt-session-list">{devices.data.sessions.map(device => <li className="mzt-device-card" key={device.id}>
        <div className="mzt-device-heading">
          <span className="mzt-profile-icon"><Icon name={device.client?.deviceType === "mobile" || device.client?.deviceType === "tablet" ? "phone" : "monitor"} size={22} /></span>
          <div><strong>{deviceTitle(device)}</strong>
            <p className="mz-muted">{[device.client?.browser, device.client?.os].filter(Boolean).join(" · ") || "Браузер и система не определены"}</p>
            {device.current && <Badge tone="accent">Текущее устройство</Badge>}
          </div>
        </div>
        <dl className="mzt-device-facts">
          {device.network?.prefix && <div><dt>{device.network.source === "login" ? "Сеть при входе" : "Сеть сеанса"}</dt><dd>{device.network.prefix}</dd></div>}
          {device.loginMethod && <div><dt>Способ входа</dt><dd>{loginLabels[device.loginMethod]}</dd></div>}
          {device.createdAt && <div><dt>Вход</dt><dd><time dateTime={device.createdAt}>{sessionDate(device.createdAt)}</time></dd></div>}
          <div><dt>Последняя активность</dt><dd><time dateTime={device.lastSeenAt}>{sessionDate(device.lastSeenAt)}</time></dd></div>
        </dl>
        <div className="mzt-device-action">{device.current ? <Button variant="quiet" onClick={() => logout.mutate()}><Icon name="out" size={16} />Выйти с этого устройства</Button> :
          <Button variant="quiet" onClick={() => { setError(null); setTarget(device); }}><Icon name="out" size={16} />Завершить сеанс</Button>}</div>
      </li>)}</ul>}
      {!devices.isError && (devices.data?.sessions.length ?? 0) > 1 && <Button variant="danger" onClick={() => { setError(null); setTarget("others"); }}>Завершить остальные сеансы</Button>}
      <p className="mz-muted mzt-device-note">Тип устройства определяется приблизительно. Сеть показана в сокращённом виде по данным сеанса.</p>
    </section> },
      ]}/>
    </section>
    <Card className="mzt-panel mzt-profile-preferences" aria-labelledby="profile-preferences-title">
      <h2 className="mzt-section-title" id="profile-preferences-title"><svg viewBox="0 0 24 24" width={20} height={20} stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" fill="none" aria-hidden="true" focusable="false"><path d="M3 6h6m4 0h8M3 12h12m4 0h2M3 18h3m4 0h11M9 3v6m6 0v6M6 15v6"/></svg>Настройки</h2>
      <section className="mzt-preference-section" aria-labelledby="display-preferences-title">
        <h3 className="mzt-preference-heading" id="display-preferences-title"><Icon name="pulse" size={16}/>Внешний вид</h3>
        <Switch checked={reducedMotion} onChange={event => {
          setReducedMotion(event.target.checked);
          setMotionDisabled(event.target.checked);
        }}><span className="mzt-pref-copy"><strong>Уменьшить анимацию</strong><span className="mz-muted">Только на этом устройстве</span></span></Switch>
      </section>
      <NoticePreferences embedded/>
    </Card>
    <ConfirmDialog open={target !== null} appearance="cipher" impact="critical" headerIcon="out" headerContext="Безопасность аккаунта"
      title="Отозвать доступ" confirmLabel="Отозвать" busy={busy}
      onClose={() => { setTarget(null); setError(null); }} onConfirm={() => void revoke(target === "others" ? undefined : target?.id)}>
      <p>{target === "others" ? "Остальные устройства выйдут из аккаунта." : target ? deviceTitle(target) : ""}</p>
      {error && <ErrorSignal presentation={error} appearance="edge" />}
    </ConfirmDialog>
  </>;
}

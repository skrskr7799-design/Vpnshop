import { KeyRoundIcon } from "@vpn/ui/atelier";
import { ErrorSignal } from "@vpn/ui/error-signal";
import type { ErrorPresentation } from "@vpn/shared/errors/core";
import { proofError, securityError, securityReadError, type SecurityOperation } from "../security-errors";
import { Status } from "@vpn/ui/status";
import { identityUsability } from "@vpn/ui/status/registry/security";
import { Button, Dialog, SecurePanel, FormField, Input, PasswordInput, Select, Toast } from "@vpn/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { AuthProvider } from "@vpn/shared";
import { useState, type FormEvent } from "react";
import { request } from "../../../api/client";
import { useConsumedSearchParam } from "../../../hooks/useConsumedSearchParam";
import { getAuthPresentationByCode } from "../errors";
import { publishSessionEvent } from "../api";
import { useAuthCapabilities } from "../oauth";
import { clearAccountCache, useMe } from "../queries";

const labels: Record<AuthProvider, string> = { EMAIL: "Почта и пароль", GOOGLE: "Google", TELEGRAM: "Telegram" };
type Method = { provider: AuthProvider; usable: boolean; canUnlink: boolean; verified: boolean };
type Purpose = "CHANGE_EMAIL" | "REPLACE" | "LINK" | "UNLINK" | "VERIFY_EMAIL" | "SET_PASSWORD";
const purposeLabels: Record<Purpose, string> = { REPLACE: "Заменить Telegram", CHANGE_EMAIL: "Сменить почту", LINK: "Подключить", UNLINK: "Отключить", VERIFY_EMAIL: "Подтвердить адрес", SET_PASSWORD: "Установить пароль" };
const usesEmail = (purpose: Purpose) => purpose === "CHANGE_EMAIL" || purpose === "VERIFY_EMAIL" || purpose === "SET_PASSWORD";
type Proof = { id: string; target: AuthProvider; purpose: Purpose };

export function useLoginMethodData() {
  const { data: user } = useMe();
  const scope = ["owner", user?.id, user?.sessionId] as const;
  const methods = useQuery({ queryKey: [...scope, "identities"], queryFn: ({ signal }) =>
    request<{ identities: Method[]; permissions?: Record<string, boolean>; contactState?: string; telegramDetached?: boolean }>("/auth/oauth/identities", { signal }), retry: false });
  const proofs = useQuery({ queryKey: [...scope, "proofs"], queryFn: ({ signal }) =>
    request<{ confirmations: Proof[] }>("/auth/oauth/reauth", { signal }), retry: false });
  return { methods, proofs };
}
export function LoginMethods({ embedded = false }: { embedded?: boolean } = {}) {
  const { data: user } = useMe();
  const cache = useQueryClient();
  const enabled = useAuthCapabilities();
  const { methods, proofs } = useLoginMethodData();
  const [action, setAction] = useState<{ target: AuthProvider; purpose: Purpose } | null>(null);
  const [emailProof, setEmailProof] = useState<Proof | null>(null);
  const [emailDestination, setEmailDestination] = useState("");
  const [sent, setSent] = useState(false);
  const [method, setMethod] = useState<AuthProvider>("EMAIL");
  const [error, setError] = useState<ErrorPresentation | null>(null);
  const [passwordMismatch, setPasswordMismatch] = useState(false);
  const [busy, setBusy] = useState(false);
  const outcome = useConsumedSearchParam("error");
  const linked = useConsumedSearchParam("linked");
  const rules = methods.data?.permissions;
  const sync = methods.data?.contactState;
  const usable = methods.data?.identities.filter(identity => identity.usable) ?? [];

  const reauthMethods = action?.purpose === "UNLINK" ? usable.filter(entry => entry.provider !== action.target) : usable;

  async function apply(proof: Proof, destination = "") {
    if (usesEmail(proof.purpose)) {
      setAction(null);
      setEmailDestination(proof.purpose === "CHANGE_EMAIL" ? destination : "");
      setEmailProof(proof);
    } else if (proof.purpose === "LINK" || proof.purpose === "REPLACE") {
      const result = await request<{ authorizeUrl: string }>(`/auth/oauth/${proof.target.toLowerCase()}/link`, {
        method: "POST", body: { confirmationId: proof.id, ...(proof.purpose === "REPLACE" && { replace: true }) }, idempotencyKey: crypto.randomUUID(),
      });
      window.location.assign(result.authorizeUrl);
    } else {
      await request(`/auth/oauth/identities/${proof.target}`, { method: "DELETE", body: { confirmationId: proof.id } });
      setAction(null);
      await Promise.all([methods.refetch(), proofs.refetch()]);
    }
  }

  async function execute(command: () => Promise<void>, operation: SecurityOperation = "identity") {
    setBusy(true);
    setError(null);
    try { await command(); }
    catch (error) { setError(securityError(error, operation)); }
    finally { setBusy(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = data.get("password");
    void execute(async () => {
      if (!action) return;
      let result;
      try {
        result = await request<{ confirmationId?: string; authorizeUrl?: string }>("/auth/oauth/reauth", {
          method: "POST", body: { ...action, method, ...(action.purpose === "CHANGE_EMAIL" && { destination: data.get("destination") }), ...(method === "EMAIL" && { password }) },
        });
      } catch (cause) { setError(proofError(cause)); return; }
      if (result.authorizeUrl) window.location.assign(result.authorizeUrl);
      else if (result.confirmationId) await apply({ ...action, id: result.confirmationId }, String(data.get("destination") ?? ""));
    });
  }

  function beginEmail(purpose: "CHANGE_EMAIL" | "VERIFY_EMAIL" | "SET_PASSWORD") {
    setError(null);
    setSent(false);
    setPasswordMismatch(false);
    setAction({ target: "EMAIL", purpose });
    setMethod(usable[0]?.provider ?? "EMAIL");
  }

  function submitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!emailProof || busy) return;
    const form = new FormData(event.currentTarget);
    setPasswordMismatch(false);
    void execute(async () => {
      const confirmationId = emailProof.id;
      if (emailProof.purpose !== "SET_PASSWORD") {
        await request("/auth/email/verify", { method: "POST", body: { confirmationId, email: form.get("email") } });
        setEmailProof(null);
        setEmailDestination("");
        setSent(true);
        await proofs.refetch();
      } else {
        const password = form.get("newPassword");
        if (password !== form.get("confirmPassword")) { setPasswordMismatch(true); return; }
        await request("/auth/email/password", { method: "POST", body: { confirmationId, password } });
        clearAccountCache(cache);
        publishSessionEvent("logout-confirmed");
        window.location.assign("/login");
      }
    }, emailProof.purpose !== "SET_PASSWORD" ? "email" : "password");
  }

  return <section className="mzt-auth-methods" aria-labelledby="methods-title">
    <h2 id="methods-title" className={embedded ? "mz-visually-hidden" : "mzt-section-title"}><KeyRoundIcon size={20} />Способы входа</h2>
    {sent && <Toast tone="waiting">Запрос принят. Откройте письмо в этом браузере.</Toast>}
    <p>{user?.emailVerified ? "Почта подтверждена." : user?.email ? "Почта ожидает подтверждения." : "Адрес электронной почты не добавлен."}</p>
    {rules?.addEmail !== false && !user?.emailVerified && enabled.data?.emailAvailable === false && <p className="mz-muted">Подтверждение по почте сейчас недоступно.</p>}
    {linked && <Toast tone="success">Способ входа подключён.</Toast>}
    {(outcome || (error && !action && !emailProof)) && <ErrorSignal presentation={error ?? (outcome === "TELEGRAM_FRESH_PROOF_UNAVAILABLE" ? getAuthPresentationByCode(outcome) : { kind: "uncertain", tone: "waiting", title: "Результат не подтверждён", description: "Проверьте подключённые способы входа." })} />}
    {methods.isPending && <p>Загружаем способы входа…</p>}
    {methods.isError && <ErrorSignal presentation={securityReadError(methods.error)} appearance="block"><Button variant="quiet" onClick={() => void methods.refetch()}>Обновить</Button></ErrorSignal>}
    <ul className="login-methods__list">
      {methods.data?.identities.map(identity => <li className="login-methods__row" key={identity.provider}>
        <div><strong>{labels[identity.provider]}</strong>
          <Status registry={identityUsability} value={identity.usable ? "USABLE" : "UNUSABLE"} mode="compact" /></div>
        {identity.canUnlink && <Button variant="secondary" onClick={() => {
          setAction({ target: identity.provider, purpose: "UNLINK" }); setMethod(usable.find(entry => entry.provider !== identity.provider)?.provider ?? "EMAIL");
        }}>Отключить</Button>}
      </li>)}
    </ul>
    {sync && sync !== "SYNCED" && <p>{sync === "REVIEW" ? "Для проверки контакта обратитесь в поддержку." : "Контакт ожидает синхронизации."}</p>}
    {rules && (rules.addEmail === false || rules.changeEmail === false || rules.linkGoogle === false || rules.linkTelegram === false || rules.replaceTelegram === false) && <p className="mz-muted">Некоторые изменения способов входа недоступны по действующим правилам аккаунта.</p>}
    {methods.data?.telegramDetached && <p className="mz-muted">Прежний Telegram отключён для входа. Можно подключить тот же аккаунт или заменить его, если это разрешено.</p>}
    {rules?.replaceTelegram && enabled.data?.providers.telegram && (methods.data?.telegramDetached || methods.data?.identities.some(i => i.provider === "TELEGRAM")) &&
      <Button variant="secondary" disabled={!usable.length} onClick={() => {
        setAction({ target: "TELEGRAM", purpose: "REPLACE" });
        setMethod(usable[0]?.provider ?? "EMAIL");
      }}>Заменить Telegram</Button>}
    {rules?.changeEmail && user?.emailVerified && enabled.data?.emailAvailable &&
      <Button variant="secondary" disabled={!usable.length} onClick={() => beginEmail("CHANGE_EMAIL")}>Сменить почту</Button>}
    <div className="mz-actions">{(["google", "telegram"] as const).filter(provider => enabled.data?.providers[provider] && rules?.[provider === "google" ? "linkGoogle" : "linkTelegram"] !== false &&
      !methods.data?.identities.some(identity => identity.provider.toLowerCase() === provider)).map(provider =>
      <Button variant="secondary" key={provider} disabled={!usable.length} onClick={() => {
        setAction({ target: provider.toUpperCase() as AuthProvider, purpose: "LINK" });
        setMethod(usable[0]?.provider ?? "EMAIL");
      }}>{provider === "telegram" && methods.data?.telegramDetached ? "Подключить прежний Telegram" : "Подключить " + labels[provider === "google" ? "GOOGLE" : "TELEGRAM"]}</Button>)}
    {rules?.addEmail !== false && !user?.emailVerified && enabled.data?.emailAvailable &&
      <Button variant="secondary" disabled={!usable.length} onClick={() => beginEmail("VERIFY_EMAIL")}>{user?.email ? "Подтвердить почту" : "Добавить почту"}</Button>}
    {user?.emailVerified && <Button variant="secondary" disabled={!usable.length} onClick={() => beginEmail("SET_PASSWORD")}>Установить пароль</Button>}
    {proofs.data?.confirmations.filter(proof => Object.hasOwn(purposeLabels, proof.purpose)).map(proof =>
      <Button key={proof.id} loading={busy} onClick={() => void execute(() => apply(proof))}>
        Продолжить: {purposeLabels[proof.purpose]}{!usesEmail(proof.purpose) && " · " + labels[proof.target]}
      </Button>)}</div>
    <Dialog open={action !== null} title={action ? purposeLabels[action.purpose] + " · " + labels[action.target] : ""}
      busy={busy} onClose={() => setAction(null)}>
    {action && <form className="mzt-form" onSubmit={submit}>
      {action.purpose === "CHANGE_EMAIL" && <label>Новая почта<Input type="email" name="destination" required autoComplete="off"/></label>}
      {error && <ErrorSignal presentation={error} appearance="edge" />}
      <SecurePanel description="Выберите доступный способ подтверждения входа.">
      <label>Подтвердите вход <Select value={method} onChange={event => setMethod(event.target.value as AuthProvider)}>
        {reauthMethods.map(identity => <option key={identity.provider} value={identity.provider}>{labels[identity.provider]}</option>)}
      </Select></label>
      {method === "EMAIL" && <label>Текущий пароль <PasswordInput name="password" autoComplete="current-password" required /></label>}
      </SecurePanel>
      <div className="mz-actions"><Button variant="secondary" disabled={busy} onClick={() => setAction(null)}>Отмена</Button><Button type="submit" loading={busy}>Продолжить</Button></div>
    </form>}
    </Dialog>
    <Dialog open={emailProof !== null} title={emailProof ? purposeLabels[emailProof.purpose] : ""}
      busy={busy} onClose={() => { setEmailProof(null); setEmailDestination(""); setError(null); setPasswordMismatch(false); }}>
      {emailProof && <form className="mzt-form" onSubmit={submitEmail}>
        {error && <ErrorSignal presentation={error} appearance="edge" />}
        {emailProof.purpose !== "SET_PASSWORD" ? <label>Электронная почта
          <Input type="email" name="email" autoComplete="email" defaultValue={emailProof.purpose === "CHANGE_EMAIL" ? emailDestination : user?.email ?? ""}
            readOnly={emailProof.purpose === "CHANGE_EMAIL" ? !!emailDestination : emailProof.purpose === "VERIFY_EMAIL" && !!user?.email} required />
        </label> : <>
          <p>После сохранения пароля потребуется войти заново на всех устройствах.</p>
          <label>Новый пароль<PasswordInput name="newPassword" autoComplete="new-password" minLength={12} maxLength={128} required /></label>
          <FormField label="Повторите пароль" error={passwordMismatch ? "Пароли не совпадают." : undefined}>{control => <PasswordInput {...control} name="confirmPassword" autoComplete="new-password" minLength={12} maxLength={128} required onChange={() => setPasswordMismatch(false)} />}</FormField>
        </>}
        <Button type="submit" loading={busy}>{emailProof.purpose !== "SET_PASSWORD" ? "Запросить письмо" : "Сохранить пароль"}</Button>
      </form>}
    </Dialog>
  </section>;
}

import { FingerprintIcon } from "@vpn/ui/atelier";
import { formatInstant } from "@vpn/shared/format/temporal";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Card, Dialog, SecurePanel, Input, PasskeyList, PasswordInput, Select,
  passkeysSupported, type PasskeySummary } from "@vpn/ui";
import { passkeyPresentation } from "@vpn/ui/passkey-error";
import { ErrorSignal, type ErrorSignalPresentation } from "@vpn/ui/error-signal";
import { getAuthPresentation } from "../errors";
import { proofError, securityError } from "../security-errors";
import { accountError } from "../../account/errors";
import { useState, type FormEvent } from "react";
import { request } from "../../../api/client";
import { publishSessionEvent } from "../api";
import { passkeysPath, registerPasskey, usePasskeyCapability } from "../passkeys";
import { clearAccountCache, useMe } from "../queries";

type Operation = { kind: "add" } | { kind: "rename" | "remove"; key: PasskeySummary };
type Confirmation = { id: string; target: string; purpose: string };
const methodLabels = { EMAIL: "Текущий пароль", GOOGLE: "Google", TELEGRAM: "Telegram" };
type Method = keyof typeof methodLabels;

export function useCustomerPasskeyData() {
  const { data: user } = useMe();
  const enabled = usePasskeyCapability().data?.enabled === true;
  const scope = ["owner", user?.id, user?.sessionId];
  const available = enabled && !!user;
  const keys = useQuery({ queryKey: [...scope, "passkey-list"], enabled: available, retry: false,
    queryFn: ({ signal }) => request<{ items: PasskeySummary[] }>(passkeysPath, { signal }) });
  return { available, scope, keys };
}
export function Passkeys({ embedded = false }: { embedded?: boolean } = {}) {
  const { available, scope, keys } = useCustomerPasskeyData();
  const cache = useQueryClient();
  const identities = useQuery({ queryKey: [...scope, "identities"], enabled: available, retry: false,
    queryFn: ({ signal }) => request<{ identities: { provider: string; usable: boolean }[] }>("/auth/oauth/identities", { signal }) });
  const proofs = useQuery({ queryKey: [...scope, "proofs"], enabled: available, retry: false,
    queryFn: ({ signal }) => request<{ confirmations: Confirmation[] }>("/auth/oauth/reauth", { signal }) });
  const [operation, setOperation] = useState<Operation | null>(null);
  const [method, setMethod] = useState<Method>("EMAIL");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorSignalPresentation | null>(null);
  if (!available) return null;
  const methods = (["EMAIL", "GOOGLE", "TELEGRAM"] as const).filter(provider => identities.data?.identities.some(entry => entry.provider === provider && entry.usable));
  const supported = passkeysSupported();
  const purpose = operation?.kind === "add" ? "PASSKEY_ENROLL" : operation?.kind === "remove" ? "PASSKEY_REMOVE" : null;
  const expected = operation?.kind === "remove" ? purpose + ":" + operation.key.id : purpose;
  const proof = proofs.data?.confirmations.find(item => item.purpose === expected && item.target === "EMAIL");

  function open(next: Operation) {
    setError(null);
    setOperation(next);
    setMethod(methods[0] ?? "EMAIL");
  }

  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!operation || busy) return;
    const fields = new FormData(event.currentTarget);
    const label = String(fields.get("label") ?? "").trim();
    setBusy(true);
    setError(null);
    try {
      if (operation.kind === "rename") {
        await request(passkeysPath + "/" + operation.key.id, { method: "PATCH", body: { label } });
      } else {
        let result: { confirmationId?: string; authorizeUrl?: string };
        try {
          result = proof ? { confirmationId: proof.id } : await request("/auth/oauth/reauth", {
            method: "POST", body: { target: "EMAIL", method, purpose, ...(operation.kind === "remove" && { keyId: operation.key.id }),
              ...(method === "EMAIL" && { password: fields.get("password") }) },
          });
        } catch (cause) { setError(proofError(cause)); return; }
        if (result.authorizeUrl) { window.location.assign(result.authorizeUrl); return; }
        if (!result.confirmationId) throw new Error("Missing proof");
        if (operation.kind === "add") {
          const registration = await registerPasskey(label, result.confirmationId);
          if (!registration.completed) { setError(passkeyPresentation(registration.error, "ceremony", getAuthPresentation)); return; }
        }
        else {
          await request(passkeysPath + "/" + operation.key.id, { method: "DELETE", body: { confirmationId: result.confirmationId } });
          clearAccountCache(cache);
          publishSessionEvent("logout-confirmed");
          window.location.assign("/login");
          return;
        }
      }
      setOperation(null);
      await keys.refetch();
    } catch (cause) { setError(securityError(cause, "passkeys")); }
    finally {
      setBusy(false);
      void proofs.refetch();
    }
  }

  const Surface = embedded ? "section" : Card;
  return <Surface className={embedded ? "mz-security-content" : "mzt-panel"}>
    <h2 className={embedded ? "mz-visually-hidden" : "mzt-section-title"}><FingerprintIcon size={20} />Ключи доступа</h2>
    {keys.isPending && <p role="status">Загружаем ключи…</p>}
    {keys.isError && <ErrorSignal presentation={passkeyPresentation(keys.error, "read", value => accountError(value, "read"))} appearance="block"><Button variant="quiet" onClick={() => void keys.refetch()}>Повторить</Button></ErrorSignal>}
    {keys.data && !keys.isError && <PasskeyList formatTime={value => formatInstant(value, "audit") ?? "—"} items={keys.data.items} onRename={key => open({ kind: "rename", key })}
      onRemove={key => open({ kind: "remove", key })} />}
    <Button variant="secondary" disabled={!supported || !methods.length} onClick={() => open({ kind: "add" })}>Добавить ключ</Button>
    {!supported && <p className="mz-muted">Для добавления нужен браузер с поддержкой ключей доступа.</p>}
    {!methods.length && identities.isSuccess && <p className="mz-muted">Для подтверждения нужен доступный способ входа.</p>}
    {proofs.data?.confirmations.some(item => item.purpose === "PASSKEY_ENROLL") &&
      <p role="status">Подтверждение получено. Выберите «Добавить ключ», чтобы продолжить.</p>}
    <Dialog open={!!operation} title={operation?.kind === "add" ? "Добавить ключ" : operation?.kind === "rename" ? "Переименовать ключ" : "Отозвать ключ"}
      busy={busy} onClose={() => setOperation(null)}>
      {operation && <form className="mzt-form" onSubmit={event => void update(event)}>
        {operation.kind !== "remove" && <label>Название<Input name="label" required maxLength={64}
          defaultValue={operation.kind === "rename" ? operation.key.label : ""} /></label>}
        {operation.kind === "remove" && <p>Ключ «{operation.key.label}» перестанет работать. Все сеансы аккаунта завершатся.</p>}
        {purpose && !proof && <SecurePanel description="Выберите доступный способ подтверждения входа.">
          <label>Подтвердите вход<Select value={method} onChange={event => setMethod(event.target.value as Method)}>
            {methods.map(provider => <option key={provider} value={provider}>{methodLabels[provider]}</option>)}
          </Select></label>
          {method === "EMAIL" && methods.includes("EMAIL") && <label>Пароль<PasswordInput name="password" required maxLength={128} autoComplete="current-password" /></label>}
          {!methods.length && <p>Доступных способов подтверждения нет.</p>}
        </SecurePanel>}
        {error && <ErrorSignal presentation={error} appearance="edge" />}
        <Button type="submit" loading={busy} disabled={!!purpose && !proof && !methods.length}
          variant={operation.kind === "remove" ? "danger" : undefined}>{operation.kind === "remove" && !busy && <FingerprintIcon size={16}/>} {operation.kind === "remove" ? "Отозвать" : "Продолжить"}</Button>
      </form>}
    </Dialog>
  </Surface>;
}

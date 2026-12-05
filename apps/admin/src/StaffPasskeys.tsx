import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/browser";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Dialog, Icon, Input, PasskeyList, PasswordInput, passkeysSupported, type PasskeySummary } from "@vpn/ui";
import { passkeyError } from "@vpn/ui/passkey-error";
import { useState, type FormEvent } from "react";
import { api, errorText } from "./api";
import { useSession } from "./session";

import { path, useStaffPasskeyCapability } from "./staff-passkeys";

type Operation = { kind: "add" } | { kind: "rename" | "remove"; key: PasskeySummary };

export function useStaffPasskeyData() {
  const me = useSession();
  const available = useStaffPasskeyCapability().data?.enabled && !!me?.permissions.includes("security:self");
  const keys = useQuery({ queryKey: ["admin", me?.user.id, me?.security.version, "passkey-list"], enabled: !!available, retry: false,
    queryFn: ({ signal }) => api<{ items: PasskeySummary[] }>(path, { signal }) });
  return { available, me, keys };
}
export function StaffPasskeys({ embedded = false }: { embedded?: boolean } = {}) {
  const { available, me, keys } = useStaffPasskeyData();
  const cache = useQueryClient();
  const [operation, setOperation] = useState<Operation | null>(null);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  if (!available || !me) return null;
  const supported = passkeysSupported();

  function open(next: Operation) {
    setOperation(next);
    setIssue("");
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!operation || busy) return;
    const form = new FormData(event.currentTarget);
    const label = String(form.get("label") ?? "").trim();
    const proof = { password: form.get("password"), code: form.get("code") || undefined };
    setBusy(true);
    setIssue("");
    try {
      if (operation.kind === "rename") {
        await api(path + "/" + operation.key.id, { method: "PATCH", body: { label } });
      } else if (operation.kind === "remove") {
        await api(path + "/" + operation.key.id, { method: "DELETE", body: proof });
        cache.clear();
        window.location.assign("/login");
        return;
      } else {
        const { startRegistration } = await import("@simplewebauthn/browser");
        const { flowId, options } = await api<{ flowId: string; options: PublicKeyCredentialCreationOptionsJSON }>(
          path + "/register/options", { method: "POST", body: proof });
        const response = await startRegistration({ optionsJSON: options });
        await api(path + "/register/finish", { method: "POST", body: { flowId, response, label } });
      }
      setOperation(null);
      await keys.refetch();
    } catch (error) { setIssue(passkeyError(error, errorText)); }
    finally { setBusy(false); }
  }

  return <section className={embedded ? "mz-security-content" : "mz-card panel"}>
    <h2 className={embedded ? "mz-visually-hidden" : undefined}><Icon name="key" size={20} /> Ключи доступа</h2>
    {keys.isPending && <p role="status">Загружаем ключи…</p>}
    {keys.isError && <p role="alert">{passkeyError(keys.error, errorText)} <Button onClick={() => void keys.refetch()} variant="quiet">Повторить</Button></p>}
    {keys.data && !keys.isError && <PasskeyList items={keys.data.items}
      onRename={key => open({ kind: "rename", key })} onRemove={key => open({ kind: "remove", key })} />}
    <Button variant="secondary" disabled={!supported} onClick={() => open({ kind: "add" })}>Добавить ключ</Button>
    {!supported && <p className="mz-muted">Для добавления нужен браузер с поддержкой ключей доступа.</p>}
    <Dialog open={!!operation} title={operation?.kind === "add" ? "Добавить ключ" : operation?.kind === "remove" ? "Отозвать ключ" : "Переименовать ключ"}
      busy={busy} onClose={() => setOperation(null)}>
      {operation && <form className="mzt-form" onSubmit={event => void submit(event)}>
        {operation.kind !== "remove" && <label>Название<Input name="label" required maxLength={64}
          defaultValue={operation.kind === "rename" ? operation.key.label : ""} /></label>}
        {operation.kind === "remove" && <p>Ключ «{operation.key.label}» перестанет работать. Все сеансы сотрудника завершатся.</p>}
        {operation.kind !== "rename" && <>
          <label>Текущий пароль<PasswordInput name="password" required maxLength={128} autoComplete="current-password" /></label>
          {me.security.requiresTotp && <label>Код приложения<Input name="code" required inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" /></label>}
        </>}
        {issue && <p role="alert">{issue}</p>}
        <Button type="submit" variant={operation.kind === "remove" ? "danger" : undefined} loading={busy}>
          {operation.kind === "remove" ? "Отозвать" : "Продолжить"}
        </Button>
      </form>}
    </Dialog>
  </section>;
}

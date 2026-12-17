import { PlusIcon, EditIcon, FingerprintIcon } from "@vpn/ui/atelier";
import { adminTime } from "./format-presentation";
import { RecordCard, RecordList, RecordFacts } from "@vpn/ui/records";
import "@vpn/ui/records/style.css";
import { ListRefreshButton } from "./ReadListToolbar";
import type { PublicKeyCredentialCreationOptionsJSON } from "@simplewebauthn/browser";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ActionRail, Button, Dialog, SecurePanel, SecuritySymbol, securityCount, IconButton, Input, PasswordInput, passkeysSupported, type PasskeySummary } from "@vpn/ui";
import { passkeyPresentation } from "@vpn/ui/passkey-error";
import { ErrorSignal, type ErrorSignalPresentation } from "@vpn/ui/error-signal";
import { useState, type FormEvent } from "react";
import { api, adminError } from "./api";
import { useSession } from "./session-context";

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
  const [issue, setIssue] = useState<ErrorSignalPresentation | null>(null);
  if (!available || !me) return null;
  const supported = passkeysSupported();

  function open(next: Operation) {
    setOperation(next);
    setIssue(null);
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!operation || busy) return;
    const form = new FormData(event.currentTarget);
    const label = String(form.get("label") ?? "").trim();
    const proof = { password: form.get("password"), code: form.get("code") || undefined };
    setBusy(true);
    setIssue(null);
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
        let response;
        try { response = await startRegistration({ optionsJSON: options }); }
        catch (error) { setIssue(passkeyPresentation(error, "ceremony", value => adminError(value, "authentication"))); return; }
        await api(path + "/register/finish", { method: "POST", body: { flowId, response, label } });
      }
      setOperation(null);
      await keys.refetch();
    } catch (error) { setIssue(passkeyPresentation(error, "mutation", value => adminError(value, "security"))); }
    finally { setBusy(false); }
  }

  return <section className={(embedded ? "mz-security-content" : "mz-card panel") + " admin-passkey-panel"}>
    <h2 className={embedded ? "mz-visually-hidden" : undefined}>Ключи доступа</h2>
    {keys.isPending && <p role="status">Загружаем ключи…</p>}
    {keys.isError && <ErrorSignal presentation={passkeyPresentation(keys.error, "read", value => adminError(value, "read"))} appearance="block"><Button disabled={keys.isFetching || busy} onClick={() => void keys.refetch()} variant="secondary">Повторить</Button></ErrorSignal>}
    {keys.data && !keys.isError && <>
      <div className="admin-list-toolbar">
        <span className="mz-data-list-count">{securityCount(keys.data.items.length, ["ключ", "ключа", "ключей"])}</span>
        <ActionRail label="Управление ключами доступа" appearance={supported ? "unified" : "individual"}>
          <ListRefreshButton state={keys} label="Обновить ключи доступа" disabled={!!operation || busy}/>
          {supported && <IconButton icon={PlusIcon} label="Добавить ключ" title="Добавить ключ" aria-haspopup="dialog" disabled={!!operation || busy} onClick={() => open({ kind: "add" })}/>}
        </ActionRail>
      </div>
      {keys.data.items.length ? <RecordList>{keys.data.items.map(key => <li key={key.id} className="admin-passkey-record">
        <RecordCard density="compact" reference={<span className="admin-passkey-symbol"><SecuritySymbol kind="passkey"/>Ключ доступа</span>}
          title={key.label}
          body={<>
            <RecordFacts density="compact" items={[
              { key: "created", label: "Добавлен", value: <time dateTime={key.createdAt}>{adminTime(key.createdAt)}</time> },
              { key: "used", label: "Последнее использование", value: key.lastUsedAt ? <time dateTime={key.lastUsedAt}>{adminTime(key.lastUsedAt)}</time> : "—" },
            ]}/>
            <div className="admin-list-toolbar admin-passkey-actions">
              <ActionRail label={"Действия ключа · " + key.label} appearance="unified">
                <IconButton icon={EditIcon} label="Переименовать" title="Переименовать" aria-haspopup="dialog" disabled={!!operation || busy} onClick={() => open({ kind: "rename", key })}/>
                <IconButton icon="unlink" label="Отозвать" title="Отозвать" aria-haspopup="dialog" disabled={!!operation || busy} onClick={() => open({ kind: "remove", key })}/>
              </ActionRail>
            </div>
          </>}/>
      </li>)}</RecordList> : <p className="mz-muted">Ключей доступа пока нет.</p>}
    </>}
    {!supported && <p className="mz-muted">Для добавления нужен браузер с поддержкой ключей доступа.</p>}
    <Dialog open={!!operation} title={operation?.kind === "add" ? "Добавить ключ" : operation?.kind === "remove" ? "Отозвать ключ" : "Переименовать ключ"}
      busy={busy} onClose={() => setOperation(null)}>
      {operation && <form className="mzt-form" onSubmit={event => void submit(event)}>
        {operation.kind !== "remove" && <label>Название<Input name="label" required maxLength={64}
          defaultValue={operation.kind === "rename" ? operation.key.label : ""} /></label>}
        {operation.kind === "remove" && <p>Ключ «{operation.key.label}» перестанет работать. Все сеансы сотрудника завершатся.</p>}
        {operation.kind !== "rename" && <SecurePanel>
          <label>Текущий пароль<PasswordInput name="password" required maxLength={128} autoComplete="current-password" /></label>
          {me.security.requiresTotp && <label>Код приложения<Input name="code" required inputMode="numeric" pattern="[0-9]{6}" autoComplete="one-time-code" /></label>}
        </SecurePanel>}
        {issue && <ErrorSignal presentation={issue} appearance="edge" />}
        <Button type="submit" variant={operation.kind === "remove" ? "danger" : undefined} loading={busy}>
          {operation.kind === "remove" && !busy && <FingerprintIcon size={16}/>}
          {operation.kind === "remove" ? "Отозвать" : "Продолжить"}
        </Button>
      </form>}
    </Dialog>
  </section>;
}

import { Button, Card, FormField, PageHeader, Select } from "@vpn/ui";
import { useState } from "react";
import { Action, type Field } from "./commands";
import { useCan } from "./session";
import { RequestState, Table, useAdmin, valueText, type Page, type Row } from "./views";

const audiences = [
  { value: "ALL", label: "Все активные клиенты" },
  { value: "RECENT", label: "Зарегистрировались за 30 дней" },
  { value: "DORMANT", label: "Без нового входа за 30 дней" },
  { value: "EXPIRING", label: "Период заканчивается в ближайшие 7 дней" },
];
const noticeFields: Field[] = [
  { name: "kind", label: "Тип", options: [{ value: "SERVICE", label: "Сервисное" }, { value: "MARKETING", label: "Маркетинговое" }] },
  { name: "title", label: "Тема" }, { name: "body", label: "Сообщение", type: "textarea" },
];
type Preview = { id: string; version: number; count: number; audience: string; command: Record<string, string | number | boolean | null> };
type Operation = "" | "NOTICE" | "COMPENSATE" | "REVOKE_SESSIONS";

const resultLabels: Record<string, string> = {
  REVOKED: "Сеансы завершены", SENT: "Доставлено в кабинет", CHANGED: "Пропущено · данные изменились",
  NO_CONSENT: "Пропущено · согласие отозвано", PENDING: "В очереди",
  AUTHORIZATION_REVOKED: "Пропущено · полномочия отозваны",
  COMPENSATED: "Дни начислены", ALREADY_COMPENSATED: "Уже начислено за этот инцидент",
  INELIGIBLE: "Пропущено · нет подходящего оплаченного периода",
};
const resultRows = (rows: Row[]) => rows.map(row => ({ ...row, status: Object.hasOwn(resultLabels, String(row.status)) ? resultLabels[String(row.status)] : "Неизвестный результат" }));

function Confirmation({ preview, onResult, onActivityChange, active }: { preview: Preview; onResult: (rows: Row[], campaignId?: string) => void; onActivityChange: (active: boolean) => void; active: boolean }) {
  const query = useAdmin<{ recipients: Row[]; expiresAt: string }>(`/segments/preview/${preview.id}`);
  const compensation = preview.command.kind === "COMPENSATE";
  const canAdjust = useCan("subscription:adjust");
  const action = compensation ? "Начислить дни" : preview.command.kind === "REVOKE_SESSIONS" ? "Завершить сеансы" : "Отправить уведомление";
  const notification = preview.command.kind === "SERVICE" || preview.command.kind === "MARKETING";
  return <Card className="panel">
    <h2>Проверка получателей</h2>
    <p>{preview.audience} · {action}</p>
    <div className="admin-audience-count"><strong>{preview.count}</strong><span>Получателей в предварительном списке</span></div>
    {notification && <><p className="admin-meta">{preview.command.kind === "MARKETING" ? "Маркетинговое уведомление · только с согласием" : "Сервисное уведомление"}</p><h3>{valueText(preview.command.title)}</h3><p className="admin-audience-message">{valueText(preview.command.body)}</p></>}
    {compensation && <p>Дней: {valueText(preview.command.days)} · Инцидент: {valueText(preview.command.incidentId)}. Начисление только подходящим оплаченным периодам.</p>}
    {preview.command.kind === "REVOKE_SESSIONS" && <p>Клиентам потребуется повторный вход в кабинет. Подписка и VPN-доступ не изменяются.</p>}
    <RequestState state={query} />
    {query.data && (!query.isError || active) && <>
      <p>Подтверждение доступно до {new Date(query.data.expiresAt).toLocaleString("ru-RU")}.</p>
      <p className="admin-meta">Перед выполнением сервер повторно проверит состав аудитории и применимость операции.</p>
      <a className="mz-button" href={`/api/segments/preview/${preview.id}/export`}>Скачать CSV</a>
      {preview.count > query.data.recipients.length && <p>В таблице первые {query.data.recipients.length} получателей. Полный список доступен в CSV.</p>}
      <Table rows={query.data.recipients} columns={compensation ? ["id", "status"] : ["id"]} />
      {preview.count === 0 && <p role="status">Нет получателей. Измените аудиторию или параметры операции.</p>}
      {preview.count > 0 && (!compensation || canAdjust) && <Action title={action} operation="audience.apply" permission="users:write" onActivityChange={onActivityChange}
        target={preview.id} version={preview.version} payload={preview.command} context={`Получателей: ${preview.count}`}
        after={response => onResult((response.result.outcomes ?? []) as Row[], response.result.campaign ? preview.id : undefined)} />}
    </>}
  </Card>;
}

function CampaignResults({ id }: { id: string }) {
  const [after, setAfter] = useState<string>();
  const query = useAdmin<{ items: Row[]; total: number; processed: number; completedAt: string | null; next: string | null }>(
    "/segments/campaign/" + id + (after ? "?after=" + encodeURIComponent(after) : ""), 4000);
  return <Card className="panel"><h2>Результаты рассылки</h2>
    <RequestState state={query} />
    {query.data && <>
      <p>{query.data.completedAt ? "Завершена" : "В обработке"} · {query.data.processed} из {query.data.total}</p>
      <Table rows={resultRows(query.data.items)} columns={["id", "status"]} />
      <div className="mz-actions">
        {after && <button className="mz-button" onClick={() => setAfter(undefined)}>К началу списка</button>}
        {query.data.next && <button className="mz-button" onClick={() => setAfter(query.data?.next ?? undefined)}>Далее</button>}
      </div>
    </>}
  </Card>;
}

export function Audiences() {
  const [selected, setSelected] = useState("all");
  const [operation, setOperation] = useState<Operation>("");
  const [active, setActive] = useState(false);
  const canAdjust = useCan("subscription:adjust");
  const [cursor, setCursor] = useState<string>();
  const [preview, setPreview] = useState<Preview>();
  const [outcomes, setOutcomes] = useState<Row[]>();
  const [campaign, setCampaign] = useState<string>();
  const campaigns = useAdmin<{ items: Row[] }>("/segments/campaign");
  const segments = useAdmin<Page>("/segments" + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""));
  const segment = segments.data?.items.find(row => row.id === selected);
  const version = Number(segment?.revision ?? 0);
  const audience = selected === "all" ? "Все активные клиенты" : String(segment?.name ?? "");
  const validSelection = !segments.isPending && !segments.isError && (selected === "all" || Boolean(segment));
  const blocked = active || Boolean(preview);
  function reset(next = "all") { setSelected(next); setOperation(""); setPreview(undefined); setOutcomes(undefined); }
  function previewed(response: import("./commands").Result, command: Preview["command"]) {
    const { id, count } = response.result;
    if (typeof id !== "string" || typeof count !== "number" || !Number.isInteger(count) || count < 0) return;
    setOutcomes(undefined); setPreview({ id, count, version, audience, command });
  }
  return <>
    <PageHeader title="Аудитории" description="Проверьте состав аудитории перед отправкой сообщения, отзывом сессий или начислением дней." />
    <RequestState state={segments} />
    <section inert={blocked} className="admin-audience-selection"><Card className="panel"><h2>Сохранённые сегменты</h2>
      <Action title="Сохранить сегмент" operation="segment.create" permission="users:write" target="new" version={0}
        fields={[{ name: "name", label: "Название" }, { name: "kind", label: "Фильтр", options: audiences }]} />
      <label>Аудитория<Select value={selected} onChange={event => reset(event.target.value)}>
        <option value="all">Все активные клиенты</option>
        {segments.data?.items.map(row => <option key={row.id} value={row.id}>{String(row.name)}</option>)}
      </Select></label>
      <div className="mz-actions">
        {cursor && <button className="mz-button" onClick={() => { setCursor(undefined); reset(); }}>К первой странице сегментов</button>}
        {segments.data?.nextCursor && <button className="mz-button" onClick={() => { setCursor(segments.data!.nextCursor!); reset(); }}>Следующие сегменты</button>}
      </div>
      {segment && <Action title="Архивировать сегмент" operation="segment.archive" permission="users:write"
        target={segment.id} version={version} after={() => reset()} />}
    </Card></section>
    <Card className="panel" key={selected}><h2>Операция</h2>
      <FormField label="Выберите операцию">{control => <Select {...control} value={operation} disabled={blocked || !validSelection} onChange={event => { setOperation(event.target.value as Operation); setOutcomes(undefined); }}>
        <option value="">Выберите операцию</option>
        <option value="NOTICE">Отправить уведомление</option>
        {canAdjust && <option value="COMPENSATE">Начислить дни</option>}
        <option value="REVOKE_SESSIONS">Завершить сеансы</option>
      </Select>}</FormField>
      {!validSelection && <p className="admin-meta">Выберите доступную аудиторию.</p>}
      {validSelection && !operation && <p className="admin-meta">Выберите действие, затем проверьте получателей. До подтверждения массовая операция не выполняется.</p>}
      {!preview && (validSelection || active) && operation === "NOTICE" && <>
        <p>Уведомление в кабинете · до 5 000 получателей. Маркетинговое уведомление получат только клиенты с согласием.</p>
        <Action key={selected + ":notice"} title="Предпросмотр сообщения" operation="audience.preview" permission="users:write"
          target={selected} version={version} fields={noticeFields} onActivityChange={setActive} after={previewed} />
      </>}
      {!preview && (validSelection || active) && operation === "COMPENSATE" && canAdjust && <>
        <p>До 200 клиентов · 1–30 дней. Используйте постоянный идентификатор реального инцидента, чтобы не начислить компенсацию повторно.</p>
        <Action key={selected + ":compensate"} title="Предпросмотр начисления дней" operation="audience.preview" permission="subscription:adjust"
          target={selected} version={version} payload={{ kind: "COMPENSATE" }} fields={[
            { name: "incidentId", label: "Идентификатор инцидента", hint: "3–100 символов: латиница, цифры, точка, подчёркивание или дефис." }, { name: "days", label: "Число дней (1–30)", type: "number", min: 1, max: 30 },
          ]} onActivityChange={setActive} after={previewed} />
      </>}
      {!preview && (validSelection || active) && operation === "REVOKE_SESSIONS" && <>
        <p>До 200 клиентов. Завершает сеансы входа в кабинет, не отзывает VPN-доступ.</p>
        <Action key={selected + ":revoke"} title="Предпросмотр отзыва сессий" operation="audience.preview" permission="users:write"
          target={selected} version={version} payload={{ kind: "REVOKE_SESSIONS" }} onActivityChange={setActive} after={previewed} />
      </>}
      {preview && <Button variant="secondary" disabled={active} onClick={() => setPreview(undefined)}>Изменить параметры</Button>}
    </Card>
    {preview && <Confirmation key={preview.id} preview={preview} active={active} onActivityChange={setActive} onResult={(rows, run) => {
      setOutcomes(run ? undefined : rows);
      setCampaign(run);
      setPreview(undefined);
      setOperation("");
    }} />}
    {outcomes && <Card className="panel"><h2>Результаты по клиентам</h2><p>Обработано: {outcomes.length}</p>
      <Table rows={resultRows(outcomes)} columns={["id", "status"]} />
    </Card>}
    {(campaigns.data?.items.length ?? 0) > 0 && <Card className="panel"><h2>Последние рассылки</h2>
      <label>Кампания<Select value={campaign ?? ""} onChange={event => setCampaign(event.target.value || undefined)}>
        <option value="">Выберите рассылку</option>
        {campaigns.data?.items.map(row => <option key={row.id} value={row.id}>
          {new Date(String(row.queuedAt)).toLocaleString("ru-RU")} · {String(row.total)} получателей
        </option>)}
      </Select></label>
    </Card>}
    {campaign && <CampaignResults key={campaign} id={campaign} />}
  </>;
}

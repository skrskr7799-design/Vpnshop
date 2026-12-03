import { Card, PageHeader, Select } from "@vpn/ui";
import { useState } from "react";
import { Action, type Field } from "./commands";
import { RequestState, Table, useAdmin, type Page, type Row } from "./views";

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
type Preview = { id: string; version: number; count: number; command: Record<string, string | number | boolean | null> };

const resultLabels: Record<string, string> = {
  REVOKED: "Сессии отозваны", SENT: "Доставлено в кабинет", CHANGED: "Пропущено · данные изменились",
  NO_CONSENT: "Пропущено · согласие отозвано", PENDING: "В очереди",
  AUTHORIZATION_REVOKED: "Пропущено · полномочия отозваны",
  COMPENSATED: "Дни начислены", ALREADY_COMPENSATED: "Уже начислено за этот инцидент",
  INELIGIBLE: "Пропущено · нет подходящего оплаченного периода",
};
const resultRows = (rows: Row[]) => rows.map(row => ({ ...row, status: resultLabels[String(row.status)] ?? row.status }));

function Confirmation({ preview, onResult }: { preview: Preview; onResult: (rows: Row[], campaignId?: string) => void }) {
  const query = useAdmin<{ recipients: Row[]; expiresAt: string }>(`/segments/preview/${preview.id}`);
  const compensation = preview.command.kind === "COMPENSATE";
  const action = compensation ? "Начислить дни" : preview.command.kind === "REVOKE_SESSIONS" ? "Отозвать сессии" : "Отправить сообщение";
  return <Card className="panel">
    <h2>Предпросмотр</h2>
    <p>{action} · получателей {preview.count}</p>
    <RequestState state={query} />
    {query.data && <>
      <p>Подтверждение доступно до {new Date(query.data.expiresAt).toLocaleTimeString("ru-RU")}.</p>
      <a className="mz-button" href={`/api/segments/preview/${preview.id}/export`}>Скачать CSV</a>
      {preview.count > query.data.recipients.length && <p>В таблице первые {query.data.recipients.length} получателей. Полный список доступен в CSV.</p>}
      <Table rows={query.data.recipients} columns={compensation ? ["id", "status"] : ["id"]} />
      {preview.count > 0 && <Action title={action} operation="audience.apply" permission="users:write"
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
  const [cursor, setCursor] = useState<string>();
  const [preview, setPreview] = useState<Preview>();
  const [outcomes, setOutcomes] = useState<Row[]>();
  const [campaign, setCampaign] = useState<string>();
  const campaigns = useAdmin<{ items: Row[] }>("/segments/campaign");
  const segments = useAdmin<Page>("/segments" + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""));
  const segment = segments.data?.items.find(row => row.id === selected);
  const version = Number(segment?.revision ?? 0);
  function reset(next = "all") { setSelected(next); setPreview(undefined); setOutcomes(undefined); }
  return <>
    <PageHeader title="Сегменты и массовые операции" description="Проверьте состав аудитории перед отправкой сообщения, отзывом сессий или начислением дней." />
    <RequestState state={segments} />
    <Card className="panel"><h2>Сохранённые сегменты</h2>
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
    </Card>
    <Card className="panel" key={selected}><h2>Операция</h2>
      <p>Маркетинговое сообщение получат только клиенты, давшие согласие. Рассылки до 5 000 получателей обрабатываются пакетами. Отзыв сессий и компенсации доступны для групп до 200 клиентов.</p>
      <Action title="Предпросмотр сообщения" operation="audience.preview" permission="users:write"
        target={selected} version={version} fields={noticeFields} after={(response, command) => {
          setOutcomes(undefined); setPreview({ id: String(response.result.id), count: Number(response.result.count), version, command });
        }} />
      <Action title="Предпросмотр начисления дней" operation="audience.preview" permission="subscription:adjust"
        target={selected} version={version} payload={{ kind: "COMPENSATE" }} fields={[
          { name: "incidentId", label: "Идентификатор инцидента" }, { name: "days", label: "Число дней (1–30)", type: "number" },
        ]} after={(response, command) => {
          setOutcomes(undefined); setPreview({ id: String(response.result.id), count: Number(response.result.count), version, command });
        }} />
      <Action title="Предпросмотр отзыва сессий" operation="audience.preview" permission="users:write"
        target={selected} version={version} payload={{ kind: "REVOKE_SESSIONS" }} after={(response, command) => {
          setOutcomes(undefined); setPreview({ id: String(response.result.id), count: Number(response.result.count), version, command });
        }} />
    </Card>
    {preview && <Confirmation key={preview.id} preview={preview} onResult={(rows, run) => {
      setOutcomes(run ? undefined : rows);
      setCampaign(run);
      setPreview(undefined);
    }} />}
    {outcomes && <Card className="panel"><h2>Результаты по клиентам</h2>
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

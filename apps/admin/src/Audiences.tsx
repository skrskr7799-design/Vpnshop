import { ClockIcon } from "@vpn/ui/atelier";
import { adminTime, adminNumber } from "./format-presentation";
import { audienceStatusSource } from "./status-presentation";
import { Button, Card, DataListCount, FormField, PageHeader, Select } from "@vpn/ui";
import { useId, useState } from "react";
import { CampaignProcessingProgress } from "./OperationProgress";
import { useOperationWatch } from "./operation-watch";
import { AudienceCsvExport } from "./AudienceCsvExport";
import { ReadListToolbar, readDenied } from "./ReadListToolbar";
import { Action, type Field } from "./commands";
import { useCan } from "./session-context";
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


function Confirmation({ preview, onResult, onActivityChange, active }: { preview: Preview; onResult: (rows: Row[], campaignId?: string) => void; onActivityChange: (active: boolean) => void; active: boolean }) {
  const query = useAdmin<{ recipients: Row[]; expiresAt: string }>(`/segments/preview/${preview.id}`);
  const compensation = preview.command.kind === "COMPENSATE";
  const canAdjust = useCan("subscription:adjust");
  const canExport = useCan("users:write");
  const action = compensation ? "Начислить дни" : preview.command.kind === "REVOKE_SESSIONS" ? "Завершить сеансы" : "Отправить уведомление";
  const notification = preview.command.kind === "SERVICE" || preview.command.kind === "MARKETING";
  return <Card className="panel">
    <h2>Проверка получателей</h2>
    <p>{preview.audience} · {action}</p>
    <div className="admin-audience-count"><strong>{adminNumber(preview.count)}</strong><span>Получателей в предварительном списке</span></div>
    {notification && <><p className="admin-meta">{preview.command.kind === "MARKETING" ? "Маркетинговое уведомление · только с согласием" : "Сервисное уведомление"}</p><h3>{typeof preview.command.title === "string" ? preview.command.title : "—"}</h3><p className="admin-audience-message">{typeof preview.command.body === "string" ? preview.command.body : "—"}</p></>}
    {compensation && <p>Дней: {valueText(preview.command.days)} · Инцидент: {typeof preview.command.incidentId === "string" ? preview.command.incidentId : "—"}. Начисление только подходящим оплаченным периодам.</p>}
    {preview.command.kind === "REVOKE_SESSIONS" && <p>Клиентам потребуется повторный вход в кабинет. Подписка и VPN-доступ не изменяются.</p>}
    <RequestState state={query} label="Получаем список получателей…" />
    {query.data && (!query.isError || active) && <>
      <p>Подтверждение доступно до {adminTime(query.data.expiresAt, "audit")}.</p>
      <p className="admin-meta">Перед выполнением сервер повторно проверит состав аудитории и применимость операции.</p>
      {canExport && !query.isError && !active && <AudienceCsvExport key={preview.id+":"+query.data.expiresAt} id={preview.id} count={preview.count} expiresAt={query.data.expiresAt}/>}
      {preview.count > query.data.recipients.length && <p>В таблице первые {query.data.recipients.length} получателей. Полный список доступен в CSV.</p>}
      <Table recordCards rows={query.data.recipients} emptyConfirmed={!query.isError && !query.isPending && preview.count > 0} emptyTitle="В полученном списке нет записей" columns={compensation ? ["id", "status"] : ["id"]} />
      {preview.count === 0 && !query.isPending && !query.isError && <p role="status">Нет получателей. Измените аудиторию или параметры операции.</p>}
      {preview.count > 0 && (!compensation || canAdjust) && <Action title={action} operation="audience.apply" permission="users:write" onActivityChange={onActivityChange}
        target={preview.id} version={preview.version} payload={preview.command} context={`Получателей: ${preview.count}`}
        after={response => onResult((response.result.outcomes ?? []) as Row[], response.result.campaign ? preview.id : undefined)} />}
    </>}
  </Card>;
}

function CampaignResults({ id }: { id: string }) {
  const watch = useOperationWatch();
  const [after, setAfter] = useState<string>();
  const query = useAdmin<{ items: Row[]; total: number; processed: number; completedAt: string | null; next: string | null }>(
    "/segments/campaign/" + id + (after ? "?after=" + encodeURIComponent(after) : ""), !after && watch.ownsPolling && watch.target?.kind==="campaign" && watch.target.id===id ? undefined : 4000);
  return <Card className="panel"><h2>Результаты рассылки</h2>
    <RequestState state={query} layout="compact-records" label="Получаем результаты рассылки…" retryInToolbar={!readDenied(query)} />
    {!readDenied(query) && <ReadListToolbar label="Управление результатами рассылки" state={query} refreshLabel="Обновить результаты рассылки"
      context={query.data && <DataListCount count={query.data.items.length} formatCount={adminNumber}/>}
      onFirst={after ? () => setAfter(undefined) : undefined} firstLabel="К началу списка"
      onNext={query.data?.next ? () => setAfter(query.data?.next ?? undefined) : undefined} nextLabel="Далее" />}
    {query.data && !readDenied(query) && <>
      {query.isError && <p className="mz-load-stale-list" role="status">Показаны последние доступные данные.</p>}
      <CampaignProcessingProgress row={query.data}/>
      <Table recordCards statusSource="audience-notice" rows={query.data.items} emptyConfirmed={!query.isPending && !query.isError} paginated={Boolean(after)} emptyTitle="Результатов обработки пока нет" columns={["id", "status"]} />
    </>}
  </Card>;
}

export function Audiences() {
  const [selected, setSelected] = useState("all");
  const [operation, setOperation] = useState<Operation>("");
  const [active, setActive] = useState(false);
  const canAdjust = useCan("subscription:adjust");
  const canCreate = useCan("users:write");
  const [creationOpen, setCreationOpen] = useState(false);
  const [creationActive, setCreationActive] = useState(false);
  const [archiveActive, setArchiveActive] = useState(false);
  const segmentActive = creationActive || archiveActive;
  const creationId = useId();
  const [cursor, setCursor] = useState<string>();
  const [preview, setPreview] = useState<Preview>();
  const [outcomes, setOutcomes] = useState<Row[]>();
  const [outcomeSource, setOutcomeSource] = useState<string | undefined>("audience-notice");
  const [campaign, setCampaign] = useState<string>();
  const campaigns = useAdmin<{ items: Row[] }>("/segments/campaign");
  const segments = useAdmin<Page>("/segments" + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""));
  const segmentRows = readDenied(segments) ? undefined : segments.data?.items;
  const segment = segmentRows?.find(row => row.id === selected);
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
    <RequestState state={segments} retryInToolbar={!readDenied(segments) && !segmentActive && !blocked} />
    <section inert={blocked} className="admin-audience-selection"><Card className="panel"><h2>Сохранённые сегменты</h2>
      <ReadListToolbar label="Управление сегментами" state={segments} refreshLabel="Обновить сегменты" disabled={segmentActive}
        context={segmentRows && <DataListCount count={segmentRows.length} formatCount={adminNumber}/>}
        onFirst={cursor ? () => { setCursor(undefined); reset(); } : undefined} firstLabel="К первой странице сегментов"
        onNext={segments.data?.nextCursor ? () => { setCursor(segments.data!.nextCursor!); reset(); } : undefined} nextLabel="Следующие сегменты"
        creation={canCreate ? { label: "Сохранить сегмент", expanded: creationOpen, controls: creationId, onToggle: () => setCreationOpen(value => !value) } : undefined} />
      {canCreate && <div id={creationId} className="admin-list-panel" hidden={!creationOpen} inert={archiveActive}>
        <Action embedded onActivityChange={setCreationActive} title="Сохранить сегмент" operation="segment.create" permission="users:write" target="new" version={0}
          fields={[{ name: "name", label: "Название" }, { name: "kind", label: "Фильтр", options: audiences }]} />
      </div>}
      <FormField label="Аудитория">{control => <Select {...control} value={selected} disabled={segmentActive || readDenied(segments)} onChange={event => reset(event.target.value)}>
        <option value="all">Все активные клиенты</option>
        {segmentRows?.map(row => <option key={row.id} value={row.id}>{String(row.name)}</option>)}
      </Select>}</FormField>
      {segment && <div inert={creationActive}><Action readUnavailable={segments.isError} retainWhileActive onActivityChange={setArchiveActive} title="Архивировать сегмент" operation="segment.archive" permission="users:write"
        target={segment.id} version={version} after={() => reset()} /></div>}
    </Card></section>
    <Card className="panel" key={selected} inert={segmentActive}><h2>Операция</h2>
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
            { name: "incidentId", label: "Идентификатор инцидента", hint: "3–100 символов: латиница, цифры, точка, подчёркивание или дефис." }, { name: "days", label: "Число дней (1–30)", type: "number", min: 1, max: 30, precision: { unit: "дн.", icon: ClockIcon } },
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
      setOutcomeSource(audienceStatusSource(preview.command.kind));
      setOutcomes(run ? undefined : rows);
      setCampaign(run);
      setPreview(undefined);
      setOperation("");
    }} />}
    {outcomes && <Card className="panel"><h2>Результаты по клиентам</h2><p>Обработано: {outcomes.length}</p>
      <Table recordCards statusSource={outcomeSource} rows={outcomes} emptyConfirmed emptyTitle="Результатов обработки нет" columns={["id", "status"]} />
    </Card>}
    {!readDenied(campaigns) && <Card className="panel"><h2>Последние рассылки</h2>
      <ReadListToolbar label="Управление списком рассылок" state={campaigns} refreshLabel="Обновить рассылки"
        context={campaigns.data && <DataListCount count={campaigns.data.items.length} formatCount={adminNumber}/>} />
      <RequestState state={campaigns} label="Получаем список рассылок…" retryInToolbar />
      {campaigns.data && campaigns.data.items.length === 0 && !campaigns.isError && <p className="admin-meta">Рассылок пока нет.</p>}
      {(campaigns.data?.items.length ?? 0) > 0 && <FormField label="Кампания">{control => <Select {...control} value={campaign ?? ""} onChange={event => setCampaign(event.target.value || undefined)}>
        <option value="">Выберите рассылку</option>
        {campaigns.data?.items.map(row => <option key={row.id} value={row.id}>
          {adminTime(row.queuedAt, "audit")} · {typeof row.total === "number" ? adminNumber(row.total) : String(row.total)} получателей
        </option>)}
      </Select>}</FormField>}
    </Card>}
    {campaign && !readDenied(campaigns) && <CampaignResults key={campaign} id={campaign} />}
  </>;
}

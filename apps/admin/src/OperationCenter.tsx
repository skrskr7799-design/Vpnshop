import { useState } from "react";
import { Link } from "react-router";
import { ActionRail, Button, Card, Disclosure, FormField, Select, DataListCount, buttonClass } from "@vpn/ui";
import { RecordList, RecordCard, shortReference } from "@vpn/ui/records";
import { InventoryScanProgress, CampaignProcessingProgress } from "./OperationProgress";
import { adminTime, adminNumber } from "./format-presentation";
import { useCan } from "./session-context";
import { RequestState, useAdmin, type Row } from "./views";
import { ReadListToolbar, readDenied } from "./ReadListToolbar";
import { useOperationWatch } from "./operation-watch";

/** Read-only sources reuse existing query keys and endpoint RBAC.
 * Mount only on explicit expansion. No shell polling, task queue or write commands. */
function InventoryOperations() {
  const watch = useOperationWatch();
  const query = useAdmin<{ items: Row[] }>("/operations/inventory",watch.ownsPolling && watch.target?.kind==="inventory" ? undefined : 5000);
  const rows = readDenied(query) || query.isError ? undefined : query.data?.items;
  const active = rows?.filter(row => row.status === "QUEUED" || row.status === "RUNNING");
  return <section aria-label="Сверка в центре операций">
    <h3>Сверка Remnawave</h3>
    <RequestState state={query} layout="compact-records" label="Получаем состояние сверки…"/>
    {active && (active.length ? <RecordList label="Текущие сверки">{active.map(row => <li key={row.id}>
      <RecordCard density="compact" reference="Запуск сверки" title={"Сверка · "+shortReference(row.id)}
        body={<InventoryScanProgress row={row} showStatus/>}
        action={<ActionRail label="Действия наблюдения" appearance="individual"><Link to={"/operations/inventory/"+encodeURIComponent(row.id)} className={buttonClass("secondary")}>Посмотреть расхождения</Link>
          <Button variant="secondary" disabled={watch.target?.kind==="inventory" && watch.target.id===row.id} onClick={() => watch.setTarget({kind:"inventory",id:row.id})}>Наблюдать сверку</Button></ActionRail>}/>
    </li>)}</RecordList> : <p className="admin-meta">В полученном списке нет активных сверок.</p>)}
    {!readDenied(query) && <Link to="/operations/inventory" className="mz-navigation-link">История сверок</Link>}
  </section>;
}
function CampaignObservation({ id }: { id: string }) {
  const watch = useOperationWatch();
  const query = useAdmin<{ processed: number; total: number; completedAt: string | null }>("/segments/campaign/"+encodeURIComponent(id),watch.ownsPolling && watch.target?.kind==="campaign" && watch.target.id===id ? undefined : 4000);
  return <>
    <RequestState state={query} layout="compact-records" label="Получаем состояние рассылки…"/>
    {query.data && !query.isError && !readDenied(query) && <><CampaignProcessingProgress row={query.data}/>
      <Button variant="secondary" disabled={watch.target?.kind==="campaign" && watch.target.id===id} onClick={() => watch.setTarget({kind:"campaign",id})}>Наблюдать рассылку</Button></>}
  </>;
}
function CampaignOperations() {
  const query = useAdmin<{ items: Row[] }>("/segments/campaign");
  const [selected,setSelected] = useState("");
  const rows = query.isError || readDenied(query) ? undefined : query.data?.items;
  const current = rows?.find(row => row.id === selected) ?? rows?.[0];
  return <section aria-label="Рассылки в центре операций">
    <h3>Рассылки</h3>
    <RequestState state={query} layout="compact-records" label="Получаем список рассылок…" retryInToolbar={Boolean(rows)}/>
    {rows && <>
      <ReadListToolbar label="Управление рассылками в центре операций" state={query} refreshLabel="Обновить список рассылок"
        context={<DataListCount count={rows.length} formatCount={adminNumber}/>}/>
      {current ? <>
        <FormField label="Рассылка в центре операций">{control => <Select {...control} value={current.id} onChange={event => setSelected(event.target.value)}>
          {rows.map(row => <option key={row.id} value={row.id}>{adminTime(row.queuedAt,"audit")} · {shortReference(row.id)}</option>)}
        </Select>}</FormField>
        <CampaignObservation key={current.id} id={current.id}/>
      </> : <p className="admin-meta">Рассылок пока нет.</p>}
    </>}
    {!readDenied(query) && <Link to="/segments" className="mz-navigation-link">Аудитории и результаты</Link>}
  </section>;
}
export function OperationCenter() {
  const [open,setOpen] = useState(false);
  const canInventory = useCan("jobs:write");
  const canCampaign = useCan("users:write");
  const canRead = useCan("ops:read");
  if (!canRead || (!canInventory && !canCampaign)) return null;
  return <Card className="panel admin-operation-center">
    <Disclosure variant="group" label="Центр операций" description="Наблюдение за серверными задачами"
      onToggle={event => setOpen(event.currentTarget.open)}>
      {open && <>
        <p className="admin-meta">Данные доступных вам операций. Обработка не означает успешную выдачу или доставку.</p>
        {canInventory && <InventoryOperations/>}
        {canCampaign && <CampaignOperations/>}
      </>}
    </Disclosure>
  </Card>;
}

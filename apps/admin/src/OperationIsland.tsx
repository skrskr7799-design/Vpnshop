import { Link } from "react-router";
import { useId, useState } from "react";
import { ActionRail, Button, Card, buttonClass } from "@vpn/ui";
import { ActivityIcon } from "@vpn/ui/atelier";
import { shortReference } from "@vpn/ui/records";
import { InventoryScanProgress, CampaignProcessingProgress } from "./OperationProgress";
import { useOperationWatch } from "./operation-watch";
import { watchedInventory } from "./operations-presentation";
import { RequestState } from "./views";
import { readDenied } from "./ReadListToolbar";
import "./living-operations.css";

/** A compact, route-persistent observation, not a command or completion toast. */
export function OperationIsland() {
  const {target,query,ownsPolling,setTarget} = useOperationWatch();
  if (!target || !query) return null;
  return <ObservedIsland key={target.kind+":"+target.id} watch={{target,query,ownsPolling,setTarget}}/>;
}
function ObservedIsland({watch}: {watch: ReturnType<typeof useOperationWatch> & {
  target: NonNullable<ReturnType<typeof useOperationWatch>["target"]>;
  query: NonNullable<ReturnType<typeof useOperationWatch>["query"]>;
}}) {
  const {target,query,ownsPolling,setTarget}=watch;
  const [expanded,setExpanded]=useState(true);
  const contentId=useId();
  const denied = readDenied(query);
  const data = query.isError || denied ? undefined : query.data;
  const row = watchedInventory(target,data);
  const inventory = target.kind === "inventory";
  const state=denied?"denied":query.isError?"unavailable":ownsPolling?"watching":"settled";
  const caption=state==="denied"?"Нет доступа":state==="unavailable"?"Нет данных":state==="watching"?"Наблюдение":"Итог наблюдения";
  return <Card className="panel admin-operation-island" data-observation={state} data-expanded={expanded}>
    <div className="admin-operation-island-heading"><h2><Button variant="secondary" className="admin-operation-island-toggle"
      aria-expanded={expanded} aria-controls={contentId} onClick={()=>setExpanded(v=>!v)}>
      <ActivityIcon size={20}/><span>{caption}</span><span aria-hidden="true">{expanded?"−":"+"}</span>
    </Button></h2></div>
    <div id={contentId} className="admin-operation-island-detail" hidden={!expanded}>
    {!denied && <p className="admin-meta">{inventory ? "Сверка Remnawave" : "Рассылка"} · {shortReference(target.id)}</p>}
    {denied ? <p role="status">Наблюдение недоступно. Данные скрыты.</p> :
      <RequestState state={query} label="Получаем состояние операции…"/>}
    {data && (inventory ? row ? <InventoryScanProgress row={row} showStatus/> :
      <p className="admin-meta">Запуск отсутствует в полученном списке. Итог неизвестен.</p> : <CampaignProcessingProgress row={data}/>)}
    {data && <p className="admin-meta" role="status">{ownsPolling ? "Наблюдение включено" : "Автоматическое наблюдение завершено"}</p>}
    <ActionRail label="Управление наблюдением" appearance="individual">
      {!denied && <Link className={buttonClass("secondary")} to={inventory ? "/operations/inventory" : "/segments"}>К операциям</Link>}
      <Button variant="secondary" onClick={() => setTarget(null)}>Закрыть наблюдение</Button>
    </ActionRail>
    </div>
  </Card>;
}

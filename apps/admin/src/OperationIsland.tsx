import { Link } from "react-router";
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
  const denied = readDenied(query);
  const data = query.isError || denied ? undefined : query.data;
  const row = watchedInventory(target,data);
  const inventory = target.kind === "inventory";
  return <Card className="panel admin-operation-island" data-observation={denied?"denied":query.isError?"unavailable":ownsPolling?"watching":"settled"}>
    <div className="admin-operation-island-heading"><ActivityIcon size={20}/><h2>Наблюдение за операцией</h2></div>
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
  </Card>;
}

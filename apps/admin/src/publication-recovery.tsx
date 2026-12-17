import { ArrowRightIcon } from "@vpn/ui/atelier";
import { createContext, useContext, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { Link } from "react-router";
import { Button, LivingActionStatus } from "@vpn/ui";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { parseReconciliation } from "./command-recovery";
import { PublicationRecoveryStore, emptyPublications, type PublicationEntry } from "./publication-recovery-store";
import type { Principal } from "./session-context";

const RecoveryContext=createContext<PublicationRecoveryStore | null>(null);
const empty=()=>emptyPublications;
const noopSubscribe=()=>()=>{};
export function recoveryScope(principal: Principal): string | null {
  return principal.sessionId ? JSON.stringify([principal.user.id,principal.sessionId,principal.user.role,principal.security.version,[...principal.permissions].sort()]) : null;
}
export function PublicationRecoveryProvider({ children }: { children: ReactNode }) {
  const [store]=useState(()=>new PublicationRecoveryStore());
  useLayoutEffect(()=>{ store.activate(); return ()=>store.close(); },[store]);
  return <RecoveryContext.Provider value={store}>{children}</RecoveryContext.Provider>;
}
export function usePublicationRecoveryStore() { return useContext(RecoveryContext); }
export function usePublicationRecovery(target?:string) {
  const context=usePublicationRecoveryStore();
  const store=target ? context : null;
  const entries=useSyncExternalStore(store?.subscribe ?? noopSubscribe,store?.getSnapshot ?? empty,empty);
  return {store,entry:target ? entries.get(target) : undefined};
}
function ReceiptCheck({store,target,entry}:{store:PublicationRecoveryStore;target:string;entry:Extract<PublicationEntry,{phase:"unknown"}>}) {
  const cache=useQueryClient();
  const [checking,setChecking]=useState(false);
  const [message,setMessage]=useState("");
  async function check() {
    if (checking || !store.isActive() || store.getSnapshot().get(target)!==entry) return;
    setChecking(true);setMessage("");
    const {key,envelope}=entry.attempt;
    try {
      const {command,expectedVersion,reason}=envelope;
      const receipt=parseReconciliation(await api<unknown>("/command-receipts/"+entry.operation+"/"+encodeURIComponent(target),
        {method:"POST",key,body:{command,expectedVersion,reason}}),target,entry.operation);
      if (receipt) {
        if (store.confirmLookup(target,key,entry.operation,receipt)) {
          try { await cache.invalidateQueries({queryKey:["admin"]},{throwOnError:true}); }
          catch { store.markRefreshFailed(target,receipt.commandId); }
        }
      } else if (store.getSnapshot().get(target)===entry) setMessage("Подтверждение пока не найдено. Исходный запрос сохранён.");
    } catch {
      if (store.getSnapshot().get(target)===entry) setMessage("Не удалось проверить результат. Исходный запрос сохранён.");
    } finally { setChecking(false); }
  }
  return <><Button variant="secondary" loading={checking} onClick={()=>void check()}>Проверить результат</Button>
    {message && <p className="admin-meta" role="status">{message}</p>}</>;
}
export function PublicationRecoveryNotice() {
  const store=usePublicationRecoveryStore();
  const entries=useSyncExternalStore(store?.subscribe ?? noopSubscribe,store?.getSnapshot ?? empty,empty);
  if (!store || entries.size===0) return null;
  return <section className="mz-card panel" aria-label="Восстановление операций с тарифами">
    <h2>Восстановление операций с тарифами</h2>
    {[...entries].map(([target,entry])=><div key={target}>
      <p className="admin-meta">{entry.operation==="plan.publish"?"Публикация предложения":entry.operation==="plan.schedule"?"Планирование публикации":"Редактирование черновика"} · {target}</p>
      <LivingActionStatus state={entry.phase==="acknowledged" ? {phase:"acknowledged",refresh:entry.refreshFailed?"failed":"current"} : {phase:entry.phase==="sending"?"working":"unknown"}} appearance="bare"/>
      <div className="mz-actions">
        <Link className="mz-navigation-link" to={"/plans/"+encodeURIComponent(target)}>{entry.operation==="plan.publish"?"Вернуться к публикации":entry.operation==="plan.schedule"?"Вернуться к расписанию":"Вернуться к черновику"}<ArrowRightIcon size={16}/></Link>
        {entry.phase==="unknown" && <ReceiptCheck key={entry.attempt.key} store={store} target={target} entry={entry}/>}
        {entry.phase==="acknowledged" && <Button variant="secondary" onClick={()=>store.dismiss(target)}>Скрыть подтверждение</Button>}
      </div>
      {entry.phase==="unknown" && entry.retryBlocked && <p className="admin-meta">Повтор заблокирован. Проверьте журнал действий.</p>}
    </div>)}
  </section>;
}

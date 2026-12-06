import { createContext, useContext, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { Link } from "react-router";
import { Button, LivingActionStatus } from "@vpn/ui";
import { PublicationRecoveryStore, emptyPublications } from "./publication-recovery-store";
import type { Principal } from "./session";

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
export function PublicationRecoveryNotice() {
  const store=usePublicationRecoveryStore();
  const entries=useSyncExternalStore(store?.subscribe ?? noopSubscribe,store?.getSnapshot ?? empty,empty);
  if (!store || entries.size===0) return null;
  return <section className="mz-card panel" aria-label="Восстановление публикаций">
    <h2>Восстановление публикаций</h2>
    {[...entries].map(([target,entry])=><div key={target}>
      <LivingActionStatus state={entry.phase==="acknowledged" ? {phase:"acknowledged",refresh:entry.refreshFailed?"failed":"current"} : {phase:entry.phase==="sending"?"working":"unknown"}} appearance="bare"/>
      <div className="mz-actions">
        <Link to={"/plans/"+encodeURIComponent(target)}>Вернуться к публикации</Link>
        {entry.phase==="acknowledged" && <Button variant="quiet" onClick={()=>store.dismiss(target)}>Скрыть подтверждение</Button>}
      </div>
      {entry.phase==="unknown" && entry.retryBlocked && <p className="admin-meta">Повтор заблокирован. Проверьте журнал действий.</p>}
    </div>)}
  </section>;
}

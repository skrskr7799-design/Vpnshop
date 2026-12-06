import { createContext,useContext,useLayoutEffect,useState,useSyncExternalStore,type ReactNode } from "react";
import { Link,useLocation } from "react-router";
import { LivingActionStatus,buttonClass } from "@vpn/ui";
import { AccessRecoveryStore } from "./access-recovery-store";
import { accessUnresolved } from "./access-execution";

const Context=createContext<AccessRecoveryStore|null>(null);
export function AccessRecoveryProvider({children,enabled}:{children:ReactNode;enabled:boolean}){
  const [store]=useState(()=>new AccessRecoveryStore());
  useLayoutEffect(()=>{if(enabled)store.activate();return ()=>store.close();},[store,enabled]);
  return <Context.Provider value={store}>{children}</Context.Provider>;
}
export function useAccessRecovery(){
  const store=useContext(Context);
  if(!store)throw new Error("Missing customer access recovery provider");
  return {store,state:useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot)};
}
export function AccessRecoveryNotice(){
  const {state:{attempt,receipt,refreshFailed,refreshing}}=useAccessRecovery();
  const {pathname}=useLocation();
  if(pathname==="/account/connect" || !attempt && !refreshFailed && !refreshing && !(receipt && accessUnresolved(receipt)))return null;
  return <section className="mz-card mzt-panel" aria-label="Операция с VPN-доступом">
    <LivingActionStatus state={attempt?{phase:attempt.phase==="sending"?"working":"unknown"}:
      receipt && accessUnresolved(receipt) ? {phase:receipt.status==="REVIEW"?"unknown":"external-waiting"}:{phase:"acknowledged",refresh:refreshFailed?"failed":"current"}} appearance="bare"/>
    {refreshFailed && <p className="mz-muted">Запрос принят. Не удалось обновить данные.</p>}
    <Link className={buttonClass("secondary")} to="/account/connect">Вернуться к подключению</Link>
  </section>;
}

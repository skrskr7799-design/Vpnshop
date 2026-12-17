import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { api } from "./api";
import { readDenied } from "./ReadListToolbar";
import { useCan, useSession } from "./session-context";
import { operationWatchPath, operationWatchInterval, type OperationTarget, type OperationObservation } from "./operations-presentation";

type WatchContext = {
  target: OperationTarget | null;
  setTarget: (target: OperationTarget | null) => void;
  ownsPolling: boolean;
  query: UseQueryResult<OperationObservation> | null;
};
const Watch = createContext<WatchContext>({target:null,setTarget:() => {},ownsPolling:false,query:null});
export const useOperationWatch = () => useContext(Watch);

/** One opt-in observation per authenticated shell. No automatic polling before
 * selection, no local storage, no second query namespace for observed operations. */
export function OperationWatchProvider({ children }: { children: ReactNode }) {
  const [requested,setTarget] = useState<OperationTarget|null>(null);
  const session = useSession();
  const canRead = useCan("ops:read");
  const inventory = useCan("jobs:write");
  const campaign = useCan("users:write");
  const target = requested && canRead && (requested.kind==="inventory" ? inventory : campaign) ? requested : null;
  useEffect(() => { if (requested && !target) setTarget(null); },[requested,target]);
  const path = target ? operationWatchPath(target) : "";
  const query = useQuery({queryKey:["admin",session?.user.id,path || "operation-watch-disabled"],
    queryFn:({signal}) => api<OperationObservation>(path,{signal}), enabled:Boolean(session && target),retry:false,
    refetchInterval: current => operationWatchInterval(target,current.state.data,readDenied(current.state))});
  const ownsPolling = operationWatchInterval(target,query.data,readDenied(query)) !== false;
  return <Watch.Provider value={{target,setTarget,ownsPolling,query:target ? query : null}}>{children}</Watch.Provider>;
}

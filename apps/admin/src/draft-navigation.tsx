import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useBlocker } from "react-router";
import { ConfirmDialog } from "@vpn/ui";
import { draftNavigationRequiresConfirmation } from "@vpn/ui/forms";

type Register = (discard: () => void) => () => void;
const DraftNavigationContext = createContext<Register | null>(null);

/** Single router blocker per mounted authenticated workspace.
 * Registry holds callbacks only, no raw field values or credentials. */
export function DraftNavigationProvider({ children }: { children: ReactNode }) {
  const drafts = useRef(new Map<symbol, () => void>());
  const beforeUnload = useCallback((event: BeforeUnloadEvent) => {
    if (!drafts.current.size) return;
    event.preventDefault();
    event.returnValue = "";
  }, []);
  const register = useMemo<Register>(() => discard => {
    const id = Symbol();
    if (!drafts.current.size) window.addEventListener("beforeunload", beforeUnload);
    drafts.current.set(id, discard);
    return () => {
      drafts.current.delete(id);
      if (!drafts.current.size) window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [beforeUnload]);
  useEffect(() => () => window.removeEventListener("beforeunload", beforeUnload), [beforeUnload]);
  const blocker = useBlocker(useCallback(({ currentLocation, nextLocation }: {
    currentLocation: { pathname: string; search: string }; nextLocation: { pathname: string; search: string };
  }) => draftNavigationRequiresConfirmation(drafts.current.size > 0, currentLocation, nextLocation), []));
  const [leaving, setLeaving] = useState(false);
  // Close the native modal before proceeding so its focus restoration cannot
  // override the destination's normal focus management.
  useEffect(() => {
    if (!leaving) return;
    if (blocker.state === "blocked") {
      for (const discard of drafts.current.values()) discard();
      blocker.proceed();
    }
    setLeaving(false);
  }, [leaving, blocker]);
  return <DraftNavigationContext.Provider value={register}>
    {children}
    <ConfirmDialog open={blocker.state === "blocked" && !leaving} title="Покинуть страницу?"
      className={"admin-draft-navigation admin-draft-navigation--" + blocker.state}
      appearance="quiet" impact="attention" cancelLabel="Продолжить редактирование" confirmLabel="Уйти без сохранения"
      onClose={() => { if (blocker.state === "blocked") blocker.reset(); }}
      onConfirm={() => setLeaving(true)}>
      <p>Несохранённые изменения условий и расписания будут потеряны. Уже отправленные операции не отменяются.</p>
    </ConfirmDialog>
  </DraftNavigationContext.Provider>;
}

export function useDraftNavigation(enabled: boolean, discard?: () => void) {
  const register = useContext(DraftNavigationContext);
  const latestDiscard = useRef(discard);
  useLayoutEffect(() => { latestDiscard.current = discard; }, [discard]);
  useLayoutEffect(() => {
    if (!enabled || !register) return;
    return register(() => latestDiscard.current?.());
  }, [enabled, register]);
}

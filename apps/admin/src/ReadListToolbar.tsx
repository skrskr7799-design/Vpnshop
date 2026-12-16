import { ActionRail, Button, IconButton } from "@vpn/ui";
import { RefreshIcon, ArrowLeftIcon, ArrowRightIcon, PlusIcon } from "@vpn/ui/atelier";
import { LivingRefresh } from "@vpn/ui/loading/presentation";
import "@vpn/ui/loading/style.css";
import "./list-toolbar.css";
import type { ReactNode } from "react";
import { ApiError } from "./api";

type ReadState = { isFetching: boolean; isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown };
export function readDenied(state: { error: unknown }) {
  return state.error instanceof ApiError && (state.error.status === 401 || state.error.status === 403);
}
export function ListRefreshButton({ state, label = "Обновить данные", disabled = false }: { state: ReadState; label?: string; disabled?: boolean }) {
  return <Button variant="quiet" className="mz-icon-button admin-list-refresh" type="button" aria-label={label} title={label} disabled={disabled || state.isFetching} onClick={() => void state.refetch()}>
    <RefreshIcon size={20}/><LivingRefresh motion="dots" active={state.isFetching && !state.isPending && !state.isError}/>
  </Button>;
}
export function ReadListToolbar({ label, context, state, onFirst, onNext, firstLabel = "К началу", nextLabel = "Следующая страница", refreshLabel = "Обновить данные", creation, disabled = false }: {
  label: string; context?: ReactNode; state: ReadState; onFirst?: () => void; onNext?: () => void;
  firstLabel?: string; nextLabel?: string; refreshLabel?: string; creation?: { label: string; expanded: boolean; controls: string; onToggle: () => void }; disabled?: boolean;
}) {
  if (readDenied(state)) return null;
  const count = 1 + Number(Boolean(onFirst)) + Number(Boolean(onNext)) + Number(Boolean(creation));
  return <div className="admin-list-toolbar admin-read-toolbar">
    <div className="admin-list-toolbar-label">{context}</div>
    <ActionRail label={label} appearance={count > 1 ? "unified" : "individual"}>
      <ListRefreshButton state={state} label={refreshLabel} disabled={disabled}/>
      {onFirst && <IconButton icon={ArrowLeftIcon} label={firstLabel} title={firstLabel} type="button" disabled={disabled || state.isFetching} onClick={onFirst}/>}
      {onNext && <IconButton icon={ArrowRightIcon} label={nextLabel} title={nextLabel} type="button" disabled={disabled || state.isFetching} onClick={onNext}/>}
      {creation && <IconButton icon={PlusIcon} label={creation.label} title={creation.label} type="button" aria-expanded={creation.expanded} aria-controls={creation.controls} disabled={disabled} onClick={creation.onToggle}/>}
    </ActionRail>
  </div>;
}

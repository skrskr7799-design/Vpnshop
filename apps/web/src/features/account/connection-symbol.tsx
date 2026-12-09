import { LinkIcon, LockIcon, ClockIcon, HourglassIcon, AlertTriangleIcon } from "@vpn/ui/atelier";

export type ConnectionSymbolState = "ready" | "locked" | "waiting" | "review" | "expired";
/** Dashboard-only composition. Ready means link delivery, never live tunnel observation. */
export function ConnectionSymbol({ state }: { state: ConnectionSymbolState }) {
  const Glyph = state === "ready" ? LinkIcon : state === "waiting" ? ClockIcon : state === "expired" ? HourglassIcon : state === "review" ? AlertTriangleIcon : LockIcon;
  return <svg className="mzt-overview-symbol" data-state={state} viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <circle cx="24" cy="24" r="20" stroke="var(--mz-control-border)" strokeWidth="1.2" strokeDasharray={state === "ready" ? undefined : "3 4"}/>
    <g transform="translate(8 8)"><Glyph size={32} focusable="false"/></g>
  </svg>;
}

import { FingerprintIcon, MonitorIcon, ShieldCheckIcon, ShieldMinusIcon, ShieldAlertIcon, ShieldXIcon } from "./atelier";

export type SecuritySymbolKind = "methods" | "passkey" | "sessions" | "2fa";
export type SecuritySymbolState = "connected" | "empty" | "attention" | "unknown" | "neutral" | "revoked";
/** A summary, not a security score. Unknown and disabled must never look verified. */
export function SecuritySymbol({ kind, state = "neutral" }: { kind: SecuritySymbolKind; state?: SecuritySymbolState }) {
  const ShieldGlyph = state === "connected" ? ShieldCheckIcon : state === "attention" ? ShieldAlertIcon : state === "revoked" ? ShieldXIcon : ShieldMinusIcon;
  return <svg className="mz-command-symbol mz-security-symbol" data-kind={kind} data-security-state={state} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <circle cx="32" cy="32" r="29" stroke="var(--mz-control-border)" strokeWidth="1" strokeDasharray={state === "unknown" ? "3 5" : undefined}/>
    {kind === "passkey" ? <g transform="translate(8 8)"><FingerprintIcon size={48} focusable="false"/></g> :
      kind === "sessions" ? <>
        <g transform="translate(11 12)"><MonitorIcon size={42} focusable="false"/></g>
        {state === "connected" ? <circle cx="32" cy="30" r="4" fill="currentColor"/> : <path d="M28 30h8"/>}
      </> : <g transform="translate(7 7)" strokeDasharray={state === "empty" || state === "unknown" ? "4 4" : undefined}>
        <ShieldGlyph size={50} focusable="false"/>
      </g>}
  </svg>;
}
export function securityCount(count: number, forms: readonly [string,string,string]): string {
  const last = count % 10, teen = count % 100 >= 11 && count % 100 <= 14;
  return count + " " + forms[!teen && last === 1 ? 0 : !teen && last >= 2 && last <= 4 ? 1 : 2];
}

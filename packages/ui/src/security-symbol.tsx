export type SecuritySymbolKind = "methods" | "passkey" | "sessions" | "2fa";
export type SecuritySymbolState = "connected" | "empty" | "attention" | "unknown" | "neutral" | "revoked";
/** A summary, not a security score. Unknown and disabled must never look verified. */
export function SecuritySymbol({ kind, state = "neutral" }: { kind: SecuritySymbolKind; state?: SecuritySymbolState }) {
  return <svg className="mz-command-symbol mz-security-symbol" data-kind={kind} data-security-state={state} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <circle cx="32" cy="32" r="29" stroke="var(--mz-control-border)" strokeWidth="1" strokeDasharray={state === "unknown" ? "3 5" : undefined}/>
    {kind === "passkey" ? <>{[7,12,17,22].map(r => <path key={r} d={`M${32-r} 33a${r} ${r} 0 0 1 ${r*2} 0q0 12 -${r/3} 17`}/>)}</> :
      kind === "sessions" ? <><rect x="17" y="19" width="30" height="23" rx="4"/><path d="M32 42V48M24 48H40"/>{state === "connected" ? <circle cx="32" cy="30" r="4" fill="currentColor"/> : <path d="M28 30h8"/>}</> :
      <><path d="M32 12L49 19V33Q49 45 32 53Q15 45 15 33V19Z" strokeDasharray={state === "empty" || state === "unknown" ? "4 4" : undefined}/>
        {state === "connected" ? <path d="M24 32l6 6 11-13" strokeWidth="2.6"/> : state === "attention" ? <path d="M32 24V34M32 40v1" strokeWidth="2.7"/> : state === "revoked" ? <path d="M26 26l12 12m0-12L26 38"/> : <path d="M26 32H38" strokeWidth="2.4"/>}</>}
  </svg>;
}
export function securityCount(count: number, forms: readonly [string,string,string]): string {
  const last = count % 10, teen = count % 100 >= 11 && count % 100 <= 14;
  return count + " " + forms[!teen && last === 1 ? 0 : !teen && last >= 2 && last <= 4 ? 1 : 2];
}

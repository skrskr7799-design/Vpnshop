import { useId, useRef, useState, type ReactNode } from "react";
import { Icon } from "./icons";

export type CommandDockItem = { id: string; label: string; value?: string; icon: ReactNode; content: ReactNode };
/** Local disclosures, not route tabs. Keep hidden bodies mounted so a retry or draft is not lost on switching. */
export function CommandDock({ items, label, openId, onOpenChange, lockedOpen, className = "" }: {
  items: readonly CommandDockItem[]; label: string; openId?: string | null; onOpenChange?: (id: string | null) => void; lockedOpen?: string; className?: string;
}) {
  const prefix = useId();
  const [internal, setInternal] = useState<string | null>(null);
  const active = lockedOpen ?? (openId !== undefined ? openId : internal);
  function setActive(id: string | null) { if (lockedOpen) return; if (openId === undefined) setInternal(id); onOpenChange?.(id); }
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  function close(id: string) { if (lockedOpen) return; setActive(null); buttons.current.get(id)?.focus(); }
  return <section className={["mz-command-dock", className].filter(Boolean).join(" ")} aria-label={label}>
    <div className="mz-command-dock-rail" style={{ gridTemplateColumns: `repeat(${Math.max(1, items.length)}, minmax(0, 1fr))` }}>
      {items.map(item => <button key={item.id} ref={node => { if (node) buttons.current.set(item.id, node); else buttons.current.delete(item.id); }}
        className="mz-command-dock-trigger" type="button" id={prefix + "-" + item.id}
        aria-expanded={active === item.id} aria-controls={prefix + "-panel-" + item.id}
        aria-label={item.label + (item.value ? ": " + item.value : "")}
        disabled={!!lockedOpen}
        onClick={() => setActive(active === item.id ? null : item.id)}>
        {item.icon}<span className="mz-command-dock-label">{item.label}</span>
        {item.value && <span className="mz-command-dock-value">{item.value}</span>}
      </button>)}
    </div>
    {items.map(item => <div key={item.id} className="mz-command-dock-panel" id={prefix + "-panel-" + item.id}
      role="region" aria-labelledby={prefix + "-" + item.id} hidden={active !== item.id}
      onKeyDown={event => { if (event.key === "Escape" && !event.defaultPrevented && !(event.target instanceof Element && event.target.closest("dialog"))) { event.stopPropagation(); close(item.id); } }}>
      <div className="mz-command-dock-heading"><h3>{item.label}</h3><button type="button" className="mz-command-dock-close" aria-label="Свернуть" disabled={!!lockedOpen} onClick={() => close(item.id)}><Icon name="close" size={18}/></button></div>
      {item.content}
    </div>)}
  </section>;
}

/** Geometry from MZT Command Dock V2; colors are the locked MZT tokens. */
export function SupportStatusSymbol({ status }: { status: string }) {
  return <svg className="mz-command-symbol" data-status={status} viewBox="0 0 48 48" fill="none" aria-hidden="true" focusable="false">
    <circle cx="24" cy="24" r="18" stroke="var(--mz-line)" strokeWidth="1.5"/>
    {status === "OPEN" ? <><circle cx="24" cy="24" r="13" stroke="currentColor" strokeWidth="2"/><circle cx="24" cy="24" r="4" fill="currentColor"/></> :
      status === "IN_PROGRESS" ? <><path d="M24 11 A13 13 0 1 1 11 24" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/><path d="M24 18V25L29 28" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></> :
      status === "WAITING_CUSTOMER" ? <><circle cx="24" cy="24" r="13" stroke="currentColor" strokeWidth="2" strokeDasharray="3 4"/><path d="M21 19V29M27 19V29" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></> :
      status === "RESOLVED" ? <><path d="M24 11 A13 13 0 1 1 11 24" stroke="currentColor" strokeWidth="2"/><path d="M18 24L22 28L30 20" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></> :
      status === "CLOSED" ? <><circle cx="24" cy="24" r="13" stroke="currentColor" strokeWidth="2"/><path d="M18 24L22 28L30 20" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></> :
      <circle cx="24" cy="24" r="13" stroke="currentColor" strokeWidth="2" strokeDasharray="2 5"/>}
  </svg>;
}
export function SupportPrioritySymbol({ priority }: { priority: string }) {
  const level = ["LOW", "NORMAL", "HIGH", "URGENT"].indexOf(priority) + 1;
  return <svg className="mz-command-symbol" data-priority={priority} viewBox="0 0 64 48" aria-hidden="true" focusable="false">
    {[6,15,24,33].map((height,i) => <rect key={i} x={7 + i*14} y={44-height} width="8" height={height} rx="2" fill={i < level ? "currentColor" : "var(--mz-line)"}/>)}
  </svg>;
}
export function SupportChoice({ name, options, value, label, disabled }: { name: string; options: readonly { value: string; label: string; icon: ReactNode }[]; value?: string; label: string; disabled?: boolean }) {
  return <fieldset className="mz-command-choices" disabled={disabled}><legend>{label}</legend>
    {options.map(option => <label className="mz-command-choice" key={option.value}>
      <input className="mz-command-choice-input" type="radio" name={name} value={option.value} defaultChecked={option.value === value} required/>
      {option.icon}<span>{option.label}</span><Icon name="check" size={16}/>
    </label>)}
  </fieldset>;
}

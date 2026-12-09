import { useId, useRef, useState, type ReactNode } from "react";
import { ChevronDownIcon, MoreHorizontalIcon, XIcon, CheckIcon } from "./atelier";
import type { ActionImpact } from "./actions/core";
import "./command-dock.css";

export type CommandDockItem = { id: string; label: string; value?: string; icon: ReactNode; content: ReactNode; group?: string; description?: string; impact?: ActionImpact };
/** Local disclosures, not route tabs. Keep hidden bodies mounted so a retry or draft is not lost on switching. */
export function CommandDock({ items, label, openId, onOpenChange, lockedOpen, className = "", appearance = "rail", embedded = false }: {
  items: readonly CommandDockItem[]; label: string; openId?: string | null; onOpenChange?: (id: string | null) => void; lockedOpen?: string; className?: string; appearance?: "rail" | "portal"; embedded?: boolean;
}) {
  const prefix = useId();
  const [internal, setInternal] = useState<string | null>(null);
  const active = lockedOpen ?? (openId !== undefined ? openId : internal);
  function setActive(id: string | null) { if (lockedOpen) return; if (openId === undefined) setInternal(id); onOpenChange?.(id); }
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  function close(id: string) { if (lockedOpen) return; setActive(null); buttons.current.get(id)?.focus(); }
  const portal = appearance === "portal";
  // Keep original order. Consecutive groups share one visible heading; never reorder commands.
  const groups: { label?: string; items: CommandDockItem[] }[] = [];
  for (const item of items) {
    const previous = groups.at(-1);
    if (previous && previous.label === item.group) previous.items.push(item);
    else groups.push({ label: item.group, items: [item] });
  }
  function trigger(item: CommandDockItem) {
    return <button key={item.id} ref={node => { if (node) buttons.current.set(item.id, node); else buttons.current.delete(item.id); }}
      className="mz-command-dock-trigger" type="button" id={prefix + "-" + item.id}
      aria-expanded={active === item.id} aria-controls={prefix + "-panel-" + item.id}
      aria-label={item.label + (item.value ? ": " + item.value : "")}
      aria-describedby={portal && item.description ? prefix + "-description-" + item.id : undefined}
      data-impact={portal ? item.impact ?? "ordinary" : undefined}
      disabled={!!lockedOpen}
      onClick={() => setActive(active === item.id ? null : item.id)}>
      {portal ? <>
        <span className="mz-command-portal-icon" aria-hidden="true">{item.icon}</span>
        <span className="mz-command-portal-copy">
          <span className="mz-command-dock-label">{item.label}</span>
          {item.value && <span className="mz-command-dock-value">{item.value}</span>}
          {item.description && <span className="mz-command-portal-description" id={prefix + "-description-" + item.id}>{item.description}</span>}
        </span>
        <span className="mz-command-portal-chevron"><ChevronDownIcon size={16}/></span>
      </> : <>{item.icon}<span className="mz-command-dock-label">{item.label}</span>
        {item.value && <span className="mz-command-dock-value">{item.value}</span>}</>}
    </button>;
  }
  return <section className={["mz-command-dock", className].filter(Boolean).join(" ")} aria-label={label} data-appearance={appearance} data-embedded={embedded || undefined}>
    {portal ? <div className="mz-command-portal-list">
      {groups.map((group,index) => <div className="mz-command-portal-group" role={group.label ? "group" : undefined} aria-label={group.label} key={index}>
        {group.label && <p className="mz-command-portal-caption" aria-hidden="true">{group.label}</p>}
        {group.items.map(trigger)}
      </div>)}
    </div> : <div className="mz-command-dock-rail" style={{ gridTemplateColumns: `repeat(${Math.max(1, items.length)}, minmax(0, 1fr))` }}>
      {items.map(trigger)}
    </div>}
    {items.map(item => <div key={item.id} className="mz-command-dock-panel" id={prefix + "-panel-" + item.id}
      role="region" aria-labelledby={prefix + "-" + item.id} hidden={active !== item.id}
      onKeyDown={event => { if (event.key === "Escape" && !event.defaultPrevented && !(event.target instanceof Element && event.target.closest("dialog"))) { event.stopPropagation(); close(item.id); } }}>
      <div className="mz-command-dock-heading"><h3>{item.label}</h3><button type="button" className="mz-command-dock-close" aria-label="Свернуть" disabled={!!lockedOpen} onClick={() => close(item.id)}><XIcon size={18}/></button></div>
      {item.content}
    </div>)}
  </section>;
}

/** Local, optional action entry. Keep the dock mounted while collapsed; no second modal. */
export function ActionPortal({ label, items, lockedOpen }: {
  label: string; items: readonly CommandDockItem[]; lockedOpen?: string;
}) {
  const id = useId();
  const [expanded, setExpanded] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  if (!items.length) return null;
  const open = expanded || !!lockedOpen || items.length === 1;
  function close() {
    if (lockedOpen || items.length < 2) return;
    setExpanded(false);
    trigger.current?.focus();
  }
  return <section className="mz-action-portal" aria-label={label}
    onKeyDown={event => {
      if (event.key !== "Escape" || event.defaultPrevented || !open || lockedOpen || items.length < 2 ||
          (event.target instanceof Element && event.target.closest("dialog"))) return;
      event.stopPropagation();
      close();
    }}>
    {items.length > 1 && <button ref={trigger} type="button" className="mz-button mz-button--secondary mz-action-portal-trigger"
      aria-expanded={open} aria-controls={id} disabled={!!lockedOpen}
      onClick={() => open ? close() : setExpanded(true)}>
      <MoreHorizontalIcon size={18}/><span>{label}</span><ChevronDownIcon size={16}/>
    </button>}
    <div id={id} className="mz-action-portal-body" hidden={!open}>
      <CommandDock label={label} appearance="portal" items={items} lockedOpen={lockedOpen}/>
    </div>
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
      {option.icon}<span>{option.label}</span><CheckIcon size={16}/>
    </label>)}
  </fieldset>;
}

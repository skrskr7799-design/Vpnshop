import { geometryAttributes, type GeometryFamily, type GeometrySize } from "./geometry/core";
import type { StatusTone } from "./status/core";
import { actionVariant, executionPresentation, type ExecutionState, type ActionVariant, type ActionCluster, type ActionImpact } from "./actions/core";
export type { ActionVariant, ActionCluster, ExecutionState, ExecutionPhase } from "./actions/core";
import { Fragment, createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ComponentPropsWithRef, type ComponentType, type HTMLAttributes,
  type DetailsHTMLAttributes, type InputHTMLAttributes, type KeyboardEvent, type PointerEvent, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { Icon, type IconName } from "./icons";
import { XIcon, ChevronDownIcon, MoreHorizontalIcon, CheckIcon, AlertTriangleIcon, EyeIcon, EyeOffIcon, InfoIcon, RefreshIcon, ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon, CopyIcon, FingerprintIcon, ShieldLockIcon, TicketIcon, CircleCheckIcon, LoadingIcon, SearchIcon, CircleXIcon, InboxIcon, ClockIcon, BanknoteIcon } from "./atelier";
import { LabyrinthBackground } from "./maze";
import "./passkey-login.css";
import "./disclosure-row.css";
import "./list-controls.css";
import "./action-contour.css";
export { Icon, type IconName } from "./icons";
export { FormFeedback } from "./form-feedback";
export { ConversationWorkspace, useCompactConversationWorkspace } from "./conversation-workspace";
export { ActionPortal, CommandDock, SupportStatusSymbol, SupportPrioritySymbol, SupportChoice, type CommandDockItem } from "./command-dock";
export { SecuritySymbol, securityCount, type SecuritySymbolState } from "./security-symbol";
export { PlatformSelector, PlatformIcon, type PlatformChoice } from "./platform-selector";
export { LabyrinthBackground, SubscriptionChronograph } from "./maze";

export { BrandMark, BrandOpening, playEntry } from "./brand";

type Tone = "neutral" | "success" | "warning" | "danger" | "info" | "accent";
function isSemanticAction(kind: ActionVariant) { return kind === "attention" || kind === "danger"; }
export function buttonClass(kind: ActionVariant = "primary", block = false, compact = false) {
  return ["mz-button", "mz-button--" + kind, block && "mz-button--block", !compact && isSemanticAction(kind) && "mz-action-contour"].filter(Boolean).join(" ");
}
export function Button({ variant = "primary", compact = false, block, loading, disabled, type = "button", className = "", children, ...props }:
  ComponentPropsWithRef<"button"> & { variant?: ActionVariant; compact?: boolean; block?: boolean; loading?: boolean }) {
  return <button {...props} type={type} className={buttonClass(variant, block, compact) + " " + className}
    disabled={disabled || loading} aria-busy={loading || undefined}>
    {loading && <span className="mz-spinner" aria-hidden="true" />}{children}
  </button>;
}
/** Shared icon-only alternate sign-in action. The caller owns capability and authentication. */
export function PasskeyLoginButton({ disabled, loading, onClick, recent = false }: { disabled?: boolean; loading?: boolean; onClick: () => void; recent?: boolean }) {
  return <Button type="button" variant="secondary" className="mz-passkey-login" aria-label="Войти с ключом доступа"
    data-last-method={recent || undefined} aria-description={recent ? "Последний вход" : undefined}
    title={"Войти с ключом доступа" + (recent ? " · Последний вход" : "")}
    disabled={disabled} loading={loading} onClick={onClick}>
    {!loading && <FingerprintIcon size={26}/>}
  </Button>;
}
/** Opt-in ordinary secondary morph; callers own exact evidence and the lifetime of completion.
 * Native submit/loading behavior and the reserved outer slot stay unchanged. */
export function LivingActionButton({ label, workingLabel = "Выполняем…", working = false, className = "", icon, morph = false, completion, verifiedLabel = "Готово", ...props }:
  Omit<ComponentPropsWithRef<"button">, "children" | "aria-label"> & { label: string; workingLabel?: string; working?: boolean; variant?: ActionVariant; block?: boolean; icon?: IconName | ComponentType<{ size?: number }>; morph?: boolean; completion?: ExecutionState; verifiedLabel?: string }) {
  const morphEnabled = morph && props.variant === "secondary";
  const verified = morphEnabled && !working && completion?.phase === "verified" && completion.refresh !== "failed";
  const visible = working ? workingLabel : verified ? verifiedLabel : label;
  const glyph = verified ? CheckIcon : icon ?? (isSemanticAction(props.variant ?? "primary") ? AlertTriangleIcon : undefined);
  return <Button {...props} className={"mz-living-action " + className} loading={working} disabled={props.disabled || verified} aria-label={visible}
    data-morph={morphEnabled || undefined} data-execution-phase={working?"working":verified?"verified":"ready"} data-ready-label={label} data-working-label={workingLabel}>
    {morphEnabled && <span className="mz-living-action-surface" aria-hidden="true"/>}
    {glyph && !working && <span className="mz-living-action-icon" aria-hidden="true"><ActionGlyph icon={glyph} size={verified?20:16}/></span>}
    <span className="mz-living-action-label">{visible}</span>
  </Button>;
}
/** Noninteractive state presentation. Recovery controls and their eligibility stay with the caller. */
export function LivingActionStatus({ state, appearance = "edge" }: { state: ExecutionState; appearance?: "bare" | "edge" }) {
  const presentation=executionPresentation(state);
  // The established phase, not merely its color, selects the reviewed glyph.
  const glyph = state.phase === "verified" ? CircleCheckIcon : state.phase === "working" ? LoadingIcon :
    state.phase === "unknown" ? SearchIcon : state.phase === "rejected" ? CircleXIcon :
    state.phase === "conflict" ? RefreshIcon : undefined;
  return <div className="mz-living-action-status" data-execution-phase={state.phase}>
    <QuietSignal tone={presentation.tone} icon={glyph} appearance={appearance} title={presentation.title} announce="status">{presentation.description}</QuietSignal>
    {presentation.refreshWarning && <QuietSignal tone={presentation.refreshWarning.tone} appearance={appearance} title={presentation.refreshWarning.title} announce="status">
      {presentation.refreshWarning.description}
    </QuietSignal>}
  </div>;
}
export function IconButton({ icon: Glyph, label, variant = "quiet", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName | ComponentType<{ size?: number }>; label: string; variant?: ActionVariant }) {
  return <Button variant={variant} {...props} compact className={"mz-icon-button " + (props.className ?? "")} aria-label={label}>{typeof Glyph==="string"?<Icon name={Glyph} />:<Glyph size={20} />}</Button>;
}
/** Native disclosure preserves keyboard, toggle and expanded state semantics. */
function ActionGlyph({ icon: Glyph, size }: { icon: IconName | ComponentType<{ size?: number }>; size: number }) {
  return typeof Glyph === "string" ? <Icon name={Glyph} size={size} /> : <Glyph size={size} />;
}
export function Disclosure({ label, icon, variant = "info", danger = false, description, lockedOpen = false, priority, impact, iconOnly = false, triggerLabel, className = "", children, onToggle, summaryContent, ...props }:
  DetailsHTMLAttributes<HTMLDetailsElement> & { label: string; icon?: IconName | ComponentType<{ size?: number }>; variant?: "info" | "action" | "menu" | "compact" | "group" | "row"; summaryContent?: ReactNode; danger?: boolean; description?: string; lockedOpen?: boolean; priority?: "primary" | "secondary"; impact?: ActionImpact; iconOnly?: boolean; triggerLabel?: string }) {
  const menuRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (variant !== "menu" || lockedOpen) return;
    const dismissOutside = (event: Event) => {
      const node = menuRef.current;
      if (node?.open && event.target instanceof Node && !node.contains(event.target) && !document.querySelector("dialog[open]")) node.open = false;
    };
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("focusin", dismissOutside);
    };
  }, [variant, lockedOpen]);
  const compactIcon = variant === "action" && iconOnly && Boolean(icon);
  const actionAppearance = variant === "action" ? actionVariant(priority ?? "secondary", danger ? "critical" : impact) : undefined;
  const contour = !compactIcon && actionAppearance !== undefined && isSemanticAction(actionAppearance);
  const glyph = icon ?? (contour ? AlertTriangleIcon : undefined);
  return <details {...props} ref={variant === "menu" ? menuRef : undefined} onKeyDown={event => {
    props.onKeyDown?.(event);
    if (variant !== "menu" || lockedOpen || event.defaultPrevented || event.key !== "Escape" || !event.currentTarget.open ||
        (event.target instanceof Element && event.target.closest("dialog[open]"))) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.open = false;
    event.currentTarget.querySelector<HTMLElement>("summary")?.focus({ preventScroll: true });
  }} className={`mz-disclosure mz-disclosure--${variant} ${contour ? "mz-action-contour " : ""}${className}`} data-danger={danger || actionAppearance === "danger" || undefined}
    data-priority={priority} data-action-variant={actionAppearance} data-icon-only={compactIcon || undefined} data-locked={lockedOpen || undefined} onToggle={event => {
      if (event.target !== event.currentTarget) return;
      if (lockedOpen && !event.currentTarget.open) { event.currentTarget.open = true; return; }
      onToggle?.(event);
    }}>
    <summary className="mz-disclosure-trigger" aria-label={variant === "menu" || compactIcon || (variant === "row" && summaryContent == null) ? label : undefined} title={compactIcon ? label : undefined}
      aria-disabled={lockedOpen || undefined} onClick={event => { if (lockedOpen) event.preventDefault(); }}>
      {variant === "row" && summaryContent != null ? <span className="mz-disclosure-row-content">{summaryContent}</span> : <>
      {(glyph || variant === "menu") && <span className="mz-disclosure-icon">{variant === "menu" && (icon === undefined || icon === "more") ? <MoreHorizontalIcon size={18} /> : <ActionGlyph icon={glyph ?? "more"} size={variant === "group" ? 22 : 18} />}</span>}
      {variant === "group" ? <span className="mz-disclosure-group-copy"><span className="mz-disclosure-label">{label}</span>
        {description && <span className="mz-disclosure-description">{description}</span>}</span>
        : variant !== "menu" && !compactIcon && <span className="mz-disclosure-label">{triggerLabel ?? label}</span>}
      </>}
      {variant !== "menu" && !compactIcon && <span className="mz-disclosure-chevron"><ChevronDownIcon size={16} /></span>}
    </summary>
    <div className="mz-disclosure-reveal"><div className="mz-disclosure-content">{children}</div></div>
  </details>;
}
export function Input({ className = "", ...props }: ComponentPropsWithRef<"input">) {
  return <input {...props} className={"mz-control " + className} />;
}
export function Textarea({ className = "", ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={"mz-control " + className} />;
}
/** Native select remains the form authority. Opt-in customizable picker paint where supported. */
export function Select({ className = "", menu = false, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { menu?: boolean }) {
  return <select {...props} className={menu ? ["mz-control", "mz-select--menu", className].filter(Boolean).join(" ") : "mz-control " + className} />;
}
export type FieldFeedback = { state: "checking" | "confirmed" | "unavailable"; message: string };
type FieldControlProps = { id: string; "aria-describedby"?: string; "aria-invalid"?: true };
/** Presentation only: callers supply evidence; only an explicit error marks the input invalid. */
export function FormField({ label, hint, error, feedback, reserveNote = false, keepHint = false, children }: {
  label: ReactNode; hint?: string; error?: string; feedback?: FieldFeedback; reserveNote?: boolean; keepHint?: boolean;
  children: (props: FieldControlProps) => ReactNode;
}) {
  const id = useId();
  const activeFeedback = error ? undefined : feedback;
  const persistentHint = keepHint && hint;
  const message = error || activeFeedback?.message || (persistentHint ? undefined : hint);
  const hasNote = Boolean(message);
  const description = [persistentHint ? id + "-hint" : undefined, hasNote ? id + "-note" : undefined].filter(Boolean).join(" ");
  return <div className="mz-field" data-field-feedback={activeFeedback?.state} data-field-reserve-note={reserveNote || undefined}><label htmlFor={id}>{label}</label>
    {children({ id, "aria-describedby": description || undefined, "aria-invalid": error ? true : undefined })}
    {persistentHint && <p id={id + "-hint"} className="mz-muted">{hint}</p>}
    {(hasNote || reserveNote) && <p id={id + "-note"} className={error ? "mz-error" : activeFeedback ? "mz-field-note" : "mz-muted"}
      role={error ? "alert" : activeFeedback || reserveNote ? "status" : undefined}>{message}</p>}
  </div>;
}
/** A native input with a permanently reserved, decorative status slot. */
export function LivingInput({ feedbackState, "aria-invalid": invalid, ...props }:
  ComponentPropsWithRef<"input"> & { feedbackState?: FieldFeedback["state"] }) {
  const state = invalid === true || invalid === "true" ? "invalid" : feedbackState;
  return <span className="mz-living-input" data-field-state={state}>
    <Input {...props} aria-invalid={invalid} />
    <span className="mz-living-input-indicator" aria-hidden="true">
      {state === "checking" ? <span className="mz-spinner" /> :
        state === "confirmed" ? <CheckIcon size={18} /> :
        state === "invalid" || state === "unavailable" ? <AlertTriangleIcon size={18} /> : null}
    </span>
  </span>;
}
/** A native input with a short visible unit. The unit is also part of its accessible description. */
export function PrecisionInput({ unit, leadingIcon, "aria-describedby": describedBy, type = "text", ...props }:
  Omit<ComponentPropsWithRef<"input">, "type"> & { unit: string; leadingIcon?: IconName | ComponentType<{ size?: number }>; type?: "text" | "number" }) {
  const unitId = useId();
  return <span className="mz-precision-input" data-leading-icon={leadingIcon ? true : undefined}>
    {leadingIcon && <span className="mz-precision-icon"><ActionGlyph icon={leadingIcon} size={18}/></span>}
    <Input {...props} type={type} aria-describedby={[describedBy, unitId].filter(Boolean).join(" ")} />
    <span className="mz-precision-unit" id={unitId}>{unit}</span>
  </span>;
}
export function PasswordInput({ className = "", ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [visible, setVisible] = useState(false);
  return <span className="mz-password"><Input {...props} className={className} type={visible ? "text" : "password"} />
    <button className="mz-password-toggle" type="button" aria-label={visible ? "Скрыть пароль" : "Показать пароль"}
      onClick={() => setVisible(value => !value)}>{visible ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}</button>
  </span>;
}
type CheckProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "role">;
export function Checkbox({ children, className = "", ...props }: CheckProps) {
  return <label className="mz-check"><input {...props} className={"mz-check-input " + className} type="checkbox" />
    <span className="mz-check-label">{children}</span></label>;
}
/** Native checkbox semantics and form submission, with a dedicated visual track. */
export function Switch({ children, className = "", appearance = "square", ...props }: CheckProps & { appearance?: "square" | "capsule" }) {
  return <label className="mz-check mz-switch" data-switch-appearance={appearance}>
    <span className="mz-check-label">{children}</span>
    <span className="mz-switch-control"><input {...props} className={"mz-check-input " + className} type="checkbox" role="switch" />
      <span className="mz-switch-track" aria-hidden="true" /></span>
  </label>;
}
function CapsuleGlyph({ icon: Glyph, size }: { icon: IconName | ComponentType<{ size?: number }>; size: number }) {
  return typeof Glyph === "string" ? <Icon name={Glyph} size={size} /> : <Glyph size={size} />;
}
type TabItem = { value: string; label: string; icon?: IconName | ComponentType<{ size?: number }>; overflow?: boolean };
export function Tabs({ label, items, value, onChange, children, capsule = false }: { label: string; items: TabItem[];
  value: string; onChange: (value: string) => void; children: ReactNode; capsule?: boolean }) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const previousValue = useRef(value);
  const selected = items.findIndex(item => item.value === value);
  useEffect(() => {
    const node = panel.current;
    if (!node || previousValue.current === value) return;
    previousValue.current = value;
    // Restart only on a real selection change, not a polling render. Keep the panel
    // mounted so inputs, focus and local component state are not reset by motion.
    node.removeAttribute("data-mz-section-enter");
    let next = 0;
    const first = requestAnimationFrame(() => {
      next = requestAnimationFrame(() => node.setAttribute("data-mz-section-enter", ""));
    });
    return () => { cancelAnimationFrame(first); cancelAnimationFrame(next); };
  }, [value]);
  useEffect(() => {
    const rail = list.current;
    const tab = rail?.children[selected];
    if (!rail || !tab || rail.scrollWidth <= rail.clientWidth) return;
    const viewport = rail.getBoundingClientRect();
    const rect = tab.getBoundingClientRect();
    if (rect.left < viewport.left) rail.scrollLeft -= viewport.left - rect.left + 6;
    else if (rect.right > viewport.right) rail.scrollLeft += rect.right - viewport.right + 6;
  }, [selected]);
  function handleKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 :
      event.key === "ArrowRight" ? (index + 1) % items.length : event.key === "ArrowLeft" ? (index + items.length - 1) % items.length : null;
    if (next === null) return;
    event.preventDefault();
    onChange(items[next]!.value);
    document.getElementById(id + "-" + next)?.focus();
  }
  return <><div role="tablist" aria-label={label} className={"mz-tabs" + (capsule ? " mz-tabs--desktop" : "")} ref={list}>{items.map((item, index) =>
    <button className="mz-tab" key={item.value} role="tab" type="button" aria-selected={index === selected} tabIndex={index === selected ? 0 : -1}
      id={id + "-" + index} aria-controls={id + "-panel"} onClick={() => onChange(item.value)}
      onKeyDown={event => handleKey(event, index)}>{item.label}</button>)}</div>
    {capsule && <SectionCapsule label={label} items={items} value={value} onChange={onChange} panelId={id + "-panel"} />}
    <div ref={panel} role="tabpanel" id={id + "-panel"} aria-labelledby={id + "-" + selected} tabIndex={0}>{children}</div></>;
}

/** Responsive section navigation: native buttons and modal overflow, one shared content panel. */
export function SectionCapsule({ label, items, value, onChange, panelId }: {
  label: string; items: TabItem[]; value: string; onChange: (value: string) => void; panelId: string;
}) {
  const [open, setOpen] = useState(false);
  const primary = items.filter(item => !item.overflow);
  const more = items.filter(item => item.overflow);
  const selected = items.find(item => item.value === value);
  const overflowSelected = more.some(item => item.value === value);
  const active = overflowSelected ? primary.length : primary.findIndex(item => item.value === value);
  const count = primary.length + Number(more.length > 0);
  const gesture = useRef<{ id: number; x: number; y: number; dragging: boolean; value: string } | null>(null);
  const suppressClick = useRef(false);
  const [preview, setPreview] = useState<number | null>(null);
  function cancelGesture() {
    gesture.current = null;
    setPreview(null);
  }
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 821px)");
    const close = () => { if (desktop.matches) { setOpen(false); cancelGesture(); } };
    desktop.addEventListener("change", close);
    return () => desktop.removeEventListener("change", close);
  }, []);
  useEffect(() => { cancelGesture(); }, [value, count, open]);
  // Continuous visual position, clamped to primary sections. Only a release
  // inside a primary button commits a new section; More is an explicit tap.
  function positionAt(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const slot = (rect.width - 8) / count;
    const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
    const offset = rtl ? rect.right - event.clientX : event.clientX - rect.left;
    return Math.min(primary.length - 1, Math.max(0, (offset - 4) / slot - .5));
  }
  function beginGesture(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    suppressClick.current = false;
    if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
    if (open || primary.length < 2 || active < 0 || !(event.target instanceof Element) ||
        !event.target.closest("button[aria-pressed]")) return;
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false, value };
  }
  function moveGesture(event: PointerEvent<HTMLDivElement>) {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId) return;
    if (drag.value !== value) { cancelGesture(); return; }
    if (!drag.dragging) {
      const dx = Math.abs(event.clientX - drag.x), dy = Math.abs(event.clientY - drag.y);
      if (dy >= 8 && dy >= dx) { cancelGesture(); return; }
      if (dx < 8 || dx <= dy) return;
      drag.dragging = true;
      suppressClick.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    setPreview(positionAt(event));
  }
  function endGesture(event: PointerEvent<HTMLDivElement>) {
    const drag = gesture.current;
    if (!drag || drag.id !== event.pointerId) return;
    cancelGesture();
    if (!drag.dragging || drag.value !== value) return;
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest("button[aria-pressed]");
    const buttons = [...event.currentTarget.querySelectorAll("button[aria-pressed]")];
    const item = hit && event.currentTarget.contains(hit) ? primary[buttons.indexOf(hit as HTMLButtonElement)] : undefined;
    if (item && item.value !== value) onChange(item.value);
  }
  const position = preview ?? active;
  return <div className="mz-section-capsule">
    <div role="group" aria-label={label} className="mz-section-capsule-rail"
      data-dragging={preview !== null || undefined}
      onPointerDown={beginGesture} onPointerMove={moveGesture} onPointerUp={endGesture}
      onPointerCancel={cancelGesture} onLostPointerCapture={event => {
        // A touch initially has implicit capture on its button. Transferring
        // capture to the rail emits a bubbling loss on that child, not on us.
        if (event.target === event.currentTarget && gesture.current?.id === event.pointerId) cancelGesture();
      }}
      onClickCapture={event => {
        if (suppressClick.current && event.detail > 0) {
          suppressClick.current = false;
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      style={{ gridTemplateColumns: "repeat(" + count + ", minmax(44px, 1fr))" }}>
      {position >= 0 && <span className="mz-section-capsule-indicator" aria-hidden="true"
        style={{ width: "calc((100% - 8px) / " + count + ")", insetInlineStart: "calc(4px + (100% - 8px) * " + position + " / " + count + ")" }} />}
      {primary.map((item, index) => <button className="mz-section-capsule-button" type="button" key={item.value} aria-label={item.label}
        data-preview={preview !== null && Math.round(preview) === index || undefined}
        aria-controls={panelId} aria-pressed={value === item.value} onClick={() => onChange(item.value)}>
        <CapsuleGlyph icon={item.icon ?? "grid"} size={21} /><span className="mz-section-capsule-sr">{item.label}</span>
      </button>)}
      {more.length > 0 && <button className="mz-section-capsule-button" type="button" aria-label="Другие разделы" aria-haspopup="dialog" aria-expanded={open}
        data-current={overflowSelected || undefined} onClick={() => setOpen(true)}>
        <CapsuleGlyph icon={overflowSelected ? selected?.icon ?? MoreHorizontalIcon : MoreHorizontalIcon} size={21} /><span className="mz-section-capsule-sr">Другие разделы</span>
      </button>}
    </div>
    <div className="mz-section-capsule-caption" aria-live="polite"><span key={value}>{selected?.label}</span></div>
    {more.length > 0 && <BottomSheet open={open} title="Другие разделы" onClose={() => setOpen(false)} dismissOnBackdrop className="mz-section-capsule-sheet">
      <div className="mz-section-capsule-options">{more.map(item => <button className="mz-section-capsule-option" type="button" key={item.value}
        aria-pressed={value === item.value} onClick={() => { onChange(item.value); setOpen(false); }}>
        <CapsuleGlyph icon={item.icon ?? "grid"} size={20} /><span>{item.label}</span>
        {value === item.value && <CheckIcon size={18} />}
      </button>)}</div>
    </BottomSheet>}
  </div>;
}
export function statusTone(status: string): Tone {
  if (["ACTIVE", "READY", "FRESH", "CONFIRMED", "SUCCEEDED", "CAPTURE_RECORDED", "ALLOCATED", "RESOLVED", "FULFILLED"].includes(status)) return "success";
  if (["HELD", "HOLD", "FAILED", "UNAVAILABLE", "BLOCKED"].includes(status)) return "danger";
  if (["UNKNOWN", "STALE", "NEEDS_REVIEW", "REVIEW", "LEGACY_REVIEW", "LATE_CAPTURE", "VERIFY_PENDING", "RETRY_WAIT", "INVESTIGATING"].includes(status)) return "warning";
  if (["OPEN", "WAITING", "PROCESSING", "PENDING", "AWAITING_CUSTOMER", "RUNNING", "SCHEDULED", "WAITING_EXTERNAL"].includes(status)) return "info";
  return "neutral";
}
type StatusAppearance = "signal" | "capsule";
export function Badge({ tone = "neutral", appearance = "capsule", children }: {
  tone?: Tone; appearance?: StatusAppearance; children: ReactNode;
}) {
  return <span className="mz-badge" data-tone={tone} data-appearance={appearance}>{children}</span>;
}
/** Signal for dense lists; opt into a soft capsule for prominent card states. */
export function StatusIndicator({ status, tone = statusTone(status), appearance = "signal", children }: {
  status: string; tone?: Tone; appearance?: StatusAppearance; children: ReactNode;
}) {
  return <Badge tone={tone} appearance={appearance}><span className="mz-status-dot" aria-hidden="true" /><span className="mz-status-label">{children}</span></Badge>;
}
export function Card({ className = "", geometry = "rounded", geometrySize = "card", ...props }: HTMLAttributes<HTMLElement> & { geometry?: GeometryFamily; geometrySize?: GeometrySize }) {
  return <section {...props} {...geometryAttributes(geometry, geometrySize)} className={"mz-card " + className} />;
}
export function MetricCard({ label, value, icon, children, compact = false }: { label: string; value: ReactNode; icon?: IconName | ComponentType<{ size?: number }>; children?: ReactNode; compact?: boolean }) {
  return <Card className={"mz-metric" + (compact ? " mz-metric--compact" : "")}>{icon && <span className="mz-metric-icon"><ActionGlyph icon={icon} size={20}/></span>}
    <div className="mz-metric-body"><h2>{label}</h2><div className="mz-metric-value">{value}</div>{children}</div></Card>;
}
/** Observation freshness is distinct from whether an integration is configured. */
export function ObservationStatus({ state, disabled = false, observedAt, timeLabel, children }: {
  state: string; disabled?: boolean; observedAt?: string | null; timeLabel?: ReactNode; children?: ReactNode;
}) {
  const label = disabled ? "Интеграция отключена" : state === "FRESH" ? "Актуально" : state === "STALE" ? "Данные устарели" :
    state === "UNAVAILABLE" ? "Источник недоступен" : "Состояние неизвестно";
  const tone: Tone = disabled ? "neutral" : state === "FRESH" ? "success" : state === "STALE" ? "warning" :
    state === "UNAVAILABLE" ? "danger" : "neutral";
  return <div className="mz-observation" data-observation={disabled ? "disabled" : state}>
    <StatusIndicator status={state} tone={tone}>{label}</StatusIndicator>
    {observedAt && <time dateTime={observedAt} className="mz-observation-time">Проверено {timeLabel ?? observedAt}</time>}
    {children && <div className="mz-observation-detail">{children}</div>}
  </div>;
}
export function SignatureScene({ brand, children, mainId, className }: { brand: ReactNode; children: ReactNode; mainId?: string; className?: string }) {
  return <div className={className ? `mz-signature-scene ${className}` : "mz-signature-scene"}>
    <LabyrinthBackground scene="login" />
    {mainId && <a className="mz-skip" href={`#${mainId}`}>Перейти к форме</a>}
    <div className="mz-signature-brand">{brand}</div>
    <main id={mainId} className="mz-signature-panel" {...geometryAttributes("cipher-quad", "panel")} tabIndex={mainId ? -1 : undefined}>
      {children}
    </main>
  </div>;
}
/** Hide fixed navigation when a focused editor is covered by a software keyboard. */
export function useMobileKeyboard() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    let frame = 0;
    const update = () => {
      const active = document.activeElement;
      const editing = active instanceof HTMLElement && active.matches(
        "textarea, input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=hidden]):not([type=range]):not([type=file]), [contenteditable=true]"
      );
      document.documentElement.toggleAttribute("data-mzt-keyboard",
        editing && Math.abs(viewport.scale - 1) < .02 && window.innerHeight - viewport.height > 130);
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(update); };
    viewport.addEventListener("resize", schedule);
    window.addEventListener("resize", schedule);
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", schedule);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", schedule);
      document.documentElement.removeAttribute("data-mzt-keyboard");
    };
  }, []);
}
export function MobileNavigation({ label, expanded, onMore, children }: {
  label: string; expanded?: boolean; onMore?: () => void; children: ReactNode;
}) {
  useMobileKeyboard();
  const rail = useRef<HTMLElement>(null);
  useEffect(() => {
    const node = rail.current;
    if (!node) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const active = node.querySelector<HTMLElement>(':scope > [aria-expanded="true"]')
        ?? node.querySelector<HTMLElement>(':scope > a[aria-current="page"]');
      if (!active || !node.clientWidth) {
        node.removeAttribute("data-motion-ready");
        return;
      }
      // Offset geometry is unaffected by the icon press animation.
      node.style.setProperty("--mz-nav-x", active.offsetLeft + "px");
      node.style.setProperty("--mz-nav-y", active.offsetTop + "px");
      node.style.setProperty("--mz-nav-width", active.offsetWidth + "px");
      node.style.setProperty("--mz-nav-height", active.offsetHeight + "px");
      node.setAttribute("data-motion-ready", "true");
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure); };
    const resize = new ResizeObserver(schedule);
    const observeItems = () => {
      resize.disconnect();
      resize.observe(node);
      for (const child of node.children) resize.observe(child);
    };
    const mutations = new MutationObserver(records => {
      if (records.some(record => record.type === "childList")) observeItems();
      schedule();
    });
    observeItems();
    mutations.observe(node, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-current", "aria-expanded"] });
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
    };
  }, []);
  return <nav ref={rail} className="mz-mobile-nav" aria-label={label}>{children}
    {onMore && <button className="mz-mobile-nav-more" type="button" aria-expanded={expanded} onClick={onMore}><Icon name="more" size={19} />Ещё</button>}
  </nav>;
}
type DialogProps = { open: boolean; title: string; onClose: () => void; children: ReactNode; busy?: boolean; className?: string; dismissOnBackdrop?: boolean; focusTitle?: boolean; geometry?: GeometryFamily; headerIcon?: IconName | ComponentType<{ size?: number }>; headerContext?: ReactNode };
export function Dialog({ open, title, onClose, children, busy, className = "", dismissOnBackdrop = false, focusTitle = false, geometry = "rounded", headerIcon, headerContext }: DialogProps) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const outsideStart = useRef(false);
  useEffect(() => {
    const node = ref.current;
    if (!open || !node) return;
    const previous = document.activeElement;
    node.showModal();
    if (focusTitle) node.querySelector<HTMLElement>(".mz-dialog-header h2")?.focus({ preventScroll: true });
    return () => {
      if (node.open) node.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open, focusTitle]);
  return <dialog ref={ref} {...geometryAttributes(geometry, "dialog")} className={"mz-dialog " + className} aria-labelledby={id} aria-busy={busy || undefined}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
    onKeyDown={event => {
      // Keep the native modal and the caller's controlled state in sync on
      // Escape. Native cancel remains the fallback for platform close requests.
      if (event.key !== "Escape" || event.defaultPrevented || !event.currentTarget.open ||
          (event.target instanceof Element && event.target.closest("dialog") !== event.currentTarget)) return;
      event.preventDefault();
      event.stopPropagation();
      if (!busy) onClose();
    }}
    onPointerDown={event => {
      const bounds = event.currentTarget.getBoundingClientRect();
      outsideStart.current = dismissOnBackdrop && event.target === event.currentTarget &&
        (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom);
    }}
    onPointerCancel={() => { outsideStart.current = false; }}
    onClick={event => {
      const bounds = event.currentTarget.getBoundingClientRect();
      const outsideEnd = event.target === event.currentTarget &&
        (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom);
      if (dismissOnBackdrop && outsideStart.current && outsideEnd && !busy) onClose();
      outsideStart.current = false;
    }}>
    {open && <div className="mz-dialog-body"><header className="mz-dialog-header">{headerIcon || headerContext ? <div className="mz-confirmation-heading">
      {headerIcon && <span className="mz-confirmation-icon"><ActionGlyph icon={headerIcon} size={22}/></span>}
      <div className="mz-confirmation-heading-copy"><h2 id={id} tabIndex={focusTitle ? -1 : undefined}>{title}</h2>
        {headerContext && <div className="mz-confirmation-context">{headerContext}</div>}</div>
      </div> : <h2 id={id} tabIndex={focusTitle ? -1 : undefined}>{title}</h2>}
      <IconButton icon={XIcon} label="Закрыть" disabled={busy} onClick={onClose} /></header>{children}</div>}
  </dialog>;
}
/** Responsive ordinary sheet; native modal lifecycle, busy and dismissal policy are still Dialog's. */
export function BottomSheet({ className = "", ...props }: Omit<DialogProps, "geometry">) {
  return <Dialog {...props} geometry="rounded" className={["mz-bottom-sheet", className].filter(Boolean).join(" ")} />;
}
export function DialogActions({ children }: { children: ReactNode }) {
  return <div className="mz-actions mz-dialog-actions">{children}</div>;
}
type ConfirmationControls = { confirmLabel: string; onConfirm: () => void; busy?: boolean; impact?: ActionImpact; cancelLabel?: string; confirmDisabled?: boolean };
function ConfirmationActions({ confirmLabel, onConfirm, busy, impact = "critical", cancelLabel = "Отмена", onClose, confirmDisabled }: ConfirmationControls & { onClose: () => void }) {
  return <DialogActions>
    <Button variant="secondary" disabled={busy} onClick={onClose}>{cancelLabel}</Button>
    <LivingActionButton variant={actionVariant("primary", impact)} disabled={confirmDisabled} working={busy} onClick={onConfirm} label={confirmLabel}/>
  </DialogActions>;
}
/** Appearance is independent of the operation's authorization and execution policy. */
export function ConfirmDialog({ confirmLabel, onConfirm, busy, impact = "critical", appearance = "legacy", cancelLabel, confirmDisabled, ...props }:
  DialogProps & ConfirmationControls & { appearance?: "legacy" | "quiet" | "cipher" }) {
  return <Dialog geometry={appearance === "quiet" ? "rounded" : "cipher-duo"} focusTitle={appearance !== "legacy"}
    {...props} className={[props.className, appearance !== "legacy" && "mz-confirmation mz-confirmation--" + appearance,
      appearance !== "legacy" && "mz-confirmation--" + impact].filter(Boolean).join(" ")} busy={busy}>
    {props.children}<ConfirmationActions confirmLabel={confirmLabel} onConfirm={onConfirm} busy={busy} impact={impact}
      cancelLabel={cancelLabel} confirmDisabled={confirmDisabled} onClose={props.onClose}/>
  </Dialog>;
}
/** Controlled inline presentation. Caller owns the stable target, key, outcome and open lifetime. */
export function ConfirmationBridge({ open, title, icon, context, children, onClose, ...controls }:
  ConfirmationControls & { open: boolean; title: string; icon?: IconName | ComponentType<{ size?: number }>; context?: ReactNode; children: ReactNode; onClose: () => void }) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement;
    heading.current?.focus({ preventScroll: true });
    return () => { if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true }); };
  }, [open]);
  const impact = controls.impact ?? "critical";
  return <section hidden={!open} aria-labelledby={id} aria-busy={controls.busy || undefined}
    className={"mz-confirmation mz-confirmation-bridge mz-confirmation--" + impact}
    onKeyDown={event => {
      if (event.key !== "Escape" || event.defaultPrevented || controls.busy ||
          (event.target instanceof Element && event.target.closest("dialog"))) return;
      event.preventDefault(); event.stopPropagation(); onClose();
    }}>
    <div className="mz-confirmation-heading">
      {icon && <span className="mz-confirmation-icon"><ActionGlyph icon={icon} size={20}/></span>}
      <div className="mz-confirmation-heading-copy"><h3 id={id} ref={heading} tabIndex={-1}>{title}</h3>
        {context && <div className="mz-confirmation-context">{context}</div>}</div>
    </div>
    <div className="mz-confirmation-copy">{children}</div>
    <ConfirmationActions {...controls} onClose={onClose}/>
  </section>;
}
/** A presentation-only group. The existing caller owns the form, credentials and proof. */
export function SecurePanel({ title = "Подтверждение личности", description = "Проверка полномочий", children }: {
  title?: string; description?: string; children: ReactNode;
}) {
  const id=useId(), descriptionId=useId();
  return <section className="mz-secure-panel" aria-labelledby={id} aria-describedby={description ? descriptionId : undefined}>
    <div className="mz-secure-heading">
      <span className="mz-secure-icon"><ShieldLockIcon size={22}/></span>
      <div><h3 id={id}>{title}</h3>{description && <p id={descriptionId}>{description}</p>}</div>
    </div>
    <div className="mz-secure-fields">{children}</div>
  </section>;
}
/** One native dialog, not a second authentication step. Impact is visual only. */
export function SecureConfirmationDialog({ impact = "ordinary", className = "", headerIcon = ShieldLockIcon, headerContext = "Защищённая операция", ...props }:
  DialogProps & { impact?: ActionImpact }) {
  return <Dialog {...props} geometry={props.geometry ?? "cipher-duo"} focusTitle
    headerIcon={headerIcon} headerContext={headerContext}
    className={["mz-confirmation mz-confirmation--cipher mz-secure-confirmation", "mz-confirmation--"+impact, className].filter(Boolean).join(" ")}/>;
}
export type ImpactAppearance = "table" | "delta" | "split" | "flow";
export type ImpactRow = { key: string; label: string; prior: ReactNode; next: ReactNode; state: "changed" | "unchanged" | "unknown"; delta?: string };
/** Pure presentation: values are supplied by the caller, never inferred from UI. */
export function ImpactPreview({ rows, appearance = "table", historical = false }: { rows: readonly ImpactRow[]; appearance?: ImpactAppearance; historical?: boolean }) {
  const table = <table className="command-comparison mz-impact-table" role="table" aria-label="Сравнение версий">
    <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader" className="command-comparison-field">Параметр</th>
      <th scope="col" role="columnheader">{historical ? "До" : "Текущая версия"}</th><th scope="col" role="columnheader">{historical ? "После" : "Новая версия"}</th></tr></thead>
    <tbody role="rowgroup">{rows.map(row=><tr key={row.key} role="row" data-comparison-field={row.key}>
      <th scope="row" role="rowheader">{row.label}</th><td role="cell">{row.prior}</td><td role="cell">{row.next}</td>
    </tr>)}</tbody></table>;
  const differences=rows.filter(row=>row.state!=="unchanged");
  const unchanged=rows.length-differences.length;
  return <section className="mz-impact-preview" data-appearance={appearance} aria-label={historical ? "Зафиксированные изменения" : "Предпросмотр изменений"}>
    {appearance==="table" ? table : appearance==="delta" ? <>
      <div className="mz-impact-list">
        {differences.map(row=><div className="mz-impact-row" data-impact-field={row.key} data-comparison-state={row.state} key={row.key}>
          <div className="mz-impact-row-heading"><strong>{row.label}</strong>{row.delta && <span className="mz-impact-delta">{row.delta}</span>}</div>
          <div className="mz-impact-values"><div><span>{historical ? "До" : "Текущее"}</span><div>{row.prior}</div></div>
            <ArrowRightIcon size={18}/><div><span>{historical ? "После" : "Предлагаемое"}</span><div>{row.next}</div></div></div>
          {row.state==="unknown" && <p className="mz-impact-note">Изменение нельзя точно сравнить.</p>}
        </div>)}
      </div>
      {unchanged>0 && <p className="mz-impact-note">Без изменений: {unchanged}</p>}
      {rows.length>0 && <Disclosure variant="compact" label="Все параметры">{table}</Disclosure>}
    </> : <div className="mz-impact-versions">
      {(["prior","next"] as const).map((side,index)=><Fragment key={side}>
        {index===1 && <span className="mz-impact-flow-arrow"><ArrowRightIcon size={20}/></span>}
        <section className="mz-impact-version" data-side={side}><h3>{side==="prior"?(historical?"До":"Текущая версия"):(historical?"После":"Предлагаемая версия")}</h3>
          <dl>{rows.map(row=><div key={row.key}><dt>{row.label}</dt><dd>{row[side]}</dd></div>)}</dl></section>
      </Fragment>)}
    </div>}
  </section>;
}
export function FinancialImpact({ label, amount, context, children }: { label: string; amount: string | null; context?: ReactNode; children: ReactNode }) {
  return <section className="mz-financial-impact" aria-label={label}>
    <div className="mz-financial-heading"><BanknoteIcon size={22}/><div><h3>{label}</h3>{context && <p>{context}</p>}</div></div>
    <div className="mz-financial-amount">{amount ?? "Сумма не подтверждена"}</div>
    <div className="mz-financial-note">{children}</div>
  </section>;
}

export function Drawer(props: DialogProps) {
  return <Dialog {...props} geometry="rounded" className="mz-drawer" />;
}
/** Mobile-only navigation. Desktop rails remain independent and unchanged. */
export function MobileSidebar({ open, onClose, ...props }: DialogProps) {
  useEffect(() => {
    if (!open) return;
    const desktop = window.matchMedia("(min-width: 820px)");
    const closeOnDesktop = () => { if (desktop.matches) onClose(); };
    closeOnDesktop();
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, [open, onClose]);
  return <Dialog {...props} open={open} onClose={onClose} dismissOnBackdrop focusTitle
    geometry="rounded" className="mz-drawer mz-mobile-sidebar" />;
}
export function Tooltip({ text, children }: { text: string; children: (id: string) => ReactNode }) {
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  function hide() {
    clearTimeout(timer.current);
    if (tip.current?.matches(":popover-open")) tip.current.hidePopover();
  }
  function show() {
    clearTimeout(timer.current);
    const rect = anchor.current?.getBoundingClientRect();
    const popup = tip.current;
    if (!rect || !popup?.showPopover || popup.matches(":popover-open")) return;
    popup.showPopover();
    const width = popup.offsetWidth;
    const left = Math.max(8, Math.min(innerWidth - width - 8, rect.left + (rect.width - width) / 2));
    const below = rect.bottom + 6 + popup.offsetHeight <= innerHeight;
    popup.dataset.placement = below ? "below" : "above";
    popup.style.left = left + "px";
    popup.style.top = Math.max(8, below ? rect.bottom + 6 : rect.top - popup.offsetHeight - 6) + "px";
  }
  useEffect(() => {
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      hide();
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, []);
  return <span className="mz-tooltip" ref={anchor} onPointerEnter={event => {
    if (event.pointerType === "mouse") timer.current = setTimeout(show, 400);
  }} onPointerLeave={event => { if (event.pointerType === "mouse" && !anchor.current?.contains(document.activeElement)) hide(); }}
    onFocus={event => { if (event.target.matches(":focus-visible")) show(); }} onBlur={hide}
    onClick={show} onKeyDown={event => {
      if (event.key === "Escape" && tip.current?.matches(":popover-open")) {
        event.preventDefault();
        event.stopPropagation();
        hide();
      }
    }}>{children(id)}<span ref={tip} popover="auto" role="tooltip" id={id}>{text}</span></span>;
}

export function InfoTip({ label, text }: { label: string; text: string }) {
  return <Tooltip text={text}>{id => <IconButton icon={InfoIcon} label={label} aria-describedby={id} />}</Tooltip>;
}
/** Only the displayed count is keyed: unchanged polling results never restart the entrance. */
export function NotificationCount({ count, className = "" }: { count: number | "!" | undefined; className?: string }) {
  if (count === undefined || (typeof count === "number" && count <= 0)) return null;
  const label = typeof count === "number" && count > 99 ? "99+" : String(count);
  return <span key={label} className={"mz-notification-count " + className} aria-hidden="true">{label}</span>;
}
export type QuietSignalTone = StatusTone | "info";
export function QuietSignal({ tone = "info", appearance = "bare", children, title, className, icon, announce }: {
  tone?: QuietSignalTone; appearance?: "bare" | "edge"; children: ReactNode; title?: ReactNode; className?: string;
  icon?: IconName | ComponentType<{ size?: number }>; announce?: "alert" | "status";
}) {
  const symbol = icon ?? (tone === "success" ? CheckIcon : tone === "danger" || tone === "attention" ? AlertTriangleIcon :
    tone === "waiting" ? ClockIcon : tone === "working" ? LoadingIcon : InfoIcon);
  return <div className={["mz-quiet-signal", className].filter(Boolean).join(" ")} data-tone={tone} data-appearance={appearance}
    role={announce ?? (tone === "danger" ? "alert" : "status")}>
    <ActionGlyph icon={symbol} size={16} />
    <div className="mz-quiet-signal-copy">{title && <strong>{title}</strong>}<div>{children}</div></div>
  </div>;
}
export function Toast({ children, tone = "info" }: { children: ReactNode; tone?: Exclude<QuietSignalTone, "danger"> }) {
  return <QuietSignal tone={tone} className="mz-toast">{children}</QuietSignal>;
}
export function LoadingIndicator({ children = "Загрузка…" }: { children?: ReactNode }) {
  return <span role="status" className="mz-loading"><span className="mz-spinner" aria-hidden="true" />{children}</span>;
}
export function Skeleton() {
  return <div className="mz-skeleton mz-state" {...geometryAttributes()}><LoadingIndicator /></div>;
}
export function EmptyState({ title, children, icon = InboxIcon }: { title: string; children?: ReactNode; icon?: IconName | ComponentType<{ size?: number }> }) {
  return <Card className="mz-empty mz-state"><span className="mz-state-icon"><ActionGlyph icon={icon} size={22}/></span><div className="mz-state-copy"><h2>{title}</h2>{children}</div></Card>;
}
export function ErrorState({ message, retry }: { message: string; retry?: () => unknown }) {
  return <div className="mz-error-state mz-state"><span className="mz-state-icon"><AlertTriangleIcon size={22} /></span><div className="mz-state-copy"><p role="alert">{message}</p>
    {retry && <Button variant="secondary" onClick={() => void retry()}><RefreshIcon size={16} />Обновить</Button>}</div></div>;
}
/** Count describes only the loaded page, never a fabricated global total. */
export function DataListCount({ count, formatCount }: { count: number; formatCount?: (value: number) => string }) {
  return <span className="mz-data-list-count"><strong>{Number.isSafeInteger(count) && count >= 0 ? formatCount ? formatCount(count) : count.toLocaleString("ru-RU") : "—"}</strong> на странице</span>;
}
export function DataListHeader({ title, count, children, formatCount }: { title: string; count: number; children?: ReactNode; formatCount?: (value: number) => string }) {
  return <div className="mz-data-list-header"><h2>{title}</h2><DataListCount count={count} formatCount={formatCount}/>{children}</div>;
}
export function EventLog({ children }: { children: ReactNode }) {
  return <ol className="mz-event-log" aria-label="Журнал действий">{children}</ol>;
}
/** Feedback states describe the known result, not an assumed successful external operation. */
export function Feedback({ tone = "info", children }: { tone?: QuietSignalTone | "warning"; children: ReactNode }) {
  return <QuietSignal tone={tone === "warning" ? "attention" : tone} appearance="edge" className="mz-feedback">{children}</QuietSignal>;
}
export function DataTable({ label, columns, children }: { label: string; columns: { id: string; label: ReactNode }[]; children: ReactNode }) {
  return <div className="mz-table-scroll" role="region" aria-label={label} tabIndex={0}><table>
    <thead><tr>{columns.map(column => <th key={column.id} scope="col">{column.label}</th>)}</tr></thead><tbody>{children}</tbody>
  </table></div>;
}
export function Pagination({ onFirst, onNext }: { onFirst?: () => void; onNext?: () => void }) {
  if (!onFirst && !onNext) return null;
  return <nav aria-label="Страницы результатов" className="mz-actions mz-pagination">
    {onFirst && <Button variant="secondary" onClick={onFirst}><ArrowLeftIcon size={16} />К началу</Button>}
    {onNext && <Button variant="secondary" onClick={onNext}>Следующая страница<ArrowRightIcon size={16} /></Button>}
  </nav>;
}
export function Breadcrumbs({ children }: { children: ReactNode }) {
  return <nav aria-label="Навигационная цепочка" className="mz-breadcrumbs">{children}</nav>;
}
export const PageHeaderAside = createContext<ReactNode>(null);
/** Ticket identity is the page heading; category, current state, update and full subject stay visible. */
export function SupportHeader({ reference, category, subject, updated, status, referenceAction, compact = false, leading, trailing }: {
  reference: string; category: string; subject: string; updated: ReactNode; status: ReactNode; referenceAction?: ReactNode;
  compact?: boolean; leading?: ReactNode; trailing?: ReactNode;
}) {
  const aside = useContext(PageHeaderAside);
  if (compact) return <header className="mz-support-header" data-compact>
    {leading}<div className="mz-support-header-compact-copy">
      <h1 className="mz-support-heading-title" tabIndex={-1}>{subject}</h1>
      <div className="mz-support-header-compact-meta"><span title={reference}>№ {reference.slice(0,8)}</span>{referenceAction}<div className="mz-support-header-status">{status}</div></div>
    </div>{trailing}
  </header>;
  return <header className="mz-support-header">
    <div className="mz-support-header-top">
      <div className="mz-support-header-identity">
        <span className="mz-support-header-icon"><TicketIcon size={22}/></span>
        <div className="mz-support-header-reference">
          <div className="mz-support-header-title-row">
            <h1 className="mz-support-heading-title" tabIndex={-1} title={reference}>Обращение #{reference.slice(0,8)}</h1>
            {referenceAction}
          </div>
          <p className="mz-support-header-category">{category}</p>
        </div>
      </div>
      <div className="mz-support-header-status">{status}{aside}</div>
    </div>
    <p className="mz-support-header-updated">Обновлено: {updated}</p>
    <h2 className="mz-support-header-subject">{subject}</h2>
  </header>;
}
export function PageHeader({ title, eyebrow, description, actions, breakTitleAtSeparators = false }: { title: string; eyebrow?: ReactNode; description?: ReactNode; actions?: ReactNode; breakTitleAtSeparators?: boolean }) {
  const aside = useContext(PageHeaderAside);
  return <header className="mz-page-header"><div className="mz-page-heading">{eyebrow && <p className="mz-page-eyebrow">{eyebrow}</p>}
    <h1 tabIndex={-1}>{breakTitleAtSeparators ? title.split(/([_-])/).map((part, index) => <Fragment key={index}>{part}{(part === "_" || part === "-") && <wbr />}</Fragment>) : title}</h1>{description && <p>{description}</p>}</div>
    {actions && <div className="mz-actions">{actions}</div>}{aside}</header>;
}
export function DetailList({ items, className = "" }: { items: { label: string; value: ReactNode }[]; className?: string }) {
  return <dl className={"mz-detail-list " + className}>{items.map(item =>
    <div key={item.label}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl>;
}
export function Timeline({ children, appearance = "trace" }: { children: ReactNode; appearance?: "trace" | "activity" }) {
  return <ol className="mz-timeline" data-appearance={appearance}>{children}</ol>;
}
/** Bounded native scroll area; follow incoming messages only while near the end. */
export function Conversation({ children, appearance, scroll }: { children: ReactNode; appearance?: "private";
  scroll?: { pageKey: string; latestPage: boolean; lastMessageId?: string; followResize?: boolean } }) {
  const list = useRef<HTMLOListElement>(null);
  const previousPage = useRef<string | undefined>(undefined);
  const following = useRef(true);
  const pageKey = scroll?.pageKey;
  const latestPage = scroll?.latestPage;
  const lastMessageId = scroll?.lastMessageId;
  useEffect(() => {
    const node = list.current;
    if (!node || pageKey === undefined) return;
    const changed = previousPage.current !== pageKey;
    previousPage.current = pageKey;
    if (changed) {
      following.current = Boolean(latestPage);
      node.scrollTop = latestPage ? node.scrollHeight : 0;
    } else if (latestPage && following.current) {
      node.scrollTop = node.scrollHeight;
    }
  }, [pageKey, latestPage, lastMessageId]);
  const followResize = scroll?.followResize;
  useLayoutEffect(() => {
    const node = list.current;
    if (!node || !followResize || !latestPage || typeof ResizeObserver === "undefined") return;
    let height = node.clientHeight;
    const resize = new ResizeObserver(() => {
      if (height === node.clientHeight) return;
      height = node.clientHeight;
      if (following.current) node.scrollTop = node.scrollHeight;
    });
    resize.observe(node);
    return () => resize.disconnect();
  }, [followResize, latestPage, pageKey]);
  return <ol ref={list} className="mz-conversation" data-appearance={appearance} aria-label="Переписка"
    data-scroll={scroll ? true : undefined} tabIndex={scroll ? 0 : undefined}
    onScroll={scroll ? event => {
      const node = event.currentTarget;
      following.current = node.scrollHeight - node.clientHeight - node.scrollTop <= 48;
    } : undefined}>{children}</ol>;
}
/** Single-surface reply control. The caller owns submission, permissions and retries. */
export function MessageComposer({ name, value, onChange, label, hint, sendLabel, pending = false }: {
  name: string; value: string; onChange: (value: string) => void; label: string; hint: string;
  sendLabel: string; pending?: boolean;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const mirror = useRef<HTMLDivElement>(null);
  const hintId = useId();
  useLayoutEffect(() => {
    const node = field.current, measure = mirror.current;
    if (!node || !measure) return;
    const resize = () => {
      const height = Math.min(144, Math.max(44, measure.offsetHeight)) + "px";
      if (node.style.height !== height) node.style.height = height;
    };
    resize();
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(resize);
    observer?.observe(measure);
    window.addEventListener("resize", resize);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, [value]);
  return <div className="mz-message-composer" data-expanded={value.length > 0 || undefined}>
    <span id={hintId} className="mz-visually-hidden">{hint}</span>
    <div className="mz-composer-editor">
      <div ref={mirror} className="mz-composer-measure" aria-hidden="true">{value + "\u200b"}</div>
      <textarea ref={field} className="mz-composer-input" name={name} value={value}
        onChange={event => onChange(event.target.value)} aria-label={label} aria-describedby={hintId}
        placeholder={label + "…"} rows={1} maxLength={2000} required disabled={pending} />
    </div>
    <div className="mz-composer-tools">
      <InfoTip label="Кому будет видно сообщение" text={hint} />
      <Button className="mz-composer-send" type="submit" loading={pending} disabled={!value.trim()}>
        {!pending && <ArrowUpIcon size={21} />}<span className="mz-visually-hidden">{sendLabel}</span>
      </Button>
    </div>
  </div>;
}
export function ConversationDay({ dateTime, label }: { dateTime: string; label: ReactNode }) {
  return <li className="mz-conversation-day"><time dateTime={dateTime}>{label}</time></li>;
}
/** Message bodies remain plain text; the viewer determines the outgoing side. */
export function ConversationMessage({ author, sender, outgoing, dateTime, timeLabel, text }: {
  author: string; sender: string; outgoing: boolean; dateTime?: string; timeLabel: ReactNode; text: string;
}) {
  return <li className="mz-message" data-author={author} data-direction={outgoing ? "outgoing" : "incoming"}>
    <div className="mz-message-meta"><strong>{sender}</strong><time dateTime={dateTime}>{timeLabel}</time></div>
    <p className="mz-message-text">{text}</p></li>;
}
export function ActionRail({ label, children, appearance = "individual", layout }: { label: string; children: ReactNode; appearance?: ActionCluster; layout?: "disclosures" | "selection" }) {
  return <div role="group" aria-label={label} className="mz-action-rail" data-appearance={appearance} data-layout={layout}>{children}</div>;
}
/** Mutually exclusive list filters, not navigation tabs or command actions. */
export function FilterSwitch({ label, items, value, onChange }: {
  label: string; items: readonly { value: string; label: string; count?: string }[]; value: string; onChange: (value: string) => void;
}) {
  return <ActionRail label={label} appearance="unified" layout="selection">
    {items.map(item => <Button key={item.value} variant="quiet" aria-pressed={value === item.value} onClick={() => { if (value !== item.value) onChange(item.value); }}>
      {item.label}{item.count !== undefined && <span className="mz-data-list-count"> · {item.count}</span>}
    </Button>)}
  </ActionRail>;
}
export function CodeDisplay({ children }: { children: ReactNode }) {
  return <code className="mz-code">{children}</code>;
}
export function CopyField({ label, value }: { label: string; value: string }) {
  const [feedback, setFeedback] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback("Скопировано.");
    } catch {
      setFeedback("Выделите значение и скопируйте вручную.");
    }
  }
  return <div className="mz-copy"><FormField label={label}>{props => <Input {...props} readOnly value={value} />}</FormField>
    <Button variant="secondary" onClick={() => void copy()}>
      <CopyIcon size={16} />Копировать
    </Button>{feedback && <Toast>{feedback}</Toast>}</div>;
}

export type PasskeySummary = { id: string; label: string; createdAt: string; lastUsedAt: string | null };

export const passkeysSupported = () => window.isSecureContext && typeof window.PublicKeyCredential === "function";

export function PasskeyList({ items, onRename, onRemove, formatTime }: {
  items: PasskeySummary[]; onRename: (key: PasskeySummary) => void; onRemove: (key: PasskeySummary) => void;
  formatTime?: (value: string) => string;
}) {
  const time = (value: string) => <time dateTime={value}>{formatTime ? formatTime(value) : Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString("ru-RU") : "—"}</time>;
  if (!items.length) return <p className="mz-muted">Ключей доступа пока нет.</p>;
  return <ul className="mz-passkey-list">{items.map(key =>
    <li key={key.id}>
      <div className="mz-passkey-details">
        <strong><FingerprintIcon size={16} /> {key.label}</strong>
        <span className="mz-muted">Добавлен {time(key.createdAt)}</span>
        <span className="mz-muted">Последнее использование {key.lastUsedAt ? time(key.lastUsedAt) : "—"}</span>
      </div>
      <div className="mz-actions">
        <Button variant="quiet" onClick={() => onRename(key)}>Переименовать</Button>
        <Button variant="quiet" onClick={() => onRemove(key)}>Отозвать</Button>
      </div>
    </li>)}</ul>;
}

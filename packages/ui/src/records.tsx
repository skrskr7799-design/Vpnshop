import { useState, type ReactNode, type ComponentType } from "react";
import { Disclosure, IconButton, CodeDisplay } from "./index";
import { Icon, type IconName } from "./icons";
import { CopyIcon, SmartphoneIcon, LaptopIcon, MonitorIcon, SessionIcon } from "./atelier";
import { geometryAttributes } from "./geometry/core";
import { Status } from "./status/Status";
import { deviceObservationStatus } from "./status/registry/access";
import type { StatusCode } from "./status/core";

/** Presentation only: callers decide what identity/contact/status may be disclosed. */
export function identityInitial(name: string | null | undefined): string {
  const first = Array.from(name?.trim() ?? "")[0];
  return first ? Array.from(first.toLocaleUpperCase("ru-RU"))[0] ?? "—" : "—";
}

export function Identity({ name, contact, role, status, reference, label, action, heading, missingName = "Имя не указано", appearance = "compact", embedded = false, className = "" }: {
  name: string | null | undefined; contact?: ReactNode; role?: ReactNode; status?: ReactNode; reference?: ReactNode;
  label?: string; action?: ReactNode; heading?: ReactNode; missingName?: string; appearance?: "compact" | "signature"; embedded?: boolean; className?: string;
}) {
  const signature = appearance === "signature";
  const geometry = signature && !embedded ? geometryAttributes("cipher-duo", "card") : {};
  return <div className={["mz-record-identity", className].filter(Boolean).join(" ")} data-appearance={appearance} data-embedded={embedded || undefined} data-has-action={action != null || undefined} {...geometry}>
    <span className="mz-record-avatar" aria-hidden="true">{identityInitial(name)}</span>
    <div className="mz-record-identity-body">
      {label && <span className="mz-muted mz-record-secondary">{label}</span>}
      {heading ?? <strong>{name?.trim() ? name : missingName}</strong>}
      {contact != null && <span className="mz-record-secondary">{contact}</span>}
      {role != null && <span className="mz-record-role">{role}</span>}
    </div>
    {action != null && <div className="mz-record-identity-action">{action}</div>}
    {(reference != null || status != null) && <div className="mz-record-identity-footer">
      {reference != null && <div>{reference}</div>}{status != null && <div>{status}</div>}
    </div>}
  </div>;
}

/** A prefix is a visual reference, never a unique identifier or lookup key. */
export function shortReference(value: string): string {
  return Array.from(value).slice(0, 8).join("");
}
function ReferenceValue({ value, label, compact, copy, showLabel }: {
  value: string; label: string; compact: boolean; copy: boolean; showLabel: boolean;
}) {
  const [feedback, setFeedback] = useState("");
  return <div className="mz-record-reference">
    {showLabel && <span className="mz-record-reference-label">{label}</span>}
    <div className="mz-record-reference-line">
      <span title={value}><CodeDisplay>{compact ? shortReference(value) : value}</CodeDisplay></span>
      {copy && <IconButton icon={CopyIcon} label={"Копировать " + label.toLocaleLowerCase("ru-RU")} title="Копировать полный идентификатор" onClick={() => {
        void (async () => {
          try { await navigator.clipboard.writeText(value); setFeedback("Скопировано"); }
          catch { setFeedback("Не удалось скопировать. Скопируйте полный идентификатор вручную."); }
        })();
      }} />}
    </div>
    {compact && shortReference(value) !== value && <Disclosure variant="compact" label="Полный ID"><CodeDisplay>{value}</CodeDisplay></Disclosure>}
    {feedback && <span role="status" className="mz-record-secondary">{feedback}</span>}
  </div>;
}
export function RecordReference({ value, label = "Идентификатор", compact = false, copy = false, showLabel = true }: {
  value: string | null | undefined; label?: string; compact?: boolean; copy?: boolean; showLabel?: boolean;
}) {
  return value ? <ReferenceValue key={value} value={value} label={label} compact={compact} copy={copy} showLabel={showLabel} /> :
    <div className="mz-record-reference">{showLabel && <span className="mz-record-reference-label">{label}</span>}<span>—</span></div>;
}

/** Shared platform glyph selection; no inference of connectivity or actual model. */
export function deviceRecordIcon(platform: string | null | undefined): IconName | ComponentType<{ size?: number }> {
  if (/tv/i.test(platform ?? "")) return "tv";
  if (/ios|android/i.test(platform ?? "")) return SmartphoneIcon;
  if (/mac|windows/i.test(platform ?? "")) return LaptopIcon;
  return MonitorIcon;
}

/** Device record is not an access controller. Only the caller may supply an action or registration state. */
export function DeviceRecord({ name, icon: Glyph, platform, registered, updated, status, action }: {
  name: string; icon: IconName | ComponentType<{ size?: number }>; platform?: string | null; registered: ReactNode;
  updated?: ReactNode; status?: StatusCode<typeof deviceObservationStatus>; action?: ReactNode;
}) {
  return <div className="mz-device-record" data-has-action={action != null || undefined} {...geometryAttributes("cipher-duo", "card")}>
    <span className="mz-device-record-icon">{typeof Glyph === "string" ? <Icon name={Glyph} size={24}/> : <Glyph size={24}/>}</span>
    <div className="mz-device-record-content">
      <strong>{name}</strong>
      {platform && <span className="mz-record-secondary">{platform}</span>}
      <span className="mz-record-secondary">Добавлено {registered}</span>
      {updated != null && <span className="mz-record-secondary">Обновлено {updated}</span>}
      {status != null && <span className="mz-device-record-status"><Status registry={deviceObservationStatus} value={status} mode="compact"/></span>}
    </div>
    {action != null && <div className="mz-device-record-action">{action}</div>}
  </div>;
}

export type RecordDensity = "compact" | "balanced" | "detailed";

/** The four approved zones. Domain labels, status, amounts, links and details
 * are supplied by the caller. Density changes spacing, not data visibility. */
export function RecordCard({ reference, status, title, icon, meta, body, value, action, details, detailsLabel, detailsIcon, density = "balanced" }: {
  reference: ReactNode; status?: ReactNode; title: ReactNode; icon?: IconName | ComponentType<{ size?: number }>;
  meta?: ReactNode; body?: ReactNode; value?: ReactNode; action?: ReactNode; details?: ReactNode; density?: RecordDensity;
  /** Optional native disclosure for supplementary facts only. No change to legacy details. */
  detailsLabel?: string; detailsIcon?: IconName | ComponentType<{ size?: number }>;
}) {
  return <div className="mz-record-card" data-density={density} {...geometryAttributes("rounded", density === "compact" ? "dense" : "card")}>
    <div className="mz-record-head" data-has-status={status != null || undefined}>
      <div className="mz-record-id">{reference}</div>
      {status != null && <div className="mz-record-status">{status}</div>}
    </div>
    <div className="mz-record-content" data-has-icon={icon ? true : undefined}>
      {icon && <span className="mz-record-avatar mz-record-glyph">{typeof icon === "string" ? <Icon name={icon} size={22}/> : (()=>{const Glyph=icon;return <Glyph size={22}/>;})()}</span>}
      <div className="mz-record-content-copy">
        <h2>{title}</h2>
        {meta != null && <div className="mz-record-secondary">{meta}</div>}
      </div>
    </div>
    {body != null && <div className="mz-record-body">{body}</div>}
    {(value != null || action != null) && <div className="mz-record-footer" data-layout={value != null && action != null ? "pair" : value != null ? "value" : "action"}>
      {value != null && <div className="mz-record-value">{value}</div>}
      {action != null && <div className="mz-record-action">{action}</div>}
    </div>}
    {details != null && <div className="mz-record-details">{detailsLabel
      ? <Disclosure variant="row" className="mz-record-expand" label={detailsLabel} icon={detailsIcon}>{details}</Disclosure>
      : details}</div>}
  </div>;
}

export function RecordList({ children, label, className = "" }: { children: ReactNode; label?: string; className?: string }) {
  return <ul className={["mz-record-list", className].filter(Boolean).join(" ")} role="list" aria-label={label}>{children}</ul>;
}

export type RecordFact = Readonly<{
  key: string; label: ReactNode; value: ReactNode; icon?: IconName | ComponentType<{ size?: number }>;
  wide?: boolean; numeric?: boolean;
}>;

/** Shared presentation only: domain adapters own captions, formatting and status.
 * Supply formatted boolean labels; nullish values are missing, never numeric zero. */
export function RecordFacts({ items, density = "balanced", className = "", divided = false }: {
  items: readonly RecordFact[]; density?: RecordDensity; className?: string; divided?: boolean;
}) {
  return <dl className={["mz-record-facts", className].filter(Boolean).join(" ")} data-density={density} data-divided={divided || undefined}>
    {items.map(item => <div className="mz-record-fact" key={item.key} data-fact-wide={item.wide || undefined} data-numeric={item.numeric || undefined}>
      <dt>{item.icon && (typeof item.icon === "string" ? <Icon name={item.icon} size={16}/> : <item.icon size={16}/>)}<span>{item.label}</span></dt>
      <dd>{item.value ?? "—"}</dd>
    </div>)}
  </dl>;
}

/** Server-classified login metadata only. No user-agent parsing, device identity or VPN state inference. */
export function sessionRecordIdentity(client?: { deviceType?: unknown; browser?: unknown; os?: unknown } | null) {
  const type = client?.deviceType;
  const device = type === "mobile" ? "Мобильное устройство" : type === "tablet" ? "Планшет" : type === "desktop" ? "Компьютер" : "Устройство не определено";
  const title = [client?.browser, client?.os].filter(value => typeof value === "string" && value).join(" · ") || device;
  const icon = type === "mobile" || type === "tablet" ? SmartphoneIcon : type === "desktop" ? MonitorIcon : SessionIcon;
  return { title, device, icon };
}

/** Session composition of the existing Record, Facts and native Disclosure primitives.
 * Caller supplies the verified context, facts and actions; this does not authorize or revoke anything. */
export function SessionRecord({ identity, meta, current, status, facts, details, action, initiallyOpen = false }: {
  identity: ReturnType<typeof sessionRecordIdentity>; meta?: ReactNode; current?: ReactNode; status?: ReactNode;
  facts: readonly RecordFact[]; details?: ReactNode; action?: ReactNode; initiallyOpen?: boolean;
}) {
  const Glyph = identity.icon;
  return <li className="mz-session-record" data-current={current != null || undefined}>
    <Disclosure variant="row" className="mz-session-detail" label={identity.title} open={initiallyOpen || undefined}
      summaryContent={<span className="mz-session-heading">
        <span className="mz-record-avatar mz-session-icon" aria-hidden="true"><Glyph size={22}/></span>
        <span className="mz-session-copy"><strong>{identity.title}</strong>
          {meta != null && <span className="mz-record-secondary">{meta}</span>}
          {current != null && <span className="mz-session-current">{current}</span>}
          {status != null && <span className="mz-session-status">{status}</span>}
        </span>
      </span>}>
      <div className="mz-session-body">
        <RecordFacts density="compact" className="mz-session-facts" items={facts}/>
        {details}
        {action}
      </div>
    </Disclosure>
  </li>;
}

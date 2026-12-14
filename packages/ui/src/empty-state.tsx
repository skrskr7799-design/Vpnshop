import { Icon, type IconName } from "./icons";
import { Card } from "./index";
import { InboxIcon, SearchIcon, LockIcon, MonitorIcon } from "./atelier";
import type { ReactNode, ComponentType } from "react";

export type EmptyKind = "quiet" | "search" | "restricted" | "observation";
export type EmptyDensity = "regular" | "compact";

export const emptyIcons: Record<EmptyKind, IconName> = {
  quiet: "layers", search: "search", restricted: "lock", observation: "monitor",
};

// Keep exported legacy keys for compatibility; runtime compact rendering uses reviewed components.
const compactGlyphs = { quiet: InboxIcon, search: SearchIcon, restricted: LockIcon, observation: MonitorIcon } satisfies Record<EmptyKind, ComponentType<{ size?: number }>>;

/** Decorative state illustration, not an observation, permission check or status indicator. */
export function EmptyIllustration({ kind }: { kind: EmptyKind }) {
  return <svg className="mz-empty-art" viewBox="0 0 72 64" width="72" height="64" aria-hidden="true" focusable="false"
    fill="none" strokeLinecap="round" strokeLinejoin="round">
    {kind === "quiet" && <>
      <path d="M9 15H30L36 21H63V53H9Z" className="mz-empty-art-surface" strokeWidth="1.3" />
      <path d="M17 10H37L43 16H55V21" className="mz-empty-art-outline" strokeWidth="1.2" />
      <path d="M19 32H49M19 39H39" className="mz-empty-art-accent" strokeWidth="1.4" />
      <circle cx="57" cy="49" r="10" className="mz-empty-art-raised" />
      <path d="M53 49H61" className="mz-empty-art-accent" strokeWidth="1.4" />
    </>}
    {kind === "search" && <>
      <path d="M8 13H52M8 23H35M8 33H24M8 43H26" className="mz-empty-art-detail" strokeWidth="1.4" />
      <circle cx="45" cy="31" r="17" className="mz-empty-art-accent mz-empty-art-fill" strokeWidth="1.5" />
      <path d="M57 44L65 53M39 31H51" className="mz-empty-art-accent" strokeWidth="1.6" />
      <circle cx="45" cy="31" r="12" className="mz-empty-art-detail" strokeDasharray="2 4" />
    </>}
    {kind === "restricted" && <>
      <path d="M36 5L59 14V33Q59 49 36 59Q13 49 13 33V14Z" className="mz-empty-art-surface" strokeWidth="1.4" />
      <path d="M36 12L52 19V33Q52 44 36 51Q20 44 20 33V19Z" className="mz-empty-art-outline" strokeWidth="1.2" />
      <rect x="27" y="29" width="18" height="15" rx="3" className="mz-empty-art-accent mz-empty-art-raised-fill" strokeWidth="1.3" />
      <path d="M30 29V24A6 6 0 0 1 42 24V29M36 35V38" className="mz-empty-art-accent" strokeWidth="1.4" />
    </>}
    {kind === "observation" && <>
      <rect x="6" y="8" width="60" height="43" rx="5" className="mz-empty-art-outline mz-empty-art-fill" strokeWidth="1.4" />
      <path d="M6 19H66" className="mz-empty-art-detail" strokeWidth="1.2" />
      <circle cx="12" cy="13.5" r="1.4" className="mz-empty-art-outline-dot" />
      <circle cx="17" cy="13.5" r="1.4" className="mz-empty-art-detail-dot" />
      <path d="M14 25V43H58" className="mz-empty-art-detail" strokeWidth="1.2" />
      <path d="M14 31H58M14 37H58" className="mz-empty-art-grid" strokeWidth=".8" />
      <circle cx="39" cy="33" r="10" className="mz-empty-art-accent mz-empty-art-raised-fill" strokeWidth="1.3" />
      <path d="M35 33H43" className="mz-empty-art-accent" strokeWidth="1.6" />
      <path d="M36 51V58M25 58H47" className="mz-empty-art-outline" strokeWidth="1.4" />
    </>}
  </svg>;
}

/** Opt-in semantics: the caller supplies a known state, never inferred from a missing response. */
export function EmptyState({ title, children, icon, kind, density = "regular", illustration }: {
  title: string; children?: ReactNode; icon?: IconName | ComponentType<{ size?: number }>; kind?: EmptyKind; density?: EmptyDensity;
  /** Optional decorative content for regular opt-in states only; no interactive controls. */
  illustration?: ReactNode;
}) {
  const Glyph = icon ?? (kind ? compactGlyphs[kind] : InboxIcon);
  const compactGlyph = typeof Glyph === "string" ? <Icon name={Glyph} size={22}/> : <Glyph size={22}/>;
  if (!kind) return <Card className="mz-empty mz-state"><span className="mz-state-icon">{compactGlyph}</span><div className="mz-state-copy"><h2>{title}</h2>{children}</div></Card>;
  return <Card className="mz-empty mz-state" geometrySize={density === "compact" ? "dense" : "card"} data-empty-kind={kind} data-empty-density={density}>
    {density === "regular" ? (illustration != null
      ? <div className="mz-empty-custom-art" aria-hidden="true">{illustration}</div>
      : <EmptyIllustration kind={kind} />) :
      <span className="mz-state-icon" aria-hidden="true">{compactGlyph}</span>}
    <div className="mz-state-copy"><h2>{title}</h2>{children}</div>
  </Card>;
}

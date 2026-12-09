import type { ReactNode } from "react";
import { StatusSymbol } from "./status/symbols";
import type { StatusPresentation, StatusSymbol as EventSymbol } from "./status/core";
import { statusToneTokens } from "./status/tokens";

// Only history consumers load semantic event geometry; the sign-in path does not need it.
export function EventLogEntry({ title, actor, timeLabel, dateTime, children, symbol = "unknown" }: {
  title: ReactNode; actor: ReactNode; timeLabel: ReactNode; dateTime?: string; children?: ReactNode; symbol?: EventSymbol;
}) {
  return <li className="mz-event-row"><span className="mz-event-icon" aria-hidden="true"><StatusSymbol symbol={symbol} size={20} /></span>
    <div className="mz-event-main">
      <div className="mz-event-heading"><div className="mz-event-title">{title}</div><time className="mz-event-time" dateTime={dateTime}>{timeLabel}</time></div>
      <div className="mz-event-context"><div className="mz-event-actor"><strong>{actor}</strong></div>
        {children && <div className="mz-event-meta">{children}</div>}</div>
    </div></li>;
}
export function TimelineEntry({ title, presentation, dateTime, timeLabel, children }: {
  title?: ReactNode; presentation?: StatusPresentation; dateTime?: string; timeLabel: ReactNode; children?: ReactNode;
}) {
  return <li className="mz-activity-entry" data-tone={presentation?.tone}>
    <span className="mz-activity-icon" aria-hidden="true" style={presentation ? { color: `var(${statusToneTokens[presentation.tone]})` } : undefined}>
      <StatusSymbol symbol={presentation?.symbol ?? "clock"} shieldVariant={presentation?.shieldVariant} size={20} />
    </span>
    <div className="mz-activity-copy"><strong>{presentation?.label ?? title}</strong>{children}</div>
    <time dateTime={dateTime} className="mz-activity-time">{timeLabel}</time></li>;
}

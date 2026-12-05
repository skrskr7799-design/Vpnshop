import type { ReactNode } from "react";
import { StatusSymbol } from "./status/symbols";
import type { StatusPresentation, StatusSymbol as EventSymbol } from "./status/core";
import { statusToneTokens } from "./status/tokens";

// Only history consumers load semantic event geometry; the sign-in path does not need it.
export function EventLogEntry({ title, actor, timeLabel, dateTime, children, symbol = "unknown" }: {
  title: ReactNode; actor: ReactNode; timeLabel: ReactNode; dateTime?: string; children?: ReactNode; symbol?: EventSymbol;
}
export function TimelineEntry({ title, presentation, dateTime, timeLabel, children }: {
  title?: ReactNode; presentation?: StatusPresentation; dateTime?: string; timeLabel: ReactNode; children?: ReactNode;
}

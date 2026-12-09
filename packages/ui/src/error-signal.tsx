import type { ReactNode, ComponentType } from "react";
import { AlertTriangleIcon, ShieldIcon, AlertCircleIcon, ClockIcon, LockIcon, XIcon, RefreshIcon } from "./atelier";
import { QuietSignal, type QuietSignalTone } from "./index";

/** Structural presentation boundary: UI does not depend on the domain catalog. */
export type ErrorSignalPresentation = Readonly<{
  title: string; description: string; kind: string; tone: Exclude<QuietSignalTone, "info" | "success">;
}>;
function issueIcon(presentation: ErrorSignalPresentation): ComponentType<{ size?: number }> {
  if (presentation.tone === "waiting") return ClockIcon;
  if (presentation.kind === "restriction") return presentation.tone === "attention" ? AlertTriangleIcon : LockIcon;
  if (presentation.kind === "cancelled") return XIcon;
  if (presentation.kind === "authentication" && presentation.tone === "working") return ShieldIcon;
  if (presentation.kind === "conflict") return RefreshIcon;
  if (presentation.kind === "availability") return AlertCircleIcon;
  return AlertTriangleIcon;
}

export function ErrorSignal({ presentation, appearance = "bare", children }: {
  presentation: ErrorSignalPresentation; appearance?: "bare" | "edge" | "block"; children?: ReactNode;
}) {
  return <QuietSignal tone={presentation.tone} icon={issueIcon(presentation)} appearance={appearance === "bare" ? "bare" : "edge"}
    className={appearance === "block" ? "mz-error-state mz-state" : undefined} announce="alert" title={presentation.title}>
    {presentation.description}{children && <div className="mz-actions">{children}</div>}
  </QuietSignal>;
}

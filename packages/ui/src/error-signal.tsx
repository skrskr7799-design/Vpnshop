import type { ReactNode, ComponentType } from "react";
import { AlertTriangleIcon, ShieldIcon, AlertCircleIcon } from "./atelier";
import { QuietSignal, type QuietSignalTone, type IconName } from "./index";

/** Structural presentation boundary: UI does not depend on the domain catalog. */
export type ErrorSignalPresentation = Readonly<{
  title: string; description: string; kind: string; tone: Exclude<QuietSignalTone, "info" | "success">;
}>;
function issueIcon(presentation: ErrorSignalPresentation): IconName | ComponentType<{ size?: number }> {
  if (presentation.tone === "waiting") return "clock";
  if (presentation.kind === "restriction") return presentation.tone === "attention" ? AlertTriangleIcon : "lock";
  if (presentation.kind === "cancelled") return "close";
  if (presentation.kind === "authentication" && presentation.tone === "working") return ShieldIcon;
  if (presentation.kind === "conflict") return "refresh";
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

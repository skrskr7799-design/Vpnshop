import type { StatusTone } from "./core";
export const statusToneTokens = {
  waiting: "--mz-status-waiting", working: "--mz-violet", success: "--mz-success",
  attention: "--mz-warning", danger: "--mz-danger", neutral: "--mz-muted",
} as const satisfies Record<StatusTone, string>;

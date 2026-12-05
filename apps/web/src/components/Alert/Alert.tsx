import type { ReactNode } from "react";
import { QuietSignal } from "@vpn/ui";

type AlertProps = { variant?: "error" | "success" | "info"; children: ReactNode };

export function Alert({ variant = "info", children }: AlertProps) {
  return <QuietSignal tone={variant === "error" ? "danger" : variant} appearance="edge">{children}</QuietSignal>;
}

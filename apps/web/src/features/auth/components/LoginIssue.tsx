import { QuietSignal, type IconName } from "@vpn/ui";
import { passkeyError } from "@vpn/ui/passkey-error";
import type { ErrorPresentation } from "@vpn/shared/errors/core";
import { getAuthPresentation, getAuthPresentationByCode, getErrorMessage } from "../errors";

function issueIcon(presentation: ErrorPresentation): IconName {
  if (presentation.tone === "waiting") return "clock";
  if (presentation.kind === "restriction") return presentation.tone === "attention" ? "warning" : "lock";
  if (presentation.kind === "cancelled") return "close";
  if (presentation.kind === "authentication" && presentation.tone === "working") return "shield";
  if (presentation.kind === "conflict") return "refresh";
  if (presentation.kind === "availability") return "unlink";
  return "warning";
}

export function LoginIssue({ code, error }: { code?: string; error?: unknown }) {
  const presentation = code === undefined ? getAuthPresentation(error) : getAuthPresentationByCode(code);
  return <QuietSignal tone={presentation.tone} icon={issueIcon(presentation)} appearance={code === undefined ? "bare" : "edge"}
    announce="alert" title={presentation.title}>{presentation.description}</QuietSignal>;
}

/** Preserve existing WebAuthn-specific messages; classify browser cases in the next pass. */
export function PasskeyIssue({ error }: { error: unknown }) {
  return <QuietSignal tone="danger" appearance="edge">{passkeyError(error, getErrorMessage)}</QuietSignal>;
}

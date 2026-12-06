import { QuietSignal } from "@vpn/ui";
import { ErrorSignal } from "@vpn/ui/error-signal";
import { passkeyError } from "@vpn/ui/passkey-error";
import { getAuthPresentation, getAuthPresentationByCode, getErrorMessage } from "../errors";

export function LoginIssue({ code, error }: { code?: string; error?: unknown }) {
  const presentation = code === undefined ? getAuthPresentation(error) : getAuthPresentationByCode(code);
  return <ErrorSignal presentation={presentation} appearance={code === undefined ? "bare" : "edge"} />;
}

/** Preserve existing WebAuthn-specific messages; classify browser cases in the next pass. */
export function PasskeyIssue({ error }: { error: unknown }) {
  return <QuietSignal tone="danger" appearance="edge">{passkeyError(error, getErrorMessage)}</QuietSignal>;
}

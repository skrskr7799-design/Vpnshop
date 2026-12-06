import { ErrorSignal } from "@vpn/ui/error-signal";
import { passkeyPresentation } from "@vpn/ui/passkey-error";
import { getAuthPresentation, getAuthPresentationByCode } from "../errors";

export function LoginIssue({ code, error }: { code?: string; error?: unknown }) {
  const presentation = code === undefined ? getAuthPresentation(error) : getAuthPresentationByCode(code);
  return <ErrorSignal presentation={presentation} appearance={code === undefined ? "bare" : "edge"} />;
}

/** Shared browser ceremony presentation, no authentication-policy changes. */
export function PasskeyIssue({ error }: { error: unknown }) {
  return <ErrorSignal presentation={passkeyPresentation(error, "authentication", getAuthPresentation)} appearance="edge" />;
}

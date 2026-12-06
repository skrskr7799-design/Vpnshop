import type { PublicKeyCredentialCreationOptionsJSON, PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import { useQuery } from "@tanstack/react-query";
import { request } from "../../api/client";

export const passkeysPath = "/auth/passkeys";

export function usePasskeyCapability() {
  return useQuery({ queryKey: ["auth", "passkeys"], staleTime: 30_000, retry: false,
    queryFn: ({ signal }) => request<{ enabled: boolean }>(passkeysPath + "/capability", { signal, skipRefresh: true }) });
}

export async function loginWithPasskey() {
  const { startAuthentication } = await import("@simplewebauthn/browser");
  const { flowId, options } = await request<{ flowId: string; options: PublicKeyCredentialRequestOptionsJSON }>(
    passkeysPath + "/login/options", { method: "POST", skipRefresh: true });
  const response = await startAuthentication({ optionsJSON: options });
  return request<{ sessionId: string }>(passkeysPath + "/login/finish", { method: "POST", body: { flowId, response }, skipRefresh: true });
}

export async function registerPasskey(label: string, confirmationId: string) {
  const { startRegistration } = await import("@simplewebauthn/browser");
  const { flowId, options } = await request<{ flowId: string; options: PublicKeyCredentialCreationOptionsJSON }>(
    passkeysPath + "/register/options", { method: "POST", body: { confirmationId } });
  let response;
  try { response = await startRegistration({ optionsJSON: options }); }
  catch (error) { return { completed: false, error } as const; }
  await request(passkeysPath + "/register/finish", { method: "POST", body: { flowId, response, label } });
  return { completed: true } as const;
}

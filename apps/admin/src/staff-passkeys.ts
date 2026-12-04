import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

export const path = "/auth/staff-passkeys";

export function useStaffPasskeyCapability() {
  return useQuery({ queryKey: ["staff-passkey-capability"], staleTime: 30_000, retry: false,
    queryFn: ({ signal }) => api<{ enabled: boolean }>(path + "/capability", { signal }) });
}

export async function staffPasskeyLogin() {
  const { startAuthentication } = await import("@simplewebauthn/browser");
  const { flowId, options } = await api<{ flowId: string; options: PublicKeyCredentialRequestOptionsJSON }>(path + "/login/options", { method: "POST" });
  const response = await startAuthentication({ optionsJSON: options });
  return api<{ step: string; stageToken?: string }>(path + "/login/finish", { method: "POST", body: { flowId, response } });
}

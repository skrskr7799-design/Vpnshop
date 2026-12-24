import { useSyncExternalStore } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { ApiError } from "../../api/ApiError";
import { pacedReadInterval, retryAfterRemaining } from "@vpn/shared/retry-after";
import { bindPrivateSession, resetPrivateRequests } from "../../api/client";
import { authApi, fetchMe, getLogoutState, logoutHidden, publishSessionEvent, setLogoutState, subscribeLogout } from "./api";
import { loadDashboard, loginMutationKey, rememberEntryMethod } from "./entry";

export const meQueryKey = ["auth", "me"] as const;

export function clearAccountCache(queryClient: QueryClient) {
  resetPrivateRequests();
  void queryClient.cancelQueries();
  queryClient.removeQueries({ predicate: q => q.queryKey[0] !== "auth" });
  queryClient.setQueryData(meQueryKey, null);
}

export function useMe() {
  return useQuery({ queryKey: meQueryKey, queryFn: ({ signal }) => fetchMe(signal), staleTime: 0, retry: false,
    refetchInterval: query => pacedReadInterval(30_000, query.state.error, performance.now()),
    refetchOnWindowFocus: query => retryAfterRemaining(query.state.error, performance.now()) === 0,
    refetchOnReconnect: query => retryAfterRemaining(query.state.error, performance.now()) === 0 });
}

export function useConfirmedLogin<Input>(onEntry: () => Promise<void>, authenticate: (input: Input) => Promise<{ sessionId: string }>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: loginMutationKey,
    mutationFn: async (input: Input) => {
      if (logoutHidden()) throw new ApiError(409, "RETRY_REQUIRED");
      const { sessionId } = await authenticate(input);
      if (logoutHidden()) throw new ApiError(409, "RETRY_REQUIRED");
      const confirmed = await fetchMe();
      if (!confirmed || confirmed.sessionId !== sessionId) throw new ApiError(401, "LOGIN_SESSION_UNCONFIRMED");
      const ready = await loadDashboard().then(() => true, () => false);
      if (ready) await onEntry();
      // The session may have been revoked or replaced in another tab during the transition.
      const current = await fetchMe();
      if (!current || current.sessionId !== sessionId) throw new ApiError(401, "LOGIN_SESSION_UNCONFIRMED");
      if (current.loginMethod === "email" || current.loginMethod === "passkey") rememberEntryMethod(current.loginMethod);
      return current;
    },
    onSuccess: user => {
      if (logoutHidden()) return;
      resetPrivateRequests();
      queryClient.removeQueries({ predicate: query => query.queryKey[0] !== "auth" });
      bindPrivateSession(user.sessionId);
      queryClient.setQueryData(meQueryKey, user);
      publishSessionEvent("login");
    },
  });
}

export function useLogin(onEntry: () => Promise<void>) {
  return useConfirmedLogin(onEntry, authApi.login);
}

export function useLogoutState() {
  return useSyncExternalStore(subscribeLogout, getLogoutState, getLogoutState);
}

let logoutFlight: Promise<void> | undefined;
export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => {
      if (logoutFlight) return logoutFlight;
      setLogoutState("pending");
      clearAccountCache(queryClient);
      publishSessionEvent("logout-started");
      logoutFlight = authApi.logout().then(() => {
        setLogoutState("idle");
        publishSessionEvent("logout-confirmed");
      }, error => {
        setLogoutState("failed");
        publishSessionEvent("logout-failed");
        throw error;
      }).finally(() => { logoutFlight = undefined; });
      return logoutFlight;
    },
  });
}

export const useRegister = () => useMutation({ mutationFn: authApi.register });
export const useVerifyEmail = () => useMutation({ mutationFn: authApi.verifyEmail });
export const useForgotPassword = () => useMutation({ mutationFn: authApi.forgotPassword });
export const useResetPassword = () => useMutation({ mutationFn: authApi.resetPassword });

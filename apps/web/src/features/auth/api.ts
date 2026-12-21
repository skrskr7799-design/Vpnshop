import type {
  ForgotPasswordInput,
  LoginInput,
  PublicUser,
  RegisterInput,
  ResetPasswordInput,
  VerifyEmailInput,
} from "@vpn/shared";
import { ApiError } from "../../api/ApiError";
import { bindPrivateSession, endSession, request } from "../../api/client";

export type SessionUser = PublicUser & { sessionId: string; loginMethod?: "email" | "google" | "telegram" | "passkey" | null };
const logoutMarker = "mzt.logout-unconfirmed";
export type LogoutState = "idle" | "pending" | "failed";
function initialLogoutState(): LogoutState {
  try { return sessionStorage.getItem(logoutMarker) === "1" ? "failed" : "idle"; } catch { return "idle"; }
}
let logoutState: LogoutState = initialLogoutState();
let pendingTimer: ReturnType<typeof setTimeout> | undefined;
const logoutListeners = new Set<() => void>();
export const getLogoutState = () => logoutState;
export const logoutHidden = () => logoutState !== "idle";
export function subscribeLogout(listener: () => void) {
  logoutListeners.add(listener);
  return () => { logoutListeners.delete(listener); };
}
export function setLogoutState(next: LogoutState) {
  clearTimeout(pendingTimer);
  logoutState = next;
  try {
    if (next !== "idle") sessionStorage.setItem(logoutMarker, "1");
    else sessionStorage.removeItem(logoutMarker);
  } catch { /* in-memory fallback */ }
  // If the initiating tab disappears, keep data hidden but make retry available.
  if (next === "pending") pendingTimer = setTimeout(() => setLogoutState("failed"), 25_000);
  for (const listener of logoutListeners) listener();
}

type SessionEvent = "logout-started" | "logout-confirmed" | "logout-failed" | "login";
const channel = typeof window !== "undefined" && typeof BroadcastChannel !== "undefined"
  ? new BroadcastChannel("mzt-account-session") : null;

export function publishSessionEvent(event: SessionEvent) { channel?.postMessage(event); }
export function onSessionEvent(handler: (event: SessionEvent) => void) {
  channel?.addEventListener("message", event => {
    if (["logout-started", "logout-confirmed", "logout-failed", "login"].includes(event.data)) handler(event.data);
  });
}

// Эндпоинты авторизации сами выдают и проверяют сессию, поэтому skipRefresh.
const auth = { method: "POST", skipRefresh: true } as const;

type EmailReceipt = { ok: true; emailAvailable?: boolean; registrationReference?: string };

export const authApi = {
  register: (body: RegisterInput) => request<EmailReceipt>("/auth/register", { ...auth, body }),
  resendVerification: (body: ForgotPasswordInput) => request<EmailReceipt>("/auth/resend-verification", { ...auth, body }),
  verifyEmail: (body: VerifyEmailInput) => request<void | { passwordRequired: boolean; activated: boolean; registrationReference?: string }>("/auth/verify-email", { method: "POST", body }),
  login: (body: LoginInput) => request<{ user: PublicUser; sessionId: string }>("/auth/login", { ...auth, body }),
  logout: endSession,
  forgotPassword: (body: ForgotPasswordInput) => request<EmailReceipt>("/auth/forgot-password", { ...auth, body }),
  resetPassword: (body: ResetPasswordInput) => request<void>("/auth/reset-password", { ...auth, body }),
};

// null означает «не авторизован» (штатное состояние, а не ошибка).
// Просроченный access-токен клиент тихо обновляет внутри request().
export async function fetchMe(signal?: AbortSignal): Promise<SessionUser | null> {
  if (logoutHidden()) return null;
  try {
    const { user, sessionId, loginMethod } = await request<{ user: PublicUser; sessionId: string; loginMethod?: SessionUser["loginMethod"] }>("/auth/me", { signal });
    if (logoutHidden()) return null;
    if (sessionId) bindPrivateSession(sessionId);
    return { ...user, sessionId, loginMethod };
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}

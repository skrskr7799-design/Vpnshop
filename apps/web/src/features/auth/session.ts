import type { QueryClient } from "@tanstack/react-query";
import { setSessionExpiredHandler } from "../../api/client";
import { logoutHidden, onSessionEvent, setLogoutState } from "./api";
import { clearAccountCache, meQueryKey } from "./queries";

export function bindSessionExpiry(queryClient: QueryClient): void {
  setSessionExpiredHandler(() => clearAccountCache(queryClient));
  onSessionEvent(event => {
    if (event === "logout-started" || event === "logout-failed") {
      setLogoutState(event === "logout-started" ? "pending" : "failed");
      clearAccountCache(queryClient);
    } else if (event === "logout-confirmed") {
      setLogoutState("idle");
    } else if (!logoutHidden()) {
      clearAccountCache(queryClient);
      void queryClient.invalidateQueries({ queryKey: meQueryKey });
    }
  });
}

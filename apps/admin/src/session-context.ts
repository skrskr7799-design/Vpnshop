import { createContext, useContext } from "react";

export type Principal = {
  sessionId?: string;
  user: { id: string; username: string; email: string | null; role: "OWNER" | "ADMIN" | "SUPPORT" };
  security: { policy: "required" | "optional" | "disabled"; requiresTotp: boolean; enrolled: boolean; version: number };
  permissions: string[];
};
export const Session = createContext<Principal | null>(null);
export const useSession = () => useContext(Session);
export const useCan = (permission: string) => useSession()?.permissions.includes(permission) ?? false;

import type { AuthProvider } from "@prisma/client";
import type { FastifyRequest } from "fastify";
import { AppError } from "../../lib/errors";
import { ACCESS_COOKIE } from "./auth.constants";
import { requireLiveFamily, touchFamily } from "./session.service";
import { verifyAccessToken, type AuthClaims } from "./jwt";

declare module "fastify" {
  interface FastifyRequest {
    auth: (AuthClaims & { loginMethod?: AuthProvider | "PASSKEY" | null }) | null;
  }
}

// preHandler для защищённых роутов: проверяет access-токен из httpOnly-куки.
export function authenticate(req: FastifyRequest): Promise<void> {
  return authenticateCustomer(req, false);
}

export function authenticateForName(req: FastifyRequest): Promise<void> {
  return authenticateCustomer(req, true);
}

async function authenticateCustomer(req: FastifyRequest, allowNameSelection: boolean) {
  const token = req.cookies[ACCESS_COOKIE];
  const claims = token ? await verifyAccessToken(token) : null;
  if (!claims) throw new AppError(401, "UNAUTHENTICATED");
  const expected = req.headers["x-mzt-session"];
  if (expected !== undefined && expected !== claims.sid) throw new AppError(401, "SESSION_CHANGED");
  const family = await requireLiveFamily(claims);
  if (family.user.mztNameRequired && !allowNameSelection) throw new AppError(403, "MZT_NAME_REQUIRED");
  await touchFamily(family);
  req.auth = { ...claims, role: family.user.role, loginMethod: family.passkeyLogin ? "PASSKEY" : family.loginMethod };
}

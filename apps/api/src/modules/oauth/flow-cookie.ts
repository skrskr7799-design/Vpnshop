import type { FastifyReply, FastifyRequest } from "fastify";
import { sha256 } from "../../lib/crypto";
import { AppError } from "../../lib/errors";
import { isProd } from "../../config/env";

export const FLOW_TTL_MS = 10 * 60_000;
const cookiePrefix = "vpn_oauth_";
export const flowCookieName = (providerId: string, state: string): string =>
  `${cookiePrefix}${providerId}_${sha256(state).slice(0, 32)}`;

// A callback only clears its own cookie. Limit outstanding cookies so the
// browser has room for session cookies and the ingress can accept its headers.
export function checkFlowCookieCapacity(req: FastifyRequest): void {
  if (Object.keys(req.cookies).filter(name => name.startsWith(cookiePrefix)).length >= 16)
    throw new AppError(429, "RATE_LIMIT_EXCEEDED");
}
const cookieOptions = { httpOnly: true, secure: isProd, sameSite: "lax" as const, path: "/api/auth/oauth" };

export function setFlowCookie(reply: FastifyReply, providerId: string, state: string, browser: string): void {
  reply.setCookie(flowCookieName(providerId, state), browser, { ...cookieOptions, signed: true, maxAge: FLOW_TTL_MS / 1000 });
}

export function readFlowCookie(req: FastifyRequest, providerId: string, state: string): string | null {
  const raw = req.cookies[flowCookieName(providerId, state)];
  if (!raw) return null;
  const unsigned = req.unsignCookie(raw);
  return unsigned.valid ? unsigned.value : null;
}

export function clearFlowCookie(reply: FastifyReply, providerId: string, state: string): void {
  reply.clearCookie(flowCookieName(providerId, state), cookieOptions);
}

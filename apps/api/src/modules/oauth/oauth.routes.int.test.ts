import cookie from "@fastify/cookie";
import Fastify, { type FastifyInstance } from "fastify";
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../../lib/errors";
import { env } from "../../config/env";
import { sha256 } from "../../lib/crypto";
import { randomUUID } from "node:crypto";
import { prisma } from "../../lib/prisma";
import { resetDatabase } from "../../test/db";
import { createUser } from "../../test/factories";
import { signAccessToken } from "../auth/jwt";
import { flowCookieName } from "./flow-cookie";
import { loginWithProfile, linkProfile } from "./oauth.service";
import { oauthRoutes } from "./oauth.routes";
import { createGoogleProvider } from "./providers/google";
import { createTelegramProvider } from "./providers/telegram";
import { createSession } from "../auth/session.service";

// БД и сессии подменяем: проверяем именно протокол и обработку callback
vi.mock("./oauth.service", async importOriginal => {
  const original = await importOriginal<typeof import("./oauth.service")>();
  return { ...original, loginWithProfile: vi.fn(original.loginWithProfile), linkProfile: vi.fn(original.linkProfile) };
});
vi.mock("../auth/session.service", async importOriginal => {
  const original = await importOriginal<typeof import("../auth/session.service")>();
  return { ...original, createSession: vi.fn() };
});

// ───────── Фейковый провайдер: token endpoint + JWKS ─────────
type TokenRequest = { authorization?: string; body: URLSearchParams };
const idp = {
  server: undefined as unknown as Server,
  base: "",
  privateKey: undefined as unknown as Awaited<ReturnType<typeof generateKeyPair>>["privateKey"],
  jwk: undefined as unknown as JWK,
  challenge: "", // code_challenge из последнего authorize-запроса
  tokenRequests: [] as TokenRequest[],
  // что положить в id_token
  idToken: (_nonce: string | null) => Promise.resolve(""),
};

const readBody = (req: import("node:http").IncomingMessage) =>
  new Promise<string>((resolve) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => resolve(data));
  });

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  idp.privateKey = pair.privateKey;
  idp.jwk = { ...(await exportJWK(pair.publicKey)), alg: "RS256", use: "sig" };

  idp.server = createServer(async (req, res) => {
    if (req.url === "/jwks") {
      res.setHeader("Content-Type", "application/json").end(JSON.stringify({ keys: [idp.jwk] }));
      return;
    }
    if (req.url === "/token" && req.method === "POST") {
      const body = new URLSearchParams(await readBody(req));
      idp.tokenRequests.push({ authorization: req.headers.authorization, body });
      // Настоящий провайдер сверяет PKCE: проверяем, что verifier соответствует challenge
      const verifier = body.get("code_verifier") ?? "";
      if (createHash("sha256").update(verifier).digest("base64url") !== idp.challenge) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "invalid_grant" }));
        return;
      }
      const nonce = (idp as unknown as { nonce: string | null }).nonce;
      res.setHeader("Content-Type", "application/json").end(JSON.stringify({ id_token: await idp.idToken(nonce) }));
      return;
    }
    res.statusCode = 404;
    res.end();
  });
  await new Promise<void>((resolve) => idp.server.listen(0, "127.0.0.1", resolve));
  idp.base = `http://127.0.0.1:${(idp.server.address() as AddressInfo).port}`;
});
afterAll(() => idp.server.close());

const signToken = (claims: Record<string, unknown>, iss: string, aud: string) =>
  new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(iss)
    .setAudience(aud)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(idp.privateKey);

// ───────── Приложение ─────────
let app: FastifyInstance;

beforeAll(async () => {
  const endpoints = { tokenUrl: `${idp.base}/token`, jwksUrl: `${idp.base}/jwks` };
  const providers = new Map([
    ["google" as const, createGoogleProvider({ clientId: "g-client", clientSecret: "g-secret" }, endpoints)],
  ]);
  app = Fastify();
  await app.register(cookie, { secret: process.env.COOKIE_SECRET! });
  await app.register(oauthRoutes, { prefix: "/api/auth/oauth", providers });
  await app.ready();
});
afterAll(() => app.close());

// Второй экземпляр с Telegram
let tgApp: FastifyInstance;
beforeAll(async () => {
  const endpoints = { tokenUrl: `${idp.base}/token`, jwksUrl: `${idp.base}/jwks` };
  const providers = new Map([
    ["telegram" as const, createTelegramProvider({ clientId: "123456789", clientSecret: "tg-secret" }, endpoints)],
  ]);
  tgApp = Fastify();
  await tgApp.register(cookie, { secret: process.env.COOKIE_SECRET! });
  await tgApp.register(oauthRoutes, { prefix: "/api/auth/oauth", providers });
  await tgApp.ready();
});
afterAll(() => tgApp.close());

beforeEach(async () => {
  await resetDatabase();
  idp.tokenRequests = [];
  vi.mocked(loginWithProfile).mockReset();
  vi.mocked(linkProfile).mockReset();
  vi.mocked(createSession).mockReset().mockResolvedValue({ accessToken: "AT", refreshToken: "RT" });
});

// ───────── Помощники ─────────
type StartResult = { state: string; nonce: string | null; cookies: Record<string, string>; authorizeUrl: URL };

async function start(
  server: FastifyInstance,
  provider: "google" | "telegram",
  opts: { query?: string; cookies?: Record<string, string> } = {},
): Promise<StartResult> {
  const res = await server.inject({
    method: "GET",
    url: `/api/auth/oauth/${provider}/start${opts.query ?? ""}`,
    cookies: opts.cookies,
  });
  expect(res.statusCode).toBe(302);
  const authorizeUrl = new URL(res.headers.location as string);
  idp.challenge = authorizeUrl.searchParams.get("code_challenge")!;
  const nonce = authorizeUrl.searchParams.get("nonce");
  (idp as unknown as { nonce: string | null }).nonce = nonce;
  return {
    state: authorizeUrl.searchParams.get("state")!,
    nonce,
    cookies: Object.fromEntries(res.cookies.map((c) => [c.name, c.value])),
    authorizeUrl,
  };
}

const callback = (server: FastifyInstance, provider: string, query: string, cookies?: Record<string, string>) =>
  server.inject({ method: "GET", url: `/api/auth/oauth/${provider}/callback?${query}`, cookies });

const googleToken =
  (extra: Record<string, unknown> = {}, aud = "g-client") =>
  (nonce: string | null) =>
    signToken({ sub: "g-sub", email: "User@Gmail.com", email_verified: true, nonce, ...extra }, "https://accounts.google.com", aud);

const location = (res: { headers: Record<string, unknown> }) => String(res.headers.location);

// ───────── Тесты ─────────
describe("старт входа", () => {
  it("редиректит на провайдера с PKCE/state/nonce и ставит подписанную httpOnly-куку", async () => {
    const res = await app.inject({ method: "GET", url: "/api/auth/oauth/google/start" });
    expect(res.statusCode).toBe(302);
    const url = new URL(location(res));
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:5173/api/auth/oauth/google/callback");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("state")).toBeTruthy();
    expect(url.searchParams.get("nonce")).toBeTruthy();

    const flowCookie = res.cookies.find((c) => c.name === flowCookieName("google", url.searchParams.get("state")!));
    expect(flowCookie).toMatchObject({ httpOnly: true, path: "/api/auth/oauth", sameSite: "Lax" });
    // секреты (verifier) не должны попасть в URL
    expect(location(res)).not.toContain("code_verifier");
  });

  it("отключённый провайдер даёт 404", async () => {
    const res = await app.inject({ method: "GET", url: "/api/auth/oauth/telegram/start" });
    expect(res.statusCode).toBe(404);
  });
});

describe("Google: вход", () => {
  it("полный поток: обмен кода с PKCE, проверка id_token, сессия и редирект", async () => {
    idp.idToken = googleToken();
    const flow = await start(app, "google");

    const res = await callback(app, "google", `code=abc&state=${flow.state}`, flow.cookies);

    expect(location(res)).toBe("http://localhost:5173/account?signed-in-with=google");
    expect(loginWithProfile).toHaveBeenCalledWith("GOOGLE", {
      providerId: "g-sub",
      email: "user@gmail.com",
      emailVerified: true,
    });
    expect(createSession).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.objectContaining({ loginMethod: "GOOGLE" }), expect.anything());

    const setCookies = ([] as string[]).concat((res.headers["set-cookie"] as string[]) ?? []);
    expect(setCookies.some((c) => c.startsWith("vpn_at=AT") && c.includes("HttpOnly"))).toBe(true);
    expect(setCookies.some((c) => c.startsWith("vpn_rt=RT") && c.includes("Path=/api/auth"))).toBe(true);
    // кука потока стирается
    expect(setCookies.some((c) => c.startsWith(`${flowCookieName("google", flow.state)}=;`))).toBe(true);

    // на token endpoint ушёл секрет в теле и нет Basic-заголовка
    const tokenRequest = idp.tokenRequests[0]!;
    expect(tokenRequest.body.get("client_secret")).toBe("g-secret");
    expect(tokenRequest.body.get("grant_type")).toBe("authorization_code");
    expect(tokenRequest.authorization).toBeUndefined();
  });

  it("возвращает на сохранённую страницу и игнорирует внешний returnTo", async () => {
    idp.idToken = googleToken();
    const good = await start(app, "google", { query: "?returnTo=/orders%3Fa%3D1" });
    const ok = await callback(app, "google", `code=abc&state=${good.state}`, good.cookies);
    expect(location(ok)).toBe("http://localhost:5173/orders?a=1&signed-in-with=google");

    const evil = await start(app, "google", { query: "?returnTo=//evil.example" });
    const res = await callback(app, "google", `code=abc&state=${evil.state}`, evil.cookies);
    expect(location(res)).toBe("http://localhost:5173/account?signed-in-with=google");
  });

  it("does not replace a live account when a guest callback arrives after another login", async () => {
    idp.idToken = googleToken();
    const flow = await start(app, "google");
    const user = await createUser();
    const claims = { userId: user.id, role: "USER" as const, sid: randomUUID() };
    await prisma.sessionFamily.create({ data: {
      id: claims.sid, userId: user.id, expiresAt: new Date(Date.now() + 60_000),
    } });
    const token = await signAccessToken(claims);
    const reply = await callback(app, "google", `code=abc&state=${flow.state}`, { ...flow.cookies, vpn_at: token });
    expect(location(reply)).toBe("http://localhost:5173/login?error=ALREADY_SIGNED_IN");
    expect(idp.tokenRequests).toHaveLength(0);
  });

  it("неверный state: отказ без обращения к провайдеру", async () => {
    idp.idToken = googleToken();
    const flow = await start(app, "google");
    const res = await callback(app, "google", "code=abc&state=forged", flow.cookies);
    expect(location(res)).toBe("http://localhost:5173/login?error=OAUTH_STATE");
    expect(idp.tokenRequests).toHaveLength(0);
    expect(loginWithProfile).not.toHaveBeenCalled();
  });

  it("без куки потока (повтор ссылки, чужой браузер): OAUTH_STATE", async () => {
    const res = await callback(app, "google", "code=abc&state=whatever");
    expect(location(res)).toBe("http://localhost:5173/login?error=OAUTH_STATE");
    expect(idp.tokenRequests).toHaveLength(0);
  });

  it("поддельная кука потока не принимается", async () => {
    const flow = await start(app, "google");
    const forged = { [flowCookieName("google", flow.state)]: flow.cookies[flowCookieName("google", flow.state)]!.replace(/.$/, "x") };
    const res = await callback(app, "google", `code=abc&state=${flow.state}`, forged);
    expect(location(res)).toBe("http://localhost:5173/login?error=OAUTH_STATE");
  });

  it("пользователь отказал на стороне провайдера: OAUTH_DENIED", async () => {
    const flow = await start(app, "google");
    const res = await callback(app, "google", `error=access_denied&state=${flow.state}`, flow.cookies);
    expect(location(res)).toBe("http://localhost:5173/login?error=OAUTH_DENIED");
  });

  it("токен для другой аудитории отклоняется", async () => {
    idp.idToken = googleToken({}, "someone-else");
    const flow = await start(app, "google");
    const res = await callback(app, "google", `code=abc&state=${flow.state}`, flow.cookies);
    expect(location(res)).toBe("http://localhost:5173/login?error=OAUTH_FAILED");
    expect(createSession).not.toHaveBeenCalled();
  });

  it("токен с чужим nonce отклоняется (replay)", async () => {
    idp.idToken = googleToken({ nonce: "replayed" });
    const flow = await start(app, "google");
    const res = await callback(app, "google", `code=abc&state=${flow.state}`, flow.cookies);
    expect(location(res)).toBe("http://localhost:5173/login?error=OAUTH_FAILED");
  });

  it("если провайдер отверг код (например, verifier не совпал), вход не происходит", async () => {
    idp.idToken = googleToken();
    const flow = await start(app, "google");
    idp.challenge = "another-challenge"; // имитируем несовпадение PKCE
    const res = await callback(app, "google", `code=abc&state=${flow.state}`, flow.cookies);
    expect(location(res)).toBe("http://localhost:5173/login?error=OAUTH_FAILED");
  });

  it("ошибки бизнес-логики уходят на фронт кодом", async () => {
    idp.idToken = googleToken();
    vi.mocked(loginWithProfile).mockRejectedValue(new AppError(403, "ACCOUNT_BLOCKED"));
    const flow = await start(app, "google");
    const res = await callback(app, "google", `code=abc&state=${flow.state}`, flow.cookies);
    expect(location(res)).toBe("http://localhost:5173/login?error=ACCOUNT_BLOCKED");
    expect(createSession).not.toHaveBeenCalled();
  });
});

describe("Telegram: вход", () => {
  it("Basic-авторизация на token endpoint и Telegram id из клэйма id", async () => {
    idp.idToken = () => signToken({ sub: "1234123412341234123", id: 987654321, name: "Roman" }, "https://oauth.telegram.org", "123456789");
    const flow = await start(tgApp, "telegram");
    expect(flow.authorizeUrl.searchParams.get("scope")).toBe("openid profile");
    expect(flow.nonce).toBeNull();

    const res = await callback(tgApp, "telegram", `code=abc&state=${flow.state}`, flow.cookies);

    expect(location(res)).toBe("http://localhost:5173/account?signed-in-with=telegram");
    expect(loginWithProfile).toHaveBeenCalledWith("TELEGRAM", { providerId: "987654321", email: null, emailVerified: false });
    const tokenRequest = idp.tokenRequests[0]!;
    expect(tokenRequest.authorization).toBe(`Basic ${Buffer.from("123456789:tg-secret").toString("base64")}`);
    expect(tokenRequest.body.get("client_secret")).toBeNull();
  });

  it("keeps overlapping starts isolated from malformed, cancelled and replayed callbacks", async () => {
    idp.idToken = () => signToken({ sub: "fixture", id: 1234 }, "https://oauth.telegram.org", "123456789");
    const [first, second] = await Promise.all([start(tgApp, "telegram"), start(tgApp, "telegram")]);
    const jar = { ...first.cookies, ...second.cookies };
    expect(Object.keys(jar)).toHaveLength(2);
    expect((await callback(tgApp, "telegram", "code=fixture&state=unknown", jar)).cookies).toEqual([]);
    const cancelled = await callback(tgApp, "telegram", `error=access_denied&state=${first.state}`, jar);
    expect(location(cancelled)).toContain("OAUTH_DENIED");
    expect(cancelled.cookies.map(c => c.name)).toEqual([flowCookieName("telegram", first.state)]);
    expect((await callback(tgApp, "telegram", `code=replay&state=${first.state}`, jar)).cookies).toEqual([]);
    idp.challenge = second.authorizeUrl.searchParams.get("code_challenge")!;
    expect(location(await callback(tgApp, "telegram", `code=fixture&state=${second.state}`, jar))).toContain("signed-in-with=telegram");
    expect(idp.tokenRequests).toHaveLength(1);
    expect(await prisma.authIdentity.count({ where: { provider: "TELEGRAM" } })).toBe(1);
  });

  it("без клэйма id (профиль не передан) вход отклоняется", async () => {
    idp.idToken = () => signToken({ sub: "1234123412341234123" }, "https://oauth.telegram.org", "123456789");
    const flow = await start(tgApp, "telegram");
    const res = await callback(tgApp, "telegram", `code=abc&state=${flow.state}`, flow.cookies);
    expect(location(res)).toBe("http://localhost:5173/login?error=TELEGRAM_PROFILE_MISSING");
  });
});

async function prepareLink() {
  const user = await prisma.user.create({ data: {} });
  const sid = randomUUID();
  await prisma.sessionFamily.create({ data: { id: sid, userId: user.id, expiresAt: new Date(Date.now() + 180000) } });
  const proof = await prisma.identityProof.create({ data: { familyId: sid, target: "GOOGLE", purpose: "LINK",
    expiresAt: new Date(Date.now() + 180000) } });
  const access = await signAccessToken({ userId: user.id, role: "USER", sid });
  const begin = await app.inject({ method: "POST", url: "/api/auth/oauth/google/link", cookies: { vpn_at: access },
    headers: { "idempotency-key": randomUUID() }, payload: { confirmationId: proof.id } });
  expect(begin.statusCode).toBe(200);
  const url = new URL(begin.json().authorizeUrl);
  idp.challenge = url.searchParams.get("code_challenge")!;
  (idp as unknown as { nonce: string | null }).nonce = url.searchParams.get("nonce");
  return {
    sid, user, proof, query: `code=abc&state=${url.searchParams.get("state")}`,
    cookies: { vpn_at: access, ...Object.fromEntries(begin.cookies.map(c => [c.name, c.value])) },
  };
}

it("binds exactly once even if both callbacks carry the original browser cookie", async () => {
  idp.idToken = googleToken();
  const flow = await prepareLink();
  const responses = await Promise.all([callback(app, "google", flow.query, flow.cookies), callback(app, "google", flow.query, flow.cookies)]);
  expect(responses.map(location).sort()).toEqual([
    "http://localhost:5173/account/security?linked=google", "http://localhost:5173/login?error=OAUTH_STATE",
  ]);
  expect(idp.tokenRequests).toHaveLength(1);
  expect(await prisma.authIdentity.count({ where: { userId: flow.user.id } })).toBe(1);
  expect(createSession).not.toHaveBeenCalled();
});

it("refuses a stale callback after family revoke and rejects legacy GET link", async () => {
  const flow = await prepareLink();
  await prisma.sessionFamily.update({ where: { id: flow.sid }, data: { revokedAt: new Date() } });
  const response = await callback(app, "google", flow.query, flow.cookies);
  expect(location(response)).toBe("http://localhost:5173/account/security?error=UNAUTHENTICATED");
  expect(idp.tokenRequests).toHaveLength(0);
  expect((await app.inject({ url: "/api/auth/oauth/google/link" })).statusCode).toBe(404);
});

it("does not substitute a valid refresh token for expired access on a link callback", async () => {
  const flow = await prepareLink();
  const refresh = randomUUID();
  await prisma.session.create({ data: { userId: flow.user.id, familyId: flow.sid, liveFamilyId: flow.sid,
    tokenHash: sha256(refresh), expiresAt: new Date(Date.now() + 60_000) } });
  const expired = await new SignJWT({ sid: flow.sid, role: "USER" })
    .setProtectedHeader({ alg: "HS256" }).setSubject(flow.user.id)
    .setIssuer("vpn-shop").setAudience("vpn-shop:user").setIssuedAt().setExpirationTime(Math.floor(Date.now() / 1000) - 60)
    .sign(new TextEncoder().encode(env.JWT_SECRET!));
  const res = await callback(app, "google", flow.query, { ...flow.cookies, vpn_at: expired, vpn_rt: refresh });
  expect(location(res)).toContain("/account/security?error=UNAUTHENTICATED");
  expect(idp.tokenRequests).toHaveLength(0);
  expect(await prisma.authIdentity.count()).toBe(0);
});

it("rejects account switches without disturbing the new session", async () => {
  const flow = await prepareLink();
  const other = await createUser();
  const sid = randomUUID();
  await prisma.sessionFamily.create({ data: { id: sid, userId: other.id, expiresAt: new Date(Date.now() + 60_000) } });
  const token = await signAccessToken({ userId: other.id, role: "USER", sid });
  const res = await callback(app, "google", flow.query, { ...flow.cookies, vpn_at: token });
  expect(location(res)).toContain("/account/security?error=OAUTH_STATE");
  expect(idp.tokenRequests).toHaveLength(0);
  expect(await prisma.authIdentity.count()).toBe(0);
  expect((await prisma.sessionFamily.findUniqueOrThrow({ where: { id: sid } })).revokedAt).toBeNull();
});

it("requires fresh signed Telegram auth_time for Passkey reauth and keeps a guest flow intact", async () => {
  const enabled = env.PASSKEY_CUSTOMER_ENABLED;
  env.PASSKEY_CUSTOMER_ENABLED = true;
  try {
    const guest = await start(tgApp, "telegram");
    const user = await createUser();
    const sid = randomUUID();
    await prisma.authIdentity.create({ data: {
      userId: user.id, provider: "TELEGRAM", providerId: "12345", verifiedAt: new Date(),
    } });
    await prisma.sessionFamily.create({ data: { id: sid, userId: user.id, expiresAt: new Date(Date.now() + 60_000) } });
    const access = await signAccessToken({ userId: user.id, role: "USER", sid });
    const res = await tgApp.inject({ method: "POST", url: "/api/auth/oauth/reauth", cookies: { ...guest.cookies, vpn_at: access },
      payload: { method: "TELEGRAM", target: "EMAIL", purpose: "PASSKEY_ENROLL" } });
    expect(res.statusCode).toBe(202);
    const authorize = new URL(res.json().authorizeUrl);
    const state = authorize.searchParams.get("state")!;
    idp.challenge = authorize.searchParams.get("code_challenge")!;
    idp.idToken = () => signToken({ sub: "fixture", id: 12345 }, "https://oauth.telegram.org", "123456789");
    const jar = { ...guest.cookies, vpn_at: access, ...Object.fromEntries(res.cookies.map(c => [c.name, c.value])) };
    const completion = await callback(tgApp, "telegram", `code=fixture&state=${state}`, jar);
    expect(location(completion)).toContain("TELEGRAM_FRESH_PROOF_UNAVAILABLE");
    expect(completion.cookies.map(c => c.name)).toEqual([flowCookieName("telegram", state)]);
    expect(await prisma.identityProof.count()).toBe(0);
    expect((await prisma.oAuthFlow.findUniqueOrThrow({ where: { state: guest.state } })).consumedAt).toBeNull();
  } finally {
    env.PASSKEY_CUSTOMER_ENABLED = enabled;
  }
});

it("rejects a used or expired confirmation at link start under a different idempotency key", async () => {
  const flow = await prepareLink();
  const expired = await prisma.identityProof.create({ data: {
    familyId: flow.sid, target: "GOOGLE", purpose: "LINK", expiresAt: new Date(Date.now() - 1000),
  } });
  for (const confirmationId of [flow.proof.id, expired.id]) {
    const res = await app.inject({ method: "POST", url: "/api/auth/oauth/google/link", cookies: flow.cookies,
      payload: { confirmationId }, headers: { "idempotency-key": randomUUID() } });
    expect(res.statusCode).toBe(403);
  }
  expect(await prisma.oAuthFlow.count({ where: { familyId: flow.sid } })).toBe(1);
});

it.each(["fresh", "missing", "revoked", "occupied", "session"] as const)(
  "Telegram replacement uses fresh signed subject and rechecks the live family and policy: %s", async scenario => {
    const { initialIdentity } = await import("../auth/identity-policy");
    const user = await createUser();
    const sid = randomUUID();
    const expiresAt = new Date(Date.now() + 180_000);
    const original = await prisma.authIdentity.create({ data: {
      userId: user.id, provider: "TELEGRAM", providerId: "12345", verifiedAt: new Date(),
    } });
    if (scenario === "occupied") await prisma.authIdentity.create({ data: {
      userId: (await createUser()).id, provider: "TELEGRAM", providerId: "78901", verifiedAt: new Date(),
    } });
    await prisma.adminOperationalSettings.create({ data: { id: "default", identityRules: { ...initialIdentity, replaceTelegram: true } } });
    await prisma.sessionFamily.create({ data: { id: sid, userId: user.id, expiresAt } });
    const proof = await prisma.identityProof.create({ data: { familyId: sid, target: "TELEGRAM", purpose: "REPLACE", expiresAt } });
    const access = await signAccessToken({ userId: user.id, role: "USER", sid });
    const begin = await tgApp.inject({ method: "POST", url: "/api/auth/oauth/telegram/link", cookies: { vpn_at: access },
      headers: { "idempotency-key": randomUUID() }, payload: { confirmationId: proof.id, replace: true } });
    expect(begin.statusCode, begin.body).toBe(200);
    const url = new URL(begin.json().authorizeUrl);
    expect(url.searchParams.get("max_age")).toBe("0");
    idp.challenge = url.searchParams.get("code_challenge")!;
    const cookies = { vpn_at: access, ...Object.fromEntries(begin.cookies.map(c => [c.name, c.value])) };
    const query = "code=abc&state=" + url.searchParams.get("state");
    if (scenario === "revoked") await prisma.customerIdentityLimit.create({ data: { userId: user.id, denied: ["replaceTelegram"], version: 1 } });
    if (scenario === "session") await prisma.sessionFamily.update({ where: { id: sid }, data: { revokedAt: new Date() } });
    const second = Math.ceil(Date.now() / 1000);
    await new Promise(resolve => setTimeout(resolve, Math.max(0, second * 1000 - Date.now() + 5)));
    idp.idToken = () => signToken({ sub: "fixture", id: 78901, ...(scenario !== "missing" && { auth_time: second }) },
      "https://oauth.telegram.org", "123456789");
    const response = await callback(tgApp, "telegram", query, cookies);
    expect(location(response)).toContain(scenario === "fresh" ? "linked=telegram" : "error=");
    expect((await prisma.authIdentity.findUniqueOrThrow({ where: { id: original.id } })).providerId)
      .toBe(scenario === "fresh" ? "78901" : "12345");
    expect(location(await callback(tgApp, "telegram", query, cookies))).toContain("OAUTH_STATE");
  });

it.each([
  { replace: false, same: true, link: true, replacement: false, allowed: true },
  { replace: false, same: false, link: true, replacement: false, allowed: false },
  { replace: true, same: true, link: false, replacement: true, allowed: false },
  { replace: true, same: false, link: false, replacement: true, allowed: true },
  { replace: true, same: true, link: true, replacement: true, allowed: false },
] as const)("detached Telegram uses independent LINK/REPLACE permissions: %j", async scenario => {
  const { initialIdentity } = await import("../auth/identity-policy");
  const user = await createUser();
  const sid = randomUUID();
  const expiresAt = new Date(Date.now() + 180_000);
  const original = await prisma.authIdentity.create({ data: {
    userId: user.id, provider: "TELEGRAM", providerId: "12345",
    verifiedAt: new Date(), loginDetached: true,
  } });
  await prisma.adminOperationalSettings.create({ data: { id: "default", identityRules: {
    ...initialIdentity, linkTelegram: scenario.link, replaceTelegram: scenario.replacement,
  } } });
  await prisma.sessionFamily.create({ data: { id: sid, userId: user.id, expiresAt } });
  const proof = await prisma.identityProof.create({ data: {
    familyId: sid, target: "TELEGRAM", purpose: scenario.replace ? "REPLACE" : "LINK", expiresAt,
  } });
  const access = await signAccessToken({ userId: user.id, role: "USER", sid });
  const begin = await tgApp.inject({ method: "POST", url: "/api/auth/oauth/telegram/link", cookies: { vpn_at: access },
    headers: { "idempotency-key": randomUUID() }, payload: { confirmationId: proof.id, replace: scenario.replace } });
  expect(begin.statusCode, begin.body).toBe(200);
  const url = new URL(begin.json().authorizeUrl);
  idp.challenge = url.searchParams.get("code_challenge")!;
  const cookies = { vpn_at: access, ...Object.fromEntries(begin.cookies.map(c => [c.name, c.value])) };
  const query = "code=abc&state=" + url.searchParams.get("state");
  const second = Math.ceil(Date.now() / 1000);
  await new Promise(resolve => setTimeout(resolve, Math.max(0, second * 1000 - Date.now() + 5)));
  idp.idToken = () => signToken({ sub: "fixture", id: scenario.same ? 12345 : 78901, auth_time: second },
    "https://oauth.telegram.org", "123456789");
  const response = await callback(tgApp, "telegram", query, cookies);
  expect(location(response)).toContain(scenario.allowed ? "linked=telegram" : "error=PROVIDER_ALREADY_LINKED");
  const current = await prisma.authIdentity.findUniqueOrThrow({ where: { id: original.id } });
  expect(current.loginDetached).toBe(!scenario.allowed);
  expect(current.providerId).toBe(scenario.allowed && !scenario.same ? "78901" : "12345");
  expect(location(await callback(tgApp, "telegram", query, cookies))).toContain("OAUTH_STATE");
});

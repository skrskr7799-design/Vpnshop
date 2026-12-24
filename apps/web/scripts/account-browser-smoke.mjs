import { captureContextualState } from "../../../scripts/capture-contextual-state.mjs";
// Run with node >=22 and a local Chromium after building @vpn/web.
// All backend responses are synthetic; the browser uses the real bundled client.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { launchChromium } from "../../../scripts/smoke-chromium.mjs";
import { serveAsset, visualQa } from "../../../scripts/visual-qa.mjs";
import { verifyMobileCommandDeck } from "../../../scripts/smoke-mobile-sidebar.mjs";
import { focusGenesisField, releaseGenesisFocus } from "../../../scripts/smoke-genesis-focus.mjs";
import { captureAtelierNavigation } from "../../../scripts/atelier-fast-browser.mjs";
import { verifyComposerMotion } from "../../../scripts/smoke-composer-motion.mjs";
import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const requireApi = createRequire(new URL("../../api/package.json", import.meta.url));
const { generateRegistrationOptions, verifyRegistrationResponse, generateAuthenticationOptions, verifyAuthenticationResponse } =
  requireApi("@simplewebauthn/server");

const dist = resolve(import.meta.dirname, "../dist");
const profile = await mkdtemp(join(tmpdir(), "mzt-browser-smoke-"));
const now = new Date().toISOString();
const later = new Date(Date.now() + 30 * 86_400_000).toISOString();
const soon = new Date(Date.parse(now) + 2 * 86_400_000).toISOString();
const url = "https://links.example.invalid/s/synthetic-secret";
const payload = "<img src=x onerror=window.__supportUnsafe=true>";
const emailToken = "synthetic-email-token";
const user = { id: "synthetic-user", email: "test@example.invalid", role: "USER", mztName: "Roman_With_24_Characters" };
const sessionId = "synthetic-browser-session";
let signedIn = true;
let noticeRead = false;
let marketingConsent = false;
let profileVariant = "default";
let loginMethod = "email";
let loginOutcome = "invalid";
let loginRequests = 0;
let registrationRequests = 0;
let nameChecks = 0;
let nameAvailability = { available: true, panel: "CHECKED" };
let nameAvailabilityFailure = false;
let slowNameCompleted = false;
let emptyCatalog = false;
let failCatalog = false;
let slowCatalog = false;
let holdRenewalPreview = false;
let checkoutKeys = [];
let history = [];
let ticket;
let failLogout = true;
let slowLogout = false;
let logoutRequests = 0;
let subscriptionState = "ACTIVE";
let unlimitedScenario = null;
let longOrderRecord = false;
let spatialOrderFixture = false;
let orderFinanceVisual = false;
const longOrderName = "MZT Corporate International Extended Subscription";
let registeredDevices = 1;
let holdInitialDevices = false;
let failRegisteredDevices = false;
let deviceRequests = 0;
let managementCalls=0, managementKey, managementBody, managementAction, failManagementRead=false;
let holdManagementResponse;
let accessRequests = 0;
let holdAccessResponse = false, completedAccessResponses = 0;
let slowOverview = false;
let longSessionFacts = false;
let otherSessionFixture = false;
let holdOpeningSession = false;
let oauthEnabled = false;
let telegramOnly = false;
let mailEnabled = true;
let productState;
let reminderPaymentsEnabled = false;
let verifiedReads = 0;
let passkeysEnabled = false;
let webauthnOrigin;
let registration;
let assertion;
let browserKey;
const proofId = "f5d64097-b059-4025-a934-6adb35425289";
async function jsonBody(req) {
  const parts = [];
  for await (const chunk of req) parts.push(chunk);
  return JSON.parse(Buffer.concat(parts).toString());
}

const price = { amountMinor: 10000, currency: "RUB" };
const offer = { id: "offer-smoke", name: "MZT Smoke", durationMonths: 1, deviceLimit: 3, price };
const visualOffers = [offer, { ...offer, name: "MZT · 3 месяца", id: "offer-3", durationMonths: 3, deviceLimit: 5,
  price: { amountMinor: 27000, currency: "RUB" } }, { ...offer, name: "MZT · 6 месяцев", id: "offer-6", durationMonths: 6, deviceLimit: 7,
  price: { amountMinor: 49000, currency: "RUB" } }];
const snapshot = { ...offer, snapshottedAt: now, expiresAt: later };
const order = { id: "order-smoke", orderState: "OPEN", moneyStatus: "WAITING", deliveryStatus: "NOT_REQUESTED",
  createdAt: now, expiresAt: later, snapshot, allowedChannels: [], canStartPayment: false, refunds: [] };
const period = { id: "period-smoke", kind: "PURCHASE", deviceLimit: 3, startAt: now, endAt: later, effectiveEndAt: later, snapshot, adjustments: [] };
const page = items => ({ items, nextCursor: null });
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json", ".png": "image/png" };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, "http://127.0.0.1").pathname;
  if (!path.startsWith("/api/")) {
    const storefrontFiles = ["/manifest.webmanifest", "/mzt-sw.js", "/mzt-icon-192.png", "/mzt-icon-512.png"];
    const filename = path.startsWith("/assets/") || storefrontFiles.includes(path) ? join(dist, path) : join(dist, "index.html");
    try {
      serveAsset(req, res, mime[extname(filename)] ?? "application/octet-stream", filename, await readFile(filename), { pwa: true });
    } catch { res.writeHead(404).end(); }
    return;
  }
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  const json = (body, status = 200) => res.writeHead(status).end(JSON.stringify(body));
  if (path === "/api/config") {
    if (!productState) return json({}, 404);
    return json({ version: 1, product: { brandName: "Компания «Магазин связи» · Длинное название для проверки интерфейса",
      supportEmail: "support-team-with-long-address@example.invalid", legalTermsUrl: "https://example.invalid/terms",
      legalRefundUrl: "https://example.invalid/refunds", legalPrivacyUrl: "https://example.invalid/privacy" },
    availability: { registration: false, payments: reminderPaymentsEnabled, support: false, maintenance: productState === "maintenance",
      google: false, telegram: false } });
  }
  if (path === "/api/auth/name/availability") {
    nameChecks++;
    let body = "";
    for await (const chunk of req) body += chunk;
    if (JSON.parse(body).name === "SlowTakenName") {
      await delay(2200);
      slowNameCompleted = true;
      if (!res.destroyed) return json({ available: false, panel: "CHECKED" });
      return;
    }
    if (nameAvailabilityFailure) return json({ error: { code: "UNKNOWN" } }, 503);
    return json(nameAvailability);
  }
  if (path === "/api/auth/me") {
    for (let i = 0; holdOpeningSession && i < 200; i++) await delay(50);
    const profileUser = profileVariant === "verified" ? { ...user, emailVerified: true } :
      profileVariant === "no-email" ? { ...user, email: null, emailVerified: false } :
      profileVariant === "no-name" ? { ...user, mztName: null } : user;
    return signedIn ? json({ user: profileUser, sessionId, loginMethod }) : json({ error: { code: "UNAUTHENTICATED" } }, 401);
  }
  if (path === "/api/auth/login") {
    req.resume();
    loginRequests++;
    if (loginOutcome === "invalid") return json({ error: { code: "INVALID_CREDENTIALS" } }, 401);
    signedIn = loginOutcome === "confirmed";
    return json({ user, sessionId });
  }
  if (path === "/api/auth/refresh") return json({ error: { code: "INVALID_SESSION" } }, 401);
  if (path === "/api/auth/oauth/providers") return json({ providers: { google: oauthEnabled && !telegramOnly, telegram: oauthEnabled }, emailAvailable: mailEnabled });
  if (path === "/api/auth/register") {
    registrationRequests++;
    req.resume();
    return json({ ok: true, emailAvailable: mailEnabled, registrationReference: "b1d28ae0-4b81-483d-809f-a38d76b7e125" });
  }
  if (["/api/auth/forgot-password", "/api/auth/resend-verification"].includes(path)) { req.resume(); return json({ ok: true, emailAvailable: mailEnabled }); }
  if (["/api/auth/reset-password", "/api/auth/verify-email"].includes(path)) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    assert.equal(JSON.parse(Buffer.concat(chunks)).token, emailToken);
    return res.writeHead(204).end();
  }
  if (path === "/api/auth/logout") {
    logoutRequests++;
    if (slowLogout) await delay(800);
    if (failLogout) { failLogout = false; return json({ error: { code: "INTERNAL" } }, 503); }
    signedIn = false;
    return res.writeHead(204).end();
  }
  const anonymousPasskey = ["/api/auth/passkeys/capability", "/api/auth/passkeys/login/options", "/api/auth/passkeys/login/finish"].includes(path);
  if (!anonymousPasskey && (!signedIn || req.headers["x-mzt-session"] !== sessionId)) return json({ error: { code: "UNAUTHENTICATED" } }, 401);
  if (path === "/api/auth/oauth/identities") return json({ providers: ["EMAIL"], identities: [{ provider: "EMAIL", verified: true, usable: true, canUnlink: false }] });
  if (path === "/api/auth/oauth/reauth") return json(req.method === "POST" && passkeysEnabled ?
    { confirmationId: proofId } : { confirmations: [] });
  if (path === "/api/auth/passkeys/capability") return json({ enabled: passkeysEnabled });
  if (path === "/api/auth/passkeys") return json({ items: browserKey ? [{ id: proofId, label: browserKey.label, createdAt: now, lastUsedAt: null }] : [] });
  if (passkeysEnabled && path === "/api/auth/passkeys/register/options") {
    const body = await jsonBody(req);
    if (body.confirmationId !== proofId) return json({}, 403);
    registration = await generateRegistrationOptions({ rpID: "localhost", rpName: "MZT test", userName: "fixture",
      userID: new Uint8Array(32).fill(7), attestationType: "none", authenticatorSelection: { residentKey: "required", userVerification: "required" } });
    return json({ flowId: proofId, options: registration });
  }
  if (passkeysEnabled && path === "/api/auth/passkeys/register/finish") {
    const input = await jsonBody(req);
    try {
      const result = await verifyRegistrationResponse({ response: input.response, expectedChallenge: registration.challenge,
        expectedOrigin: webauthnOrigin, expectedRPID: "localhost", requireUserVerification: true });
      if (!result.verified || input.flowId !== proofId) return json({}, 401);
      browserKey = { ...result.registrationInfo.credential, label: input.label };
      return json({});
    } catch { return json({ error: { code: "PASSKEY_FAILED" } }, 401); }
  }
  if (passkeysEnabled && path === "/api/auth/passkeys/login/options") {
    assertion = await generateAuthenticationOptions({ rpID: "localhost", userVerification: "required" });
    return json({ flowId: proofId, options: assertion });
  }
  if (passkeysEnabled && path === "/api/auth/passkeys/login/finish") {
    const input = await jsonBody(req);
    try {
      const result = await verifyAuthenticationResponse({ response: input.response, expectedChallenge: assertion.challenge,
        expectedOrigin: webauthnOrigin, expectedRPID: "localhost", credential: browserKey,
        requireUserVerification: true });
      if (!result.verified || input.flowId !== proofId || !input.response.response.userHandle) return json({}, 401);
      loginMethod = "passkey";
      signedIn = true;
      return json({ sessionId });
    } catch { return json({ error: { code: "PASSKEY_FAILED" } }, 401); }
  }
  if (path === "/api/auth/sessions") return json({ sessions: [{ id: sessionId, device: "RAW_USER_AGENT_FIXTURE", current: true,
    createdAt: now, lastSeenAt: now, expiresAt: later, ...(longSessionFacts ? {loginMethod:"PASSKEY"} : {}), client: { deviceType: "mobile", browser: longSessionFacts ? "SyntheticBrowserWithAVeryLongNameWithoutSpaces" : "Safari", os: "iOS" },
    network: { prefix: longSessionFacts ? "2001:db8:1234:5678::/64" : "203.0.113.0/24", source: "session_issue_or_refresh", approximateCity: null } },
    ...(otherSessionFixture ? [{id:"cwa-other-session",current:false,createdAt:now,lastSeenAt:now,expiresAt:later,
      client:{deviceType:"desktop",browser:"Firefox",os:"Linux"}}] : [])] });
  if (path === "/api/plans") {
    for (let i = 0; slowCatalog && i < 200; i++) await delay(50);
    if (failCatalog) return json({ error: { code: "INTERNAL" } }, 503);
    return json({ offers: emptyCatalog ? [] : process.env.MZT_VISUAL_DIR ? visualOffers : [offer], asOf: now });
  }
  if (path === "/api/orders" && req.method === "POST") {
    checkoutKeys.push(req.headers["idempotency-key"]);
    if (checkoutKeys.length === 1) return json({ error: { code: "INTERNAL" } }, 503);
    return json({ orderId: order.id }, 201);
  }
  if(path==="/api/orders" && spatialOrderFixture)return json(page([order,...Array.from({length:6},(_,i)=>({...order,id:"spatial-extra-"+i}))]));
  if (path === "/api/orders") return json(page(subscriptionState !== "EMPTY" && checkoutKeys.length > 1 ? [longOrderRecord ? {...order, moneyStatus:"PARTIAL_REFUND", snapshot:{...snapshot, name:longOrderName, price:{amountMinor:124999000,currency:"RUB"}}} : order] : []));
  if (path === "/api/orders/order-smoke") return json(orderFinanceVisual ? {...order,moneyStatus:"PARTIAL_REFUND",refunds:[{id:"refund-web-1",amountMinor:1000,currency:"RUB",confirmedAt:now}]} : order);
  if (path === "/api/orders/order-smoke/payments") return json(page([{ id: "attempt-local", status: orderFinanceVisual ? "SUCCEEDED" : "UNKNOWN",
    updatedAt: now, confirmedCaptures: orderFinanceVisual ? [{id:"capture-web-1",amountMinor:10000,currency:"RUB",confirmedAt:now}] : [] }]));
  if (path === "/api/me/notices/preferences") {
    if (req.method === "POST") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks));
      assert.equal(typeof body.marketing, "boolean");
      marketingConsent = body.marketing;
    }
    return json({ marketing: marketingConsent });
  }
  if (path === "/api/me/notices/unread") return json({ unread: noticeRead ? 0 : 1 });
  if (path === "/api/me/notices") return json(page([{ id: "fixture-notice", title: "Сервисное обновление",
    body: "Проверка сообщения", createdAt: now, readAt: noticeRead ? now : null }]));
  if (path === "/api/me/notices/fixture-notice/read" && req.method === "POST") {
    noticeRead = true;
    return res.writeHead(204).end();
  }
  if (path === "/api/me/subscription/management") {
    if (req.method==="POST") {
      const input=await jsonBody(req);managementCalls++;
      if (managementCalls===1) { managementKey=req.headers["idempotency-key"];managementBody=input;await holdManagementResponse;return json({error:{code:"UNAVAILABLE"}},503); }
      assert.equal(req.headers["idempotency-key"],managementKey);assert.deepEqual(input,managementBody);
      if(managementCalls===2) return json({error:{code:"PANEL_ACCESS_PENDING"}},409);
      managementAction={id:"synthetic-access-action",kind:input.kind,status:"QUEUED",createdAt:now,updatedAt:now};
      failManagementRead=true;return json(managementAction,202);
    }
    if(failManagementRead) {failManagementRead=false;return json({error:{code:"UNAVAILABLE"}},503);}
    return json({enabled:true,linkAllowed:true,remaining:2,version:now,actions:managementAction?[managementAction]:[]});
  }
  if (path === "/api/me/subscription/devices") {
    deviceRequests++;
    for (let i = 0; holdInitialDevices && i < 200; i++) await delay(50);
    if (failRegisteredDevices) return json({ error: { code: "UNAVAILABLE" } }, 503);
    return json({ total: registeredDevices, limit: 3, items: registeredDevices ? [{ selector: "a".repeat(64), platform: "Android", model: "Synthetic device", registeredAt: now, updatedAt: now }] : [] });
  }
  if (path === "/api/me/subscription/renewal") {
    for (let i = 0; holdRenewalPreview && i < 200; i++) await delay(50);
    return json({ estimatedEndAt: later });
  }
  if (path === "/api/me/subscription") {
    for (let i = 0; slowOverview && i < 200; i++) await delay(50);
    if (subscriptionState === "ERROR") return json({ error: { code: "INTERNAL" } }, 503);
    const unlimited = subscriptionState === "UNLIMITED";
    const scenario = unlimited ? unlimitedScenario : null;
    const active = unlimited || ["ACTIVE", "EXPIRING", "WAITING"].includes(subscriptionState);
    const end = unlimited ? "2101-01-02T01:00:00.000Z" : subscriptionState === "EXPIRING" ? soon : later;
    return json({ serverTime: now, subscription: subscriptionState === "EMPTY" ? null : {
      rightStatus: scenario?.rightStatus ?? (active ? "ACTIVE" : subscriptionState),
      currentPeriod: active ? { ...period, endAt: end, effectiveEndAt: end, ...scenario?.period } : null,
      termType: unlimited ? "UNLIMITED" : active ? "FINITE" : null, coverageEndsAt: active ? end : null, paidThroughAt: later,
      ...(scenario?.linkAllowed !== undefined && { linkAllowed: scenario.linkAllowed }),
      delivery: { status: scenario?.delivery ?? (subscriptionState === "WAITING" ? "WAITING" : active ? "READY" : "EXPIRED"),
        observedAt: now, observationFresh: scenario?.fresh ?? active },
    } });
  }
  if (path === "/api/me/subscription/periods") return json(page([period]));
  if (path === "/api/me/subscription/access") {
    accessRequests++;
    for(let i=0;holdAccessResponse&&i<200;i++)await delay(50);
    completedAccessResponses++;
    return json({subscriptionUrl:url});
  }
  if (path === "/api/me/support/cases" && req.method === "GET") return json(page(ticket ? [ticket] : []));
  if (path.endsWith("/read") && req.method === "POST") {
    req.resume();
    verifiedReads++;
    ticket.unread = 0;
    return res.writeHead(204).end();
  }
  if (path.startsWith("/api/me/support/cases") && req.method === "POST") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { message, orderId, subject, action } = JSON.parse(Buffer.concat(chunks));
    if (action === "close") {
      ticket.status = "CLOSED";
      return json({ case: ticket });
    }
    ticket ??= { subject, unread: 1, id: "case-smoke", orderId, category: "PAYMENT", status: "OPEN", createdAt: now, updatedAt: now };
    const entry = { id: String(history.length), author: "CUSTOMER", text: message, createdAt: now };
    history = [entry, ...history];
    return json({ case: ticket, message: entry }, 201);
  }
  if (path === "/api/me/support/cases/case-smoke") return json({ case: ticket, readThrough: now, messages: page(history), history: page([]) });
  return json({ error: { code: "NOT_FOUND" } }, 404);
});

let chromium;
try {
  browserSmoke: {
  await readFile(join(dist, "index.html"));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  chromium = await launchChromium(profile);
  const { ws } = chromium;
  let sequence = 0;
  const calls = new Map();
  const requests = [];
  ws.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    if (message.method === "Network.requestWillBeSent") requests.push(message.params.request.url);
    const call = calls.get(message.id);
    if (call) { calls.delete(message.id); call(message); }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    calls.set(id, response => response.error ? reject(new Error(response.error.message)) : resolve(response.result));
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    let response;
    try { response = await send("Runtime.evaluate", { expression, returnByValue: true }); }
    catch (error) { throw new Error("Chromium evaluation failed: " + expression, { cause: error }); }
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description);
    return response.result.value;
  };
  async function until(expression) {
    for (let i = 0; i < 100; i++) {
      if (await evaluate(expression)) return;
      await delay(50);
    }
    throw new Error("Missing expected UI state at " + await evaluate("location.pathname") + ": " + expression);
  }
  const text = value => "Boolean(document.body?.innerText.includes(" + JSON.stringify(value) + "))";
  async function click(value) {
    const target = `[...document.querySelectorAll("a,button")].find(e => e.checkVisibility() && !e.disabled && !e.closest("[inert]") &&
      (!document.querySelector("dialog[open]") || e.closest("dialog[open]") === [...document.querySelectorAll("dialog[open]")].at(-1))
      && e.textContent.trim() === ${JSON.stringify(value)})`;
    // The route heading may be ready before an API-backed action is rendered.
    await until(`(() => { const control = ${target}; if (!control) return false; control.click(); return true; })()`);
  }
  const openDeck = async () => {
    await until('(()=>{const b=document.querySelector(".mz-deck-more");return Boolean(b?.checkVisibility()&&!document.querySelector("dialog[open]")&&!document.querySelector(".mz-deck-clip").getAnimations().some(a=>a.playState==="running"||a.pending));})()');
    if (await evaluate('document.querySelector(".mz-deck-more").getAttribute("aria-expanded")!=="true"')) {
      await evaluate('document.querySelector(".mz-deck-more").click()');
    }
    await until('document.querySelector(".mz-command-deck")?.dataset.open==="true"&&Boolean(document.querySelector("#account-main").closest("[inert]"))');
  };
  const menu = async value => {
    await openDeck();
    const destination = await evaluate("(()=>{const b=[...document.querySelectorAll('.mz-deck-clip a,.mz-deck-profile button')].find(e=>e.textContent.trim()==="+JSON.stringify(value)+");return b?{href:b.getAttribute('href')}:null;})()");
    assert.ok(destination, "Missing client deck destination "+value);
    await until("(()=>{const b=[...document.querySelectorAll('.mz-deck-clip a,.mz-deck-profile button')].find(e=>e.textContent.trim()==="+JSON.stringify(value)+"&&!e.closest('[inert]')&&e.checkVisibility());if(!b)return false;b.scrollIntoView({block:'nearest',behavior:'instant'});b.click();return true;})()");
    if(destination.href) await until('location.pathname==='+JSON.stringify(destination.href)+'&&document.querySelector(".mz-command-deck")?.dataset.open==="false"&&!document.querySelector("#account-main").closest("[inert]")');
  };
  const fit = () => until("Boolean(document.documentElement && document.documentElement.scrollWidth <= innerWidth)");
  const contextualShot=(name,selector)=>captureContextualState({site:"web",name,selector,send,evaluate});
  const fillAuth = values => evaluate(`for (const [name,value] of ${JSON.stringify(Object.entries(values))}) {
    const input = document.querySelector("[name=" + name + "]");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
    input.dispatchEvent(new Event("input", {bubbles:true}));
  }`);
  await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  holdInitialDevices = true;
  await send("Page.navigate", { url: origin + "/account" });
  await until(text("Лимит устройств: 3"));
  await until("document.fonts.status === 'loaded'");
  await until('Boolean(document.querySelector(".mzt-hero-devices") && document.querySelector(".mzt-subscription-summary__actions") && document.querySelector(".mzt-overview-connection"))');
  const heroSlots = '(() => [".mzt-hero-devices",".mzt-hero-devices .mz-tooltip",".mzt-subscription-summary__actions",".mzt-overview-connection"].map(selector=>{const r=document.querySelector(selector).getBoundingClientRect();return [r.x,r.y,r.width,r.height];}))()';
  const beforeDeviceCount = await evaluate(heroSlots);
  assert.ok(await evaluate('(() => { const links=[...document.querySelectorAll("link[rel=preload][as=font]")]; return links.length===2 && links.every(l=>l.crossOrigin==="anonymous" && new URL(l.href).origin===location.origin && performance.getEntriesByName(l.href).length>0); })()'), "Both local font preloads are used");
  holdInitialDevices = false;
  await until(text("Зарегистрировано устройств: 1 из 3"));
  const afterDeviceCount = await evaluate(heroSlots);
  assert.ok(beforeDeviceCount.every((rect,i)=>rect.every((value,k)=>Math.abs(value-afterDeviceCount[i][k])<1)), "Real registered-device response keeps hero action and following card stationary: "+JSON.stringify({beforeDeviceCount,afterDeviceCount}));
  await fit();
  console.log("MZT dashboard: early local fonts and stable device-count handoff");
  await verifyMobileCommandDeck({ send, evaluate, until, rail: ".mzt-rail", main: "#account-main" });
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll(".mz-deck-bar a"),a=>[a.getAttribute("href"),a.textContent.trim()])'), [["/account","Главная"],["/account/subscription","Подписка"],["/account/support","Поддержка"]]);
  for (const [width,height] of [[320,800],[375,800],[430,440],[768,900]]) {
    await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:true});
    await fit();
    assert.ok(await evaluate('(()=>{const top=document.querySelector(".mzt-top"),brand=top.querySelector(".mz-brand-home").getBoundingClientRect(),bounds=top.getBoundingClientRect(),notice=top.querySelector(".mzt-notice-link").getBoundingClientRect(),link=top.querySelector(".mzt-quick-connect"),quick=link.getBoundingClientRect();return Math.abs((brand.left+brand.right-bounds.left-bounds.right)/2)<=1&&notice.width===44&&notice.height===44&&quick.width===44&&quick.height===44&&Math.abs(quick.top-notice.top)<=1&&Math.abs((quick.left-bounds.left)-(bounds.right-notice.right))<=1&&quick.right<=brand.left&&brand.right<=notice.left&&link.getAttribute("href")==="/account/connect"&&link.getAttribute("aria-label")==="Подключение"&&!link.hasAttribute("aria-current")&&!top.querySelector(".mz-mobile-menu")&&!document.querySelector(".mz-mobile-sidebar,.mz-mobile-nav");})()'), "Symmetric client header, exact Quick Connect and notification targets at "+width);
  }
  await send("Emulation.setDeviceMetricsOverride",{width:1024,height:800,deviceScaleFactor:1,mobile:false});
  await until('!document.querySelector(".mzt-quick-connect").checkVisibility()&&document.querySelector(".mzt-rail a[href=\\\"/account/connect\\\"]").checkVisibility()');
  await send("Emulation.setDeviceMetricsOverride",{width:360,height:800,deviceScaleFactor:1,mobile:true});
  await until('document.querySelector(".mzt-quick-connect").checkVisibility()');
  await openDeck();
  assert.ok(await evaluate('Boolean(document.querySelector(".mzt-quick-connect").closest("[inert]"))'), "Quick Connect is inaccessible behind the open modal deck");
  const deckPaths=await evaluate('Array.from(document.querySelectorAll(".mz-deck-groups a"),a=>a.getAttribute("href"))');
  assert.equal(deckPaths[0],"/account/connect","Connection comes first in expanded deck");
  assert.deepEqual([...deckPaths].sort(),["/account","/account/connect","/account/notices","/account/orders","/account/plans","/account/security","/account/subscription","/account/support"].sort());
  await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  await until('document.querySelector(".mz-command-deck").dataset.open==="false"&&!document.querySelector("#account-main").closest("[inert]")');
  if (process.argv.includes("--atelier-fast")) {
    await captureAtelierNavigation({site:"web",send,evaluate,until,rail:".mzt-rail"});
    const before=accessRequests;
    await evaluate('document.querySelector(".mzt-quick-connect").click()');
    await until('location.pathname==="/account/connect"&&document.querySelector(".mzt-quick-connect").getAttribute("aria-current")==="page"');
    await until(text("Выберите платформу"));
    assert.equal(accessRequests,before,"Fast Quick Connect does not expose credentials");
    assert.ok(await evaluate('!document.querySelector(".mzt-private,.mzt-qr")'));
    console.log("Atelier Fast web: real shell, Quick Connect and shared navigation checks");
    break browserSmoke;
  }
  await evaluate(`document.querySelector('button[aria-label="Как рассчитан срок"]').click()`);
  await until('Boolean(document.querySelector("[role=tooltip]:popover-open"))');
  assert.ok(await evaluate('["above", "below"].includes(document.querySelector("[role=tooltip]:popover-open").dataset.placement)'));
  assert.ok(await evaluate('(() => { const r = document.querySelector("[role=tooltip]:popover-open").getBoundingClientRect(); return r.left >= 7 && r.right <= innerWidth - 7 && r.top >= 0 && r.bottom <= innerHeight + 1; })()'), "Tooltip fits the current viewport");
  await evaluate(`document.querySelector('button[aria-label="Как рассчитан срок"]').focus()`);
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await until('!document.querySelector("[role=tooltip]:popover-open")');
  assert.equal(accessRequests, 0);
  assert.equal(await evaluate(text(url)), false);
  await evaluate(`document.querySelector(".mz-deck-bar a[href='/account/subscription']").click()`);
  await until(text("Состояние подписки"));
  await until(text("История подписки"));
  await until(`(() => {
    const card=document.querySelector(".mz-record-list .mz-record-card");
    return card?.querySelector(".mz-record-id")?.textContent.includes("period-s") &&
      card.querySelector(".mz-record-status .mz-semantic-status[data-tone=neutral] .mz-semantic-status__label")?.textContent==="Текущий период" &&
      !card.querySelector(".mz-record-action a");
  })()`);
  await until('document.querySelector(".mz-deck-bar a[aria-current=page]")?.getAttribute("href")==="/account/subscription"&&document.querySelector(".mz-deck-groups a[aria-current=page]")?.getAttribute("href")==="/account/subscription"');
  assert.equal(await evaluate(text("Периоды подписки")), false);
  await evaluate(`document.querySelector(".mz-deck-bar a[href='/account']").click()`);
  await until(text("Roman_With_24_Characters"));
  await menu("Тарифы");
  await until('document.querySelector(".mz-deck-more").dataset.current==="true"&&document.querySelector(".mz-deck-groups a[aria-current=page]")?.getAttribute("href")==="/account/plans"');
  await until(text("Выбрать"));
  const catalogOffer = await evaluate(`(()=>{const card=document.querySelector('.mzt-catalog [data-offer-card="catalog"]');return card?{
    name:card.querySelector("h2").textContent, price:card.querySelector(".mzt-price").textContent.replace(/\\s/g," "),
    terms:card.querySelector("p.mz-muted").textContent.replace(/\\s/g," "), button:card.querySelector("button").type,
    disabled:card.querySelector("button").disabled, grid:getComputedStyle(card).display
  }:null;})()`);
  assert.deepEqual(catalogOffer,{name:offer.name,price:"100,00 ₽",terms:"1 мес. · до 3 устройств",button:"button",disabled:false,grid:"grid"});
  assert.ok(await evaluate('document.querySelector(".mz-command-deck").dataset.open==="false"&&!document.querySelector("#account-main").closest("[inert]")'), "Deck releases the workspace on route navigation");
  await evaluate('[...document.querySelectorAll("button")].find(button => button.textContent.trim() === "Выбрать").focus()');
  await click("Выбрать");
  await until(text("Создать заказ"));
  await fit();
  assert.deepEqual(await evaluate(`(() => [...document.querySelectorAll("dialog[open] .mz-record-facts > .mz-record-fact")].map(row=>[row.querySelector("dt").textContent,row.querySelector("dd").textContent.replace(/\\s/g," ")]))()`), [["Итого","100,00 ₽"],["Срок","1 мес."],["Устройства","До 3"]], "Checkout uses exact shared facts without invented savings");
  await contextualShot("pp03-checkout-priority","dialog[open]");
  await send("Accessibility.enable");
  const { nodes } = await send("Accessibility.getFullAXTree");
  assert.ok(nodes.some(node => node.role?.value === "dialog" && node.name?.value === "Проверьте условия"));
  for (const key of ["Tab", "Tab", "Tab", "Tab"]) {
    await send("Input.dispatchKeyEvent", { type: "keyDown", key, code: key, windowsVirtualKeyCode: 9 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, windowsVirtualKeyCode: 9 });
    assert.ok(await evaluate("document.activeElement === document.body || Boolean(document.activeElement.closest('dialog[open]'))"));
  }
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await until("document.activeElement.textContent.trim() === 'Выбрать' && !document.querySelector('dialog[open]')");
  await click("Выбрать");
  await until(text("Создать заказ"));
  await click("Создать заказ");
  await until(text("Результат не подтверждён"));
  assert.ok(await evaluate('Boolean(document.querySelector("dialog[open] .mz-quiet-signal[data-tone=waiting] svg"))'), "Unknown checkout outcome is not shown as confirmed failure");
  await click("Повторить тот же запрос");
  await until(text("Оплата сейчас недоступна"));
  // The order money projection and the individual payment attempt are independent fixtures.
  await until(`(() => {
    const state = document.querySelector(".mzt-history-list .mz-semantic-status[data-tone=attention][data-known=true]");
    return state?.querySelector(".mz-semantic-status__label")?.textContent === "Уточняется" && Boolean(state.querySelector("svg"));
  })()`);
  assert.ok(await evaluate(`(() => {
    const facts = document.querySelector("dl.mz-record-facts");
    const money = [...(facts?.querySelectorAll(":scope > .mz-record-fact") ?? [])]
      .find(row => row.querySelector(":scope > dt")?.textContent === "Оплата")?.querySelector(":scope > dd");
    const state = money?.querySelector(".mz-semantic-status[data-tone=waiting][data-known=true]");
    return state?.querySelector(".mz-semantic-status__label")?.textContent === "Ждёт оплаты" && Boolean(state.querySelector("svg"));
  })()`), "Order money is independently waiting while the payment attempt is unknown");
  assert.ok(checkoutKeys[0] && checkoutKeys[0] === checkoutKeys[1]);
  await click("Помощь с заказом");
  await until(text("Новое обращение"));
  await fit();
  for (const [width,height] of [[320,480],[375,550]]) {
    await send("Emulation.setDeviceMetricsOverride", {width,height,deviceScaleFactor:1,mobile:true});
    await until('(() => { const d=document.querySelector("dialog[open].mzt-ticket-create"); if(!d)return false; const r=d.getBoundingClientRect(); return r.top>=0 && r.bottom<=innerHeight+1 && getComputedStyle(d).overflowY==="hidden"; })()');
    await evaluate('document.querySelector("dialog[open].mzt-ticket-create button[type=submit]").scrollIntoView({block:"end"})');
    await until('(() => {const d=document.querySelector("dialog[open].mzt-ticket-create"), b=d.querySelector(".mz-dialog-body"), h=d.querySelector(".mz-dialog-header"), s=d.querySelector("button[type=submit]"); const br=b.getBoundingClientRect(),hr=h.getBoundingClientRect(),sr=s.getBoundingClientRect(); return b.scrollTop>0 && Math.abs(hr.top-br.top)<2 && Math.abs(hr.left-br.left)<2 && Math.abs(hr.width-b.clientWidth)<2 && getComputedStyle(h).backgroundColor===getComputedStyle(d).backgroundColor && sr.bottom<=br.bottom+1 && sr.top>=hr.bottom-1; })()');
    await fit();
  }
  await send("Emulation.setDeviceMetricsOverride", {width:360,height:800,deviceScaleFactor:1,mobile:true});
  await evaluate('document.querySelector("dialog[open].mzt-ticket-create .mz-dialog-body").scrollTop=0');
  assert.ok(await evaluate('(() => { const fields = [...document.querySelectorAll("dialog[open] .mzt-form :is(input,select,textarea)")]; return fields.length === 4 && fields.every(f => f.classList.contains("mz-control") && f.closest(".mz-field") && f.id && f.labels.length === 1 && f.labels[0].htmlFor === f.id); })()'), "New support case uses shared fields");
  await evaluate('document.querySelector(`input[name="subject"]`).focus()');
  await until('getComputedStyle(document.querySelector(`input[name="subject"]`)).backgroundColor === "rgb(40, 32, 51)"');
  assert.ok(await evaluate('(() => { const field = document.querySelector("input[name=subject]"); return getComputedStyle(field).outlineStyle === "none" && getComputedStyle(field).boxShadow !== "none"; })()'), "New case field has one internal focus marker");
  await evaluate('document.querySelector(`input[name="subject"]`).value = "Помощь с заказом для теста"');
  await evaluate(`document.querySelector("textarea").value = ${JSON.stringify(payload)}`);
  await click("Создать обращение");
  await until(text(payload));
  assert.equal(ticket.orderId, order.id);
  assert.equal(ticket.subject, "Помощь с заказом для теста");
  await until(text("Помощь с заказом для теста"));
  assert.equal(verifiedReads, 1);
  await until('document.querySelector(".mz-deck-bar a[aria-current=page]")?.getAttribute("href")==="/account/support"&&document.querySelector(".mz-deck-groups a[aria-current=page]")?.getAttribute("href")==="/account/support"');
  assert.ok(await evaluate('(() => { const h = document.querySelector(".mz-support-header[data-compact]"); return h?.querySelector("h1").textContent === "Помощь с заказом для теста" && h.querySelector(".mz-support-header-compact-meta").textContent.includes("№ case-smo") && h.querySelector(".mz-semantic-status__label")?.textContent === "Ожидание" && Boolean(h.querySelector(".mz-semantic-status svg")) && h.querySelector(".mz-conversation-back").getAttribute("href")==="/account/support" && document.querySelector(".mzt-top .mz-brand-home").checkVisibility(); })()'), "Compact support header preserves subject, reference, status, shell and back route");
  assert.ok(await evaluate('(() => {const w=document.querySelector(".mz-conversation-workspace"),d=w.querySelector(".mz-conversation-workspace-dock");return d.hidden&&w.querySelector(".mz-conversation-dock-toggle").getAttribute("aria-expanded")==="false"&&!w.querySelector(".mz-conversation-workspace-composer").hidden;})()'), "CommandDock is collapsed initially");
  assert.equal(await evaluate("Boolean(window.__supportUnsafe || document.querySelector('.mz-conversation img'))"), false);
  assert.ok(await evaluate('Boolean(document.querySelector(".mz-conversation > [data-direction=outgoing] .mz-message-text"))'));
  await verifyComposerMotion({ evaluate, until });
  // A dock toggle must not unmount the composer, lose its draft, or navigate the document.
  await evaluate(`(() => {const field=document.querySelector(".mz-composer-input"); window.__workspaceComposer=field; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(field,"Черновик"); field.dispatchEvent(new Event("input",{bubbles:true})); document.querySelector(".mz-conversation-dock-toggle").click();})()`);
  await until('Boolean(document.querySelector(".mz-conversation-workspace[data-dock-open]") && document.querySelector(".mz-conversation-workspace-composer").hidden && document.querySelector(".mz-command-dock-panel:not([hidden])"))');
  await evaluate('document.querySelector(".mz-conversation-dock-toggle").click()');
  await until('document.querySelector(".mz-composer-input")===window.__workspaceComposer && document.querySelector(".mz-composer-input").value==="Черновик" && !document.querySelector(".mz-conversation-workspace-composer").hidden');
  assert.ok(await evaluate('document.activeElement.matches(".mz-conversation-dock-toggle")'), "Dock close restores header focus");
  await evaluate(`
    const input = document.querySelector("textarea");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(input, "Можно уточнить?");
    input.dispatchEvent(new Event("input", {bubbles:true}));
  `);
  await evaluate('document.querySelector(".mz-composer-input").focus()');
  await until('getComputedStyle(document.querySelector(".mz-message-composer")).backgroundColor === "rgb(42, 33, 56)"');
  assert.ok(await evaluate('(() => { const field = document.querySelector(".mz-composer-input"), wrapper = field.closest(".mz-message-composer"); return getComputedStyle(field).outlineStyle === "none" && getComputedStyle(field).boxShadow === "none" && getComputedStyle(wrapper).boxShadow !== "none"; })()'), "Quiet Focus belongs to the composer surface, not its textarea");
  await until('Boolean(document.querySelector(".mz-message-composer[data-expanded]"))');
  assert.ok(await evaluate('getComputedStyle(document.querySelector(".mz-conversation[data-scroll]")).overflowY === "auto"'));
  await click("Отправить");
  await until(text("Можно уточнить?"));
  assert.equal(await evaluate('document.querySelectorAll(".mz-conversation-day").length'), 1);
  assert.ok(await evaluate('Boolean(document.querySelector(".mz-conversation[data-appearance=private]"))'));
  assert.ok(await evaluate('Boolean(document.querySelector(".mzt-thread-form button[type=submit]:disabled"))'));
  await until('document.querySelectorAll(".mz-command-dock-trigger").length === 3');
  assert.equal(await evaluate('document.querySelectorAll(".mz-command-dock-panel:not([hidden])").length'), 0);
  await evaluate('document.querySelector(".mz-conversation-dock-toggle").click()');
  await until('!document.querySelector(".mz-conversation-workspace-dock").hidden');
  await evaluate('document.querySelector(".mz-command-dock-trigger[aria-label^=Сведения]").click()');
  await until(text("Связанный заказ"));
  assert.ok(await evaluate('(() => {const panel=document.querySelector(".mz-command-dock-panel:not([hidden])");return !!panel&&panel.textContent.includes("Оплата")&&panel.textContent.includes("Обновлено:")&&!panel.querySelector(".mzt-product-links[data-kind=legal]");})()'), "Details preserve ticket metadata without adding unrelated legal links");
  assert.ok(await evaluate('Boolean(document.querySelector(".mz-command-dock[data-appearance=rail] .mz-command-dock-rail")) && !document.querySelector(".mz-command-portal-list")'));
  await evaluate('(() => { const panel = document.querySelector(".mz-command-dock-panel:not([hidden])"); const close = panel.querySelector("button[aria-label=Свернуть]"); close.focus(); close.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true})); })()');
  await until('document.querySelectorAll(".mz-command-dock-panel:not([hidden])").length === 0 && document.activeElement.matches(".mz-command-dock-trigger[aria-label^=Сведения]")');
  await evaluate('document.querySelector(".mz-command-dock-trigger[aria-label^=История]").click()');
  await until(text("Изменений статуса пока нет."));
  assert.equal(await evaluate(`document.querySelectorAll('.mz-action-rail[aria-label="Навигация по истории"],.mz-action-rail[aria-label="Навигация по переписке"]').length`),0,"No empty customer support pagination rails");
  await evaluate('document.querySelector(".mz-command-dock-trigger[aria-label^=Статус]").click()');
  await until('document.querySelectorAll(".mz-command-dock-panel:not([hidden])").length === 1');
  for (const width of [320,360,390,768,1280]) {
    await send("Emulation.setDeviceMetricsOverride", {width,height:800,deviceScaleFactor:1,mobile:width<820});
    await fit();
    assert.ok(await evaluate(`(() => {const rail=document.querySelector('.mz-action-rail[aria-label="Действия с обращением"]'),b=[...rail.querySelectorAll('button')].find(e=>e.textContent.trim()==='Закрыть обращение'),r=b.getBoundingClientRect(),s=getComputedStyle(b);return b.checkVisibility()&&b.classList.contains('mz-button--secondary')&&!b.classList.contains('mz-button--danger')&&r.width>=44&&r.height>=44&&r.left>=-1&&r.right<=innerWidth+1&&s.borderLeftWidth==='1px'&&s.borderLeftColor!=='rgba(0, 0, 0, 0)'&&s.backgroundColor!=='rgba(0, 0, 0, 0)';})()`),"Visible non-destructive close-ticket action at "+width);
  }
  // Exercise real mounted scroll containers with empty and long synthetic threads.
  const savedHistory = history, savedSubject = ticket.subject;
  try {
    history = Array.from({length:50},(_,i)=>({id:"workspace-message-"+i,author:i%2===0?"CUSTOMER":"STAFF",text:"Сообщение "+i+" · "+("длинный текст ").repeat(5),createdAt:now})).reverse();
    ticket.subject = "Длинная тема обращения "+("для проверки адаптивности ").repeat(4).slice(0,96);
    await send("Emulation.setDeviceMetricsOverride", {width:320,height:800,deviceScaleFactor:1,mobile:true});
    await send("Page.reload");
    await until('document.querySelectorAll(".mz-conversation > .mz-message").length===50');
    await until('(() => {const n=document.querySelector(".mz-conversation");return n.scrollHeight>n.clientHeight&&n.scrollHeight-n.scrollTop-n.clientHeight<=2;})()');
    assert.ok(await evaluate('(() => {const n=document.querySelector(".mz-conversation"),field=document.querySelector(".mz-message-composer"),nav=document.querySelector(".mz-command-deck"),h=document.querySelector(".mz-support-header");return document.documentElement.scrollHeight<=innerHeight+1&&document.documentElement.scrollWidth<=innerWidth&&h.getBoundingClientRect().bottom<=n.getBoundingClientRect().top+1&&field.getBoundingClientRect().bottom<=nav.getBoundingClientRect().top+1;})()'), "Long mobile thread scrolls independently, not the page");
    await evaluate('(() => {const n=document.querySelector(".mz-conversation"); window.__workspaceScrollObserved=false; n.addEventListener("scroll",()=>{window.__workspaceScrollObserved=true;},{once:true}); n.scrollTop=200;})()');
    await until('window.__workspaceScrollObserved===true && Math.abs(document.querySelector(".mz-conversation").scrollTop-200)<=2');
    await evaluate('document.querySelector(".mz-conversation-dock-toggle").click()');
    await until('Boolean(document.querySelector(".mz-conversation-workspace[data-dock-open]"))');
    await until('[...document.querySelectorAll(".mz-conversation-workspace-dock,.mz-command-dock-panel:not([hidden])")].every(e=>!e.getAnimations().some(a=>a.playState==="running"||a.pending))');
    assert.ok(await evaluate('Math.abs(document.querySelector(".mz-conversation").scrollTop-200)<=2'), "Opening the dock preserves reading position");
    await evaluate('document.querySelector(".mz-conversation-dock-toggle").click()');
    await until('!document.querySelector(".mz-conversation-workspace-dock").checkVisibility()');
    assert.ok(await evaluate('Math.abs(document.querySelector(".mz-conversation").scrollTop-200)<=2'), "Closing the dock preserves reading position");
    await evaluate('(() => {const n=document.querySelector(".mz-conversation");window.__workspaceScrollObserved=false;n.addEventListener("scroll",()=>{window.__workspaceScrollObserved=true;},{once:true});n.scrollTop=n.scrollHeight;})()');
    await until('window.__workspaceScrollObserved===true && (()=>{const n=document.querySelector(".mz-conversation");return n.scrollHeight-n.scrollTop-n.clientHeight<=2;})()');
    await evaluate('document.querySelector(".mz-conversation-dock-toggle").click()');
    await until('(() => {const n=document.querySelector(".mz-conversation");return n.scrollHeight-n.scrollTop-n.clientHeight<=2;})()');
    await evaluate('document.querySelector(".mz-conversation-dock-toggle").click()');
    await until('(() => {const n=document.querySelector(".mz-conversation");return n.scrollHeight-n.scrollTop-n.clientHeight<=2;})()');
    // Short viewport fallback must keep the composer reachable rather than clip the screen.
    await send("Emulation.setDeviceMetricsOverride",{width:360,height:440,deviceScaleFactor:1,mobile:true});
    await until('innerHeight===440');
    await evaluate('document.querySelector(".mz-composer-send").scrollIntoView({block:"end",inline:"nearest",behavior:"instant"})');
    assert.ok(await evaluate('(() => {const b=document.querySelector(".mz-composer-send").getBoundingClientRect(),nav=document.querySelector(".mz-command-deck").getBoundingClientRect();return b.top>=-1&&b.bottom<=nav.top+1&&document.documentElement.scrollWidth<=innerWidth;})()'), "Short viewport retains reachable composer");
    history = [];
    await send("Emulation.setDeviceMetricsOverride",{width:360,height:800,deviceScaleFactor:1,mobile:true});
    await send("Page.reload");
    await until(text("Сообщений пока нет."));
    assert.ok(await evaluate('document.querySelectorAll(".mz-conversation > .mz-message").length===0 && document.querySelector(".mz-composer-input").checkVisibility()'));
  } finally {
    history=savedHistory;ticket.subject=savedSubject;
  }
  await send("Emulation.setDeviceMetricsOverride", {width:360,height:800,deviceScaleFactor:1,mobile:true});
  await send("Page.reload");
  await until(text("Можно уточнить?"));
  await evaluate('document.querySelector(".mz-conversation-dock-toggle").click()');
  await until('Boolean(document.querySelector(".mz-command-dock-panel:not([hidden])"))');
  await evaluate('[...document.querySelectorAll("button")].find(e=>e.checkVisibility() && e.textContent.trim()==="Закрыть обращение").focus()');
  await click("Закрыть обращение");
  await until('Boolean(document.querySelector("dialog[open].mz-confirmation--quiet .mz-button--primary")) && document.activeElement.matches("dialog[open] h2")');
  assert.ok(await evaluate('document.querySelector("dialog[open]").dataset.mztGeometry === "rounded" && !document.querySelector("dialog[open] .mz-button--danger")'));
  await click("Отмена");
  await until('!document.querySelector("dialog[open]") && document.activeElement.textContent.trim()==="Закрыть обращение"');
  await click("Закрыть обращение");
  await click("Закрыть");
  await until(text("Обращение закрыто."));
  assert.equal(await evaluate('Boolean(document.querySelector(".mzt-thread-form"))'), false);
  await fit();
  await until('Boolean(document.querySelector(".mz-conversation-back[href=\\\"/account/support\\\"]"))');
  await evaluate('document.querySelector(".mz-conversation-back").click()');
  await until('Boolean(document.querySelector(".mzt-support-row"))');
  assert.equal(await evaluate('document.querySelectorAll(".mzt-support-row .mzt-support-unread").length'), 0);
  await fit();
  await until('document.querySelector(".mzt-notice-link").getAttribute("aria-label").includes("непрочитано: 1")');
  assert.ok(await evaluate('document.querySelector(".mzt-notice-link .mz-notification-count").textContent === "1"'));
  await send("Emulation.setTimezoneOverride", { timezoneId: "Asia/Irkutsk" });
  await evaluate('document.querySelector(".mzt-notice-link").click()');
  await until(text("Проверка сообщения"));
  assert.ok(await evaluate(`(() => {
    const record = document.querySelector("main .mz-record-card .mz-record-id time");
    const raw = ${JSON.stringify(now)};
    const expected = new Intl.DateTimeFormat("ru-RU", {dateStyle:"medium", timeStyle:"short", timeZone:"Asia/Irkutsk"}).format(new Date(raw));
    return record?.dateTime === raw && record.textContent === expected && Intl.DateTimeFormat().resolvedOptions().timeZone === "Asia/Irkutsk";
  })()`), "Notification uses local browser time while retaining the exact server instant");
  await send("Emulation.setTimezoneOverride", { timezoneId: "" });
  assert.equal(await evaluate('document.querySelector("main h1").textContent.trim()'), "Уведомления");
  await until('(() => { const state = document.querySelector("main .mz-semantic-status[data-known=true][data-tone=waiting]"); return state?.querySelector(".mz-semantic-status__label")?.textContent === "Не прочитано" && getComputedStyle(state).color === "rgb(145, 199, 193)" && Boolean(state.querySelector("svg")); })()');
  assert.ok(await evaluate('Boolean(document.querySelector("main .mz-record-card .mz-record-body .mzt-notice-text")?.textContent==="Проверка сообщения" && document.querySelector("main .mz-record-footer[data-layout=action] button") && !document.querySelector("main .mz-record-footer .mz-record-value"))'), "Unread notification uses shared full body and action-only footer");
  await click("Отметить прочитанным");
  await until('!document.querySelector(".mzt-notice-link").getAttribute("aria-label").includes("непрочитано:")');
  await until('(() => { const state = document.querySelector("main .mz-semantic-status[data-known=true][data-tone=neutral]"); return state?.querySelector(".mz-semantic-status__label")?.textContent === "Прочитано" && Boolean(state.querySelector("svg")); })()');
  assert.equal(await evaluate('Boolean(document.querySelector("main .mz-record-card .mz-record-footer"))'), false, "Read notification has no empty footer");
  await fit();
  await menu("Профиль");
  await until(text("Safari · iOS"));
  assert.ok(await evaluate('document.querySelector(".mzt-profile-identity .mz-muted")?.textContent === "Имя"'), "Profile displays only the public name label");
  await until('(() => { const c=document.querySelector(".mzt-account-identity"); return c?.querySelector(".mzt-account-name strong").textContent === "Roman_With_24_Characters" && c.querySelector(".mzt-account-email strong").textContent === "test@example.invalid" && c.querySelector(".mzt-account-email").innerText.includes("Не подтверждена") && Boolean(c.querySelector(".mzt-account-name-lock button")) && !c.querySelector("form") && !c.innerText.includes("Аккаунт подтверждён"); })()');
  assert.equal(await evaluate('document.querySelector(".mzt-account-identity").innerText.split("test@example.invalid").length-1'),1);
  assert.ok(await evaluate('(()=>{const host=document.querySelector(".mzt-account-identity");const identity=host.querySelector(".mz-record-identity");const avatar=identity.querySelector(".mz-record-avatar");return host.dataset.mztGeometry==="cipher-duo" && identity.dataset.embedded==="true" && !identity.hasAttribute("data-mzt-geometry") && avatar.textContent==="R" && avatar.getAttribute("aria-hidden")==="true";})()'), "Profile uses one signature geometry host and shared Matte avatar");
  await until(text("203.0.113.0/24"));
  assert.ok(await evaluate('document.querySelector(".mz-security-dock .mz-command-dock-trigger[aria-label^=Сеансы]").getAttribute("aria-expanded") === "true"'));
  await evaluate('document.querySelector(".mz-security-dock .mz-command-dock-trigger[aria-label^=Способы]").click()');
  await until(text("Почта и пароль"));
  await until('document.querySelector(".mz-security-dock .mz-command-dock-trigger[aria-label^=Способы]").getAttribute("aria-label").includes("1 способ")');
  assert.equal(await evaluate('document.querySelectorAll(".mz-security-dock .mz-command-dock-panel:not([hidden])").length'),1);
  await evaluate('document.querySelector(".mz-security-dock .mz-command-dock-trigger[aria-label^=Сеансы]").click()');
  await until(text("203.0.113.0/24"));
  assert.ok(await evaluate('document.querySelector(".mz-session-record[data-current] details.mz-session-detail").open && !!document.querySelector(".mz-session-record .mz-session-current") && !document.querySelector(".mz-session-record .mz-session-status")'),"Client uses shared session composition with current context and no inferred state");
  await evaluate('document.querySelector(".mz-session-record .mz-session-detail > summary").click()');
  await until('!document.querySelector(".mz-session-record .mz-session-detail").open && !document.querySelector(".mz-session-facts").checkVisibility()');
  await evaluate('document.querySelector(".mz-session-record .mz-session-detail > summary").click()');
  await until(text("203.0.113.0/24"));
  for (const width of [320, 360, 390, 768, 1280, 1920]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width < 820 });
    await fit();
    await until(`(() => {
      const card = document.querySelector(".mz-session-list .mz-session-record");
      const facts = card?.querySelector("dl.mz-record-facts.mz-session-facts");
      const prefix = facts?.querySelector("dd");
      if (!card || !facts || !prefix || facts.querySelectorAll(":scope > .mz-record-fact").length!==3) return false;
      if (card.querySelector(".mz-semantic-status[data-tone=neutral] .mz-semantic-status__label")?.textContent!=="Текущее устройство") return false;
      const range = document.createRange(); range.selectNodeContents(prefix);
      return getComputedStyle(card).gridTemplateColumns.trim().split(/\\s+/).length === 1 &&
        facts.getBoundingClientRect().width >= card.getBoundingClientRect().width - 32 &&
        range.getClientRects().length === 1;
    })()`);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await until(text("203.0.113.0/24"));
  assert.equal(await evaluate(text("RAW_USER_AGENT_FIXTURE")), false);
  longSessionFacts = true;
  await send("Page.navigate", {url: origin + "/account/security"});
  await until(text("2001:db8:1234:5678::/64"));
  for (const width of [320, 360, 390, 768, 1280, 1920]) {
    await send("Emulation.setDeviceMetricsOverride", {width,height:844,deviceScaleFactor:1,mobile:width<820});
    await fit();
    await until(`(() => {
      const host=document.querySelector(".mzt-security-panel"), dock=host?.querySelector(".mz-security-dock"), rail=dock?.querySelector(".mz-command-dock-rail"), panel=dock?.querySelector(".mz-command-dock-panel:not([hidden])"), card=panel?.querySelector(".mz-session-record"), facts=card?.querySelector(".mz-session-facts"), button=card?.querySelector(".mz-session-body > button");
      if(!card||!facts||!button||!rail)return false;
      const r=card.getBoundingClientRect(), pr=panel.getBoundingClientRect(), br=button.getBoundingClientRect();
      const inside=(el,outer)=>{const b=el.getBoundingClientRect();return b.left>=outer.left-1&&b.right<=outer.right+1;};
      return getComputedStyle(dock).borderTopWidth==="0px" &&
        getComputedStyle(rail).borderTopWidth==="1px" &&
        Math.abs(pr.width-dock.getBoundingClientRect().width)<1 &&
        inside(card,pr) && inside(button,r) && br.height>=44 &&
        facts.querySelectorAll(".mz-record-fact").length===4 &&
        facts.textContent.includes("Ключ доступа") &&
        [...card.querySelectorAll(".mz-session-copy strong,.mz-session-copy .mz-record-secondary,.mz-record-fact dt,.mz-record-fact dd")].every(el=>inside(el,r)&&el.scrollWidth<=el.clientWidth+1);
    })()`);
  }
  otherSessionFixture = true;
  await send("Page.navigate", {url: origin + "/account/security"});
  await until(text("Firefox · Linux"));
  for(const width of [320,390,1440]){
    await send("Emulation.setDeviceMetricsOverride",{width,height:844,deviceScaleFactor:1,mobile:width<820});
    await fit();
    assert.ok(await evaluate(`(() => {
      const current=document.querySelector(".mz-session-record[data-current] .mz-session-body > button");
      const other=document.querySelector(".mz-session-record:not([data-current]) .mz-session-body > button");
      return current?.classList.contains("mz-button--quiet")&&other?.classList.contains("mz-button--danger")&&other.classList.contains("mz-action-contour")&&
        [current,other].every(b=>b.checkVisibility()&&b.offsetWidth>=44&&b.offsetHeight>=44&&b.getBoundingClientRect().right<=innerWidth+1);
    })()`),"Own sign-out and remote revocation retain distinct semantic actions at "+width);
  }
  const revokeRequests=()=>requests.filter(url=>url.includes("/api/auth/sessions/cwa-other-session")||url.includes("/api/auth/sessions/revoke-others")).length;
  const beforeRevoke=revokeRequests();
  await click("Завершить сеанс");
  await until('Boolean(document.querySelector("dialog[open]"))&&document.querySelector("dialog[open]").textContent.includes("Отозвать доступ")');
  await click("Отмена");
  await until('!document.querySelector("dialog[open]")');
  assert.equal(revokeRequests(),beforeRevoke,"Opening and cancelling remote revocation never submits a request");
  otherSessionFixture = false;
  await send("Emulation.setDeviceMetricsOverride", {width:360,height:800,deviceScaleFactor:1,mobile:true});
  longSessionFacts = false;
  await send("Page.navigate", {url: origin + "/account/security"});
  await until(text("203.0.113.0/24"));
  console.log("MZT profile: flat security dock, normal and long session facts, six widths, accessible logout");
  assert.equal(await evaluate(text("RAW_USER_AGENT_FIXTURE")), false);
  await until(text("Новости и предложения"));
  await until('document.querySelectorAll(".mzt-profile-preferences .mz-switch input[role=switch]").length === 2');
  assert.ok(await evaluate('document.querySelectorAll(".mzt-profile-preferences .mzt-preference-section").length === 2 && document.querySelector(".mzt-preference-note").innerText.includes("независимо от этой настройки")'));
  await contextualShot("pp02-profile-preferences",".mzt-profile-preferences");
  const consentControl = 'document.querySelectorAll(".mzt-profile-preferences .mz-switch input[role=switch]")[1]';
  await until(`Boolean(${consentControl})`);
  await evaluate(`(${consentControl}).click()`);
  await until(`(${consentControl}).checked && !(${consentControl}).disabled`);
  assert.equal(marketingConsent, true);
  await evaluate(`(${consentControl}).click()`);
  await until(`!(${consentControl}).checked && !(${consentControl}).disabled`);
  assert.equal(marketingConsent, false);
  const beforeQuickConnect = accessRequests;
  await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Tab",code:"Tab",windowsVirtualKeyCode:9});
  await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Tab",code:"Tab",windowsVirtualKeyCode:9});
  await evaluate('document.querySelector(".mzt-quick-connect").focus()');
  assert.ok(await evaluate('document.activeElement.matches(".mzt-quick-connect:focus-visible")&&getComputedStyle(document.activeElement).outlineStyle!=="none"'),"Quick Connect has visible keyboard focus");
  await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Enter",code:"Enter",windowsVirtualKeyCode:13});
  await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Enter",code:"Enter",windowsVirtualKeyCode:13});
  await until('location.pathname==="/account/connect"&&document.querySelector(".mzt-quick-connect").getAttribute("aria-current")==="page"&&document.activeElement.id==="account-main"&&document.querySelector(".mz-deck-more").dataset.current==="true"');
  await until(text("Выберите платформу"));
  assert.equal(accessRequests,beforeQuickConnect,"Quick Connect never requests private credentials");
  assert.ok(await evaluate('!document.querySelector(".mzt-private,.mzt-qr")&&!document.querySelector("dialog[open]")&&document.querySelector(".mz-command-deck").dataset.open==="false"'),"Direct connection route does not reveal QR, open a dialog or expand the deck");
  await evaluate('history.back()');
  await until('location.pathname==="/account/security"&&!document.querySelector(".mzt-quick-connect").hasAttribute("aria-current")&&!document.querySelector("#account-main").closest("[inert]")');
  await menu("Подключение");
  await until(text("Выберите платформу"));
  await until('document.querySelector(".mzt-quick-connect").getAttribute("aria-current")==="page"');
  console.log("MZT Quick Connect: four header widths, desktop rail, keyboard route/focus, back navigation, deck route and credential safety passed");
  const platformCases = [["ios", "iPhone и iPad", "App Store"], ["android", "Android", "Google Play"], ["windows", "Windows", "сайта разработчика"], ["mac", "macOS", "App Store или сайта разработчика"], ["androidTv", "Android TV", "Google Play на телевизоре"], ["appleTv", "Apple TV", "App Store на Apple TV"]];
  const beforePlatforms = accessRequests;
  for (const width of [320, 360, 390, 768, 1280]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: width < 820 });
    await until('Boolean(document.querySelector(".mz-platform-selector")?.checkVisibility())');
    assert.ok(await evaluate('(() => { const rail = document.querySelector(".mz-platform-selector"), buttons = [...rail.querySelectorAll("button")]; return buttons.length === 6 && rail.scrollWidth <= rail.clientWidth + 1 && buttons.every(b => b.offsetWidth >= 44 && b.offsetHeight >= 44) && buttons[0].offsetTop === buttons[2].offsetTop && buttons[3].offsetTop > buttons[0].offsetTop; })()'));
    assert.ok(await evaluate('(() => { const rail = document.querySelector(".mz-platform-selector"); return getComputedStyle(rail).borderTopLeftRadius === "18px" && getComputedStyle(rail.querySelector(".mz-platform-indicator")).borderTopLeftRadius === "14px" && [...rail.querySelectorAll("button")].every(b => getComputedStyle(b).borderTopLeftRadius === "14px" && getComputedStyle(b).borderTopWidth === "0px"); })()'), "Platform selector inherits Soft Geometry");
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  for (const [key, title, source] of platformCases) {
    await evaluate(`document.querySelector('.mz-platform-option[data-platform="${key}"]').click()`);
    await until(`(() => { const rail = document.querySelector(".mz-platform-selector"); const selected = rail.querySelectorAll('[aria-pressed=true]'); return selected.length === 1 && selected[0].dataset.platform === ${JSON.stringify(key)} && document.querySelector("#connect-platform-title").textContent === ${JSON.stringify("Как подключиться · " + title)} && document.querySelector("#connect-platform-guide li").textContent.includes(${JSON.stringify(source)}); })()`);
  }
  await until('(() => { const active = document.querySelector(".mz-platform-option[aria-pressed=true]").getBoundingClientRect(), marker = document.querySelector(".mz-platform-indicator").getBoundingClientRect(); return Math.abs(active.x-marker.x)<1 && Math.abs(active.y-marker.y)<1 && Math.abs(active.width-marker.width)<1 && Math.abs(active.height-marker.height)<1; })()');
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  assert.ok(await evaluate('getComputedStyle(document.querySelector(".mz-platform-content")).animationName === "none" && parseFloat(getComputedStyle(document.querySelector(".mz-platform-indicator")).transitionDuration) <= .001'));
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  assert.equal(accessRequests, beforePlatforms, "Platform selection never reveals subscription credentials");
  await until('Boolean(document.querySelector(".mzt-connect-details > summary"))');
  assert.equal(await evaluate('document.querySelector(".mzt-connect-details").open'), false);
  await click("Подключить другое устройство");
  await until(text("Показать ссылку"));
  await until('document.querySelector(".mzt-connect-details").open && document.querySelector(".mzt-connect-other").getAttribute("aria-expanded") === "true"');
  assert.equal(accessRequests, beforePlatforms, "Opening the device action never requests a subscription URL");
  assert.ok(await evaluate('!document.querySelector(".mzt-private,.mzt-qr")'));
  await evaluate('document.querySelector(".mzt-connect-details > summary").click()');
  await until('!document.querySelector(".mzt-connect-details").open && document.querySelector(".mzt-connect-other").getAttribute("aria-expanded") === "false"');
  await evaluate('document.querySelector(".mzt-connect-details > summary").click()');
  await until('document.querySelector(".mzt-connect-details").open && document.querySelector(".mzt-connect-other").getAttribute("aria-expanded") === "true"');
  await evaluate('document.querySelector(".mz-platform-option[data-platform=ios]").click()');
  await until('!document.querySelector(".mzt-connect-details").open && document.querySelector(".mzt-connect-other").getAttribute("aria-expanded") === "false"');
  assert.equal(accessRequests, beforePlatforms, "Native disclosure and platform change never request credentials");
  await click("Подключить другое устройство");
  await until(text("Показать ссылку"));
  await click("Показать устройства");
  await until(text("Synthetic device"));
  assert.ok(await evaluate('document.querySelector(".mzt-device-capacity").innerText.includes("Свободно мест: 2")&&document.querySelectorAll(".mzt-device-capacity [data-occupied=true]").length===1&&document.querySelectorAll(".mzt-device-capacity .mzt-device-limit span").length===3'),"CX-04 capacity uses registered device facts");
  await contextualShot("device-capacity",".mzt-device-capacity");
  await click("Перевыпустить ссылку");
  await until('Boolean(document.querySelector("dialog[open].mz-confirmation--cipher.mz-confirmation--critical .mz-button--danger.mz-action-contour"))');
  assert.ok(await evaluate(`(() => { const d=document.querySelector("dialog[open]"),b=d.querySelector(".mz-button--danger"),probe=document.createElement("span"); probe.style.color="var(--mz-text)"; probe.style.backgroundColor="var(--mz-surface)"; d.append(probe); const s=getComputedStyle(b),p=getComputedStyle(probe),ok=s.color===p.color&&s.backgroundColor===p.backgroundColor&&!!b.querySelector(".mz-living-action-icon")&&b.getBoundingClientRect().height>=44; probe.remove(); return ok; })()`),"Client critical confirmation uses neutral Contour and retains its semantic icon");
  assert.ok(await evaluate('document.querySelector("dialog[open]").innerText.includes("Доступно перевыпусков: 2 из 2") && document.querySelector("dialog[open]").dataset.mztGeometry==="cipher-duo"'));
  await click("Отмена");
  await until('!document.querySelector("dialog[open]")');
  assert.ok(await evaluate(`(() => { const b=[...document.querySelectorAll("button.mz-button--danger")].find(e=>e.textContent.trim()==="Отвязать все устройства"); return !!b?.classList.contains("mz-action-contour") && !!b.querySelector("svg"); })()`),"Full bulk device action inherits Contour");
  await click("Отвязать все устройства");
  await until('Boolean(document.querySelector("dialog[open].mz-confirmation--critical"))');
  assert.ok(await evaluate('document.querySelector("dialog[open]").innerText.includes("Все зарегистрированные устройства")'));
  await click("Отмена");
  await until('!document.querySelector("dialog[open]")');
  assert.ok(await evaluate('document.querySelector(".mz-device-record .mz-semantic-status[data-tone=success] .mz-semantic-status__label")?.textContent==="Зарегистрировано"'), "Device observation uses shared status registry");
  const openDeviceBridge=async()=>{
    assert.ok(await evaluate('(()=>{const row=document.querySelector(".mzt-device-list .mz-device-record");const action=row?.querySelector(".mzt-device-unlink");const r=action?.getBoundingClientRect();return row?.dataset.mztGeometry==="cipher-duo" && r?.width>=44 && r?.height>=44 && action.getAttribute("aria-label")==="Отвязать Synthetic device" && !action.innerText.trim() && action.getAttribute("aria-disabled")==="false";})()'), "Graphite Cipher action has an accessible icon-only target");
    await evaluate('document.querySelector(".mzt-device-unlink").click()');
    await until('Boolean(document.querySelector(".mzt-device-list li > .mz-confirmation-bridge:not([hidden])")) && !document.querySelector("dialog[open]")');
    await until('document.activeElement.matches(".mz-confirmation-bridge h3")');
    assert.ok(await evaluate('(()=>{const bridge=document.querySelector(".mzt-device-list .mz-confirmation-bridge");const row=bridge.closest("li").getBoundingClientRect();const box=bridge.getBoundingClientRect();return box.width<=row.width+1 && box.width>=row.width-1 && bridge.innerText.includes("Synthetic device") && bridge.innerText.includes("снова");})()'));
  };
  await openDeviceBridge();
  await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  await until('!document.querySelector(".mz-confirmation-bridge:not([hidden])") && document.activeElement.matches(".mzt-device-unlink")');
  assert.equal(managementCalls,0);
  await openDeviceBridge();
  // Hold the first fixture response to inspect the actual shared pending control.
  // The bridge is below the fold after several modal/disclosure operations.
  // Measure a visible, settled ready state, not an intermediate scroll/font frame.
  const actionBounds = `(() => {
    const bridge = document.querySelector(".mz-confirmation-bridge:not([hidden])");
    const rect = e => {const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
    return {scrollX,scrollY,viewportHeight:innerHeight,bridge:rect(bridge),
      buttons:[...bridge.querySelectorAll("button")].map(rect)};
  })()`;
  await until('document.fonts.status === "loaded"');
  await evaluate('document.querySelector(".mz-confirmation-bridge:not([hidden]) .mz-dialog-actions").scrollIntoView({block:"center",behavior:"instant"})');
  await until('(() => [...document.querySelectorAll(".mz-confirmation-bridge:not([hidden]) button")].every(b => {const r=b.getBoundingClientRect();return r.top>=0 && r.bottom<=innerHeight && r.width>=44 && r.height>=44;}))()');
  let readySample = await evaluate(actionBounds), consecutive = 0;
  for (let i=0; i<40 && consecutive<5; i++) {
    await delay(50);
    const sample = await evaluate(actionBounds);
    consecutive = JSON.stringify(sample) === JSON.stringify(readySample) ? consecutive+1 : 0;
    readySample = sample;
  }
  assert.equal(consecutive,5,"Ready bridge geometry must settle before measuring pending");
  const readyBounds = readySample.buttons;
  assert.equal(readyBounds.length, 2);
  assert.ok(readyBounds.every(r => r.width >= 44 && r.height >= 44 && r.y >= 0 && r.y + r.height <= readySample.viewportHeight));
  let releaseManagementResponse;
  holdManagementResponse = new Promise(resolve => { releaseManagementResponse = resolve; });
  try {
    await click("Отвязать");
    await until('Boolean(document.querySelector(".mz-confirmation-bridge:not([hidden]) button[data-execution-phase=working][aria-busy=true]:disabled"))');
    const pendingSample = await evaluate(actionBounds);
    const pendingBounds = pendingSample.buttons;
    assert.equal(pendingBounds.length, readyBounds.length);
    const geometryEvidence = JSON.stringify({ready:readySample,pending:pendingSample});
    for (const [i, bounds] of pendingBounds.entries()) for (const key of ["x","y","width","height"]) {
      assert.ok(Math.abs(bounds[key] - readyBounds[i][key]) <= 1, `Living Action ${key} moved: ${geometryEvidence}`);
    }
    // Also guard the document position independently of viewport scrolling.
    for (const [i, bounds] of pendingBounds.entries()) {
      assert.ok(Math.abs(bounds.y + pendingSample.scrollY - readyBounds[i].y - readySample.scrollY) <= 1,
        `Living Action document y moved: ${geometryEvidence}`);
      assert.ok(Math.abs(bounds.x + pendingSample.scrollX - readyBounds[i].x - readySample.scrollX) <= 1,
        `Living Action document x moved: ${geometryEvidence}`);
    }
    for (let i=0;i<100 && managementCalls===0;i++) await delay(20);
    assert.equal(managementCalls,1,"First fixture request must actually be held while pending");
    console.log("MZT Living Action geometry:",geometryEvidence);
    assert.ok(await evaluate('[...document.querySelectorAll(".mz-confirmation-bridge:not([hidden]) button")].every(b => b.disabled)'));
    await evaluate('document.querySelector(".mz-confirmation-bridge button[data-execution-phase=working]").click()');
    await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    assert.ok(await evaluate('Boolean(document.querySelector(".mz-confirmation-bridge:not([hidden]) button[data-execution-phase=working]"))'));
    await until('Boolean(document.querySelector(".mz-confirmation-bridge button[aria-label=\\\"Выполняем…\\\"]"))');
    console.log("MZT Living Action: stable inline bounds, pending lock and Escape guard");
  } finally {
    releaseManagementResponse();
    holdManagementResponse = undefined;
  }
  await until('Boolean(document.querySelector(".mz-confirmation-bridge .mz-quiet-signal[data-tone=waiting]")) && [...document.querySelectorAll(".mz-confirmation-bridge button")].some(b=>!b.disabled && b.textContent.trim()==="Повторить тот же запрос")');
  assert.deepEqual(managementBody,{kind:"UNLINK_ONE",selector:"a".repeat(64)});
  assert.equal(managementCalls,1);
  await click("Отмена");
  await until('!document.querySelector("dialog[open]") && [...document.querySelectorAll("button")].some(b=>b.disabled && b.textContent.trim()==="Перевыпустить ссылку")');
  registeredDevices=0; // The original row may disappear before the outcome is known.
  await menu("Обзор");
  await until('location.pathname==="/account" && Boolean(document.querySelector("section[aria-label=\\"Операция с VPN-доступом\\"] [data-execution-phase=unknown]"))');
  await click("Вернуться к подключению");
  await until('location.pathname==="/account/connect" && [...document.querySelectorAll("button")].some(b=>b.disabled && b.textContent.trim()==="Перевыпустить ссылку")');
  await click("Показать устройства");
  await until(text("Зарегистрированных устройств пока нет."));
  await click("Вернуться к операции");
  await until('Boolean(document.querySelector("dialog[open]")) && !document.querySelector(".mz-confirmation-bridge:not([hidden])")');
  await click("Повторить тот же запрос");
  await until('Boolean(document.querySelector("dialog[open] .mz-quiet-signal[data-tone=waiting]")) && [...document.querySelectorAll("dialog[open] button")].some(b=>!b.disabled && b.textContent.trim()==="Повторить тот же запрос")');
  assert.equal(managementCalls,2);
  await click("Повторить тот же запрос");
  await until(text("Запрос принят. Не удалось обновить данные."));
  assert.equal(managementCalls,3);
  assert.ok(await evaluate('!document.querySelector("dialog[open]") && Boolean(document.querySelector("[data-execution-phase=external-waiting]"))'));
  // A later explicit refresh sees the authoritative remote confirmation; do not
  // race the five-second polling interval against the smoke timeout.
  managementAction={...managementAction,status:"CONFIRMED",updatedAt:new Date().toISOString()};
  await click("Обновить данные");
  await until('!document.body.innerText.includes("Запрос принят. Не удалось обновить данные.") && document.body.innerText.includes("Результат операции подтверждён.") && !document.querySelector("[data-execution-phase=external-waiting]")');
  assert.equal(managementCalls,3);
  managementAction=undefined;
  registeredDevices=1;
  await click("Скрыть устройства");
  await click("Показать устройства");
  await until(text("Synthetic device"));
  assert.ok(await evaluate('!/(панел|remnawave|админ)/i.test(document.querySelector("main").innerText)'), "Device management reveals no internal panel wording");
  await fit();
  await click("Скрыть устройства");
  // Route remount resets local QR disclosure; only the submitted access attempt survives.
  await click("Подключить другое устройство");
  await until(text("Показать ссылку"));
  const revealControl=`[...document.querySelectorAll(".mzt-connect-details button")].find(b=>b.textContent.trim()==="Показать ссылку")`;
  const beforeCancelled=accessRequests, completedBefore=completedAccessResponses;
  holdAccessResponse=true;
  try {
    await evaluate(`(()=>{const b=${revealControl};b.click();b.click();})()`);
    for(let i=0;accessRequests===beforeCancelled&&i<100;i++)await delay(20);
    assert.equal(accessRequests,beforeCancelled+1,"Rapid disclosure clicks share one request");
    await evaluate('document.querySelector(".mzt-connect-details > summary").click()');
    await until('!document.querySelector(".mzt-connect-details").open');
    await evaluate('document.querySelector(".mzt-connect-details > summary").click()');
    await until('document.querySelector(".mzt-connect-details").open');
  } finally {holdAccessResponse=false;}
  for(let i=0;completedAccessResponses===completedBefore&&i<100;i++)await delay(20);
  assert.equal(completedAccessResponses,completedBefore+1);
  await until(`Boolean((${revealControl})&&! (${revealControl}).disabled)`);
  assert.ok(await evaluate('!document.querySelector(".mzt-private,.mzt-qr")'),"Late response after closure cannot disclose a secret");
  await evaluate(`(()=>{const b=${revealControl};b.focus();b.click();})()`);
  await until('Boolean(document.querySelector(".mzt-secret-copy input"))');
  await until('document.activeElement.matches(".mzt-secret-rail button[aria-pressed]")');
  assert.ok(await evaluate('!document.querySelector(".mzt-qr")'), "QR is not created until requested");
  const secretGeometry = '(()=>{const rail=document.querySelector(".mzt-secret-rail"),input=rail.querySelector("input"),buttons=[...rail.querySelectorAll("button")],r=rail.getBoundingClientRect(),a=input.getBoundingClientRect();return buttons.length===2&&buttons.every(b=>{const q=b.getBoundingClientRect();return q.width>=44&&q.height>=44&&Math.abs(q.top+q.height/2-a.top-a.height/2)<1&&q.right<=r.right&&getComputedStyle(b).backgroundImage==="none";})&&a.width>0&&rail.scrollWidth<=rail.clientWidth+1;})()';
  for (const width of [320,360,390,768,1440]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width<820 });
    await until("innerWidth==="+width);
    await fit();
    assert.ok(await evaluate(secretGeometry), "Secret controls fit one row at "+width);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await contextualShot("pp01-secret-masked",".mzt-private");
  const qrSize='(()=>{const r=document.querySelector(".mzt-private-qr-toggle").getBoundingClientRect();return [r.width,r.height]})()';
  const qrClosedSize=await evaluate(qrSize);
  await click("Показать QR");
  await until('Boolean(document.querySelector("svg.mzt-qr path"))');
  assert.deepEqual(await evaluate(qrSize),qrClosedSize,"QR command retains its slot on open");
  await contextualShot("pp01-qr-open",".mzt-private");
  await click("Скрыть QR");
  await until('!document.querySelector(".mzt-qr")');
  assert.deepEqual(await evaluate(qrSize),qrClosedSize,"QR command retains its slot on close");
  await fit();
  await send("Browser.grantPermissions", { origin, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
  const secretInput=".mzt-secret-copy input";
  assert.notEqual(await evaluate(`document.querySelector(${JSON.stringify(secretInput)}).value`),url,"Secret text starts masked");
  await evaluate('(()=>{const b=document.querySelector(".mzt-secret-rail button[aria-pressed]");b.click();b.click();})()');
  await until('document.querySelector(".mzt-secret-rail button[aria-pressed]").getAttribute("aria-pressed")==="false"');
  assert.equal(await evaluate(`document.querySelector(${JSON.stringify(secretInput)}).value`),"••••••••••••••••","Rapid eye toggles end masked");
  await evaluate(`document.querySelector('.mzt-secret-rail button[aria-label="Показать текст ссылки"]').click()`);
  await until(`document.querySelector(${JSON.stringify(secretInput)}).value===${JSON.stringify(url)}`);
  assert.ok(await evaluate(secretGeometry),"Long revealed text does not move the actions");
  await evaluate(`document.querySelector('.mzt-secret-rail button[aria-label="Скрыть текст ссылки"]').click()`);
  await until(`document.querySelector(${JSON.stringify(secretInput)}).value!==${JSON.stringify(url)}`);
  // Gate the actual native clipboard call, not its outcome, to inspect the
  // pending state and verify that rapid repeats never cause duplicate writes.
  await evaluate(`(()=>{const clipboard=navigator.clipboard,native=clipboard.writeText.bind(clipboard);
    window.__pp04CopyCalls=0;clipboard.writeText=value=>{window.__pp04CopyCalls++;return new Promise((resolve,reject)=>{
      window.__pp04ReleaseCopy=()=>native(value).then(resolve,reject);
    });};const b=document.querySelector(".mzt-secret-clipboard");b.focus();b.click();b.click();})()`);
  try {
    await until('document.querySelector(".mzt-secret-clipboard").disabled');
    assert.equal(await evaluate('window.__pp04CopyCalls'),1);
    assert.ok(await evaluate(secretGeometry),"Pending clipboard retains icon slot");
    await evaluate('window.__pp04ReleaseCopy()');
    await until('Boolean(document.querySelector(".mzt-secret-clipboard[data-copied]"))');
    await until('document.activeElement.matches(".mzt-secret-clipboard")');
  } finally {
    await evaluate('delete navigator.clipboard.writeText;delete window.__pp04ReleaseCopy;delete window.__pp04CopyCalls;');
  }
  assert.ok(await evaluate('Boolean(document.querySelector(".mzt-secret-clipboard[data-copied]"))'),"Actual clipboard success transforms the button");
  const clipboard = await send("Runtime.evaluate", { expression: "navigator.clipboard.readText()", awaitPromise: true, returnByValue: true });
  assert.equal(clipboard.result.value, url);
  assert.ok(await evaluate(secretGeometry),"Copied feedback retains the same row");
  assert.equal(await evaluate('document.querySelector(".mzt-secret-feedback").textContent'),"Ссылка скопирована");
  await contextualShot("pp01-copy-success",".mzt-secret-rail");
  await until('!document.querySelector(".mzt-secret-clipboard[data-copied]") && document.querySelector(".mzt-secret-feedback").textContent===""');
  await send("Runtime.evaluate", { expression: "navigator.clipboard.writeText('')", awaitPromise: true });
  // Actual browser permission denial, not a mocked clipboard promise.
  await send("Browser.setPermission",{permission:{name:"clipboard-write",allowWithoutSanitization:false},setting:"denied",origin});
  try {
    const permission=await send("Runtime.evaluate",{expression:"navigator.permissions.query({name:'clipboard-write'}).then(p=>p.state)",awaitPromise:true,returnByValue:true});
    assert.equal(permission.result.value,"denied","Native clipboard write permission denied");
    await evaluate('document.querySelector(".mzt-secret-clipboard").click()');
    await until(text("Не удалось скопировать."));
    assert.equal(await evaluate('document.querySelector(".mzt-secret-feedback").textContent'),"");
    assert.equal(await evaluate('Boolean(document.querySelector(".mzt-secret-clipboard[data-copied]"))'),false);
    assert.notEqual(await evaluate(`document.querySelector(${JSON.stringify(secretInput)}).value`),url);
    console.log("CX-07 native clipboard denial keeps text masked and never announces success");
  } finally {
    await send("Browser.grantPermissions",{origin,permissions:["clipboardReadWrite","clipboardSanitizedWrite"]});
  }
  await click("Скрыть данные");
  await until("!document.querySelector('.mzt-qr, .mzt-private') && document.activeElement.textContent.includes('Показать ссылку')");
  await click("Показать ссылку");
  await until('Boolean(document.querySelector(".mzt-secret-copy input"))');
  await click("Показать QR");
  await until('Boolean(document.querySelector("svg.mzt-qr path"))');
  await evaluate('document.querySelector(".mzt-connect-details > summary").click()');
  await until('!document.querySelector(".mzt-private,.mzt-qr")');
  await evaluate('document.querySelector(".mzt-connect-details > summary").click()');
  await until(text("Показать ссылку"));
  assert.ok(await evaluate('!document.querySelector(".mzt-private,.mzt-qr")'),"Reopening native disclosure never resurrects secret");
  await click("Показать ссылку");
  await until('Boolean(document.querySelector(".mzt-secret-copy input"))');
  await click("Показать QR");
  await until('Boolean(document.querySelector("svg.mzt-qr path"))');
  assert.ok(await evaluate(`[sessionStorage, localStorage].every(storage => !JSON.stringify(storage).includes(${JSON.stringify(url)}))`));
  assert.ok(requests.every(value => value.startsWith(origin) || value.startsWith("data:")));
  await menu("Выйти");
  await until(text("Не удалось завершить сеанс"));
  assert.ok(await evaluate("!document.querySelector('.mzt-account, .mzt-qr, .auth-form')"));
  assert.equal(signedIn, true);
  // An unconfirmed logout survives reload and blocks ordinary login.
  await send("Page.navigate", { url: origin + "/login" });
  await until(text("Не удалось завершить сеанс"));
  slowLogout = true;
  await click("Повторить выход");
  await until(text("Завершаем сеанс…"));
  assert.ok(await evaluate("!document.querySelector('.auth-form, .mzt-account, .mzt-qr')"));
  await until('Boolean(document.querySelector(".auth-form"))');
  assert.equal(signedIn, false);
  assert.equal(logoutRequests, 2);
  assert.equal(await evaluate('sessionStorage.getItem("mzt.logout-unconfirmed")'), null);
  // A normal successful exit also returns to clean login without a retry or reload.
  signedIn = true;
  await send("Page.navigate", { url: origin + "/account" });
  await until('Boolean(document.querySelector(".mzt-account"))');
  await menu("Выйти");
  await until(text("Завершаем сеанс…"));
  await until('Boolean(document.querySelector(".auth-form"))');
  assert.equal(signedIn, false);
  assert.equal(logoutRequests, 3);
  assert.equal(await evaluate('sessionStorage.getItem("mzt.logout-unconfirmed")'), null);
  slowLogout = false;
  await until('navigator.serviceWorker && Boolean(document.querySelector("link[rel=manifest]"))');
  const worker = await send("Runtime.evaluate", { expression: `Promise.all([
    Promise.race([navigator.serviceWorker.ready.then(registration => registration.active?.scriptURL),
      new Promise(resolve => setTimeout(() => resolve(null), 3500))]),
    caches.keys()
  ])`, awaitPromise: true, returnByValue: true });
  assert.deepEqual(worker.result.value, [origin + "/mzt-sw.js", []]);

  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 440, deviceScaleFactor: 1, mobile: true });
  await send("Page.navigate", { url: origin + "/login" });
  await until(text("Войти в кабинет"));
  assert.equal(await evaluate('Boolean(document.querySelector("[name=password]"))'), false);
  const authModeIs = mode => 'document.querySelector(".auth-mode")?.dataset.mode === ' + JSON.stringify(mode);
  await until(authModeIs("login"));
  await send("Emulation.setEmulatedMedia", { features: [{name:"prefers-reduced-motion",value:"no-preference"}] });
  await until('!matchMedia("(prefers-reduced-motion: reduce)").matches');
  const genesisEmail = 'document.querySelector(".auth-form input[name=email]")';
  const beforeGenesis = await evaluate(`(()=>{const e=${genesisEmail},r=e.getBoundingClientRect();return [r.width,r.height,getComputedStyle(e).borderTopLeftRadius];})()`);
  await focusGenesisField({ send, evaluate, until }, ".auth-form input[name=email]");
  assert.deepEqual(await evaluate(`(()=>{const e=${genesisEmail},r=e.getBoundingClientRect();return [r.width,r.height,getComputedStyle(e).borderTopLeftRadius];})()`),beforeGenesis,"Genesis does not alter field geometry");
  await evaluate(`${genesisEmail}.blur()`);
  await until(`getComputedStyle(${genesisEmail}).animationName==="none"&&!getComputedStyle(${genesisEmail}).backgroundImage.includes("conic-gradient")`);
  await focusGenesisField({ send, evaluate, until }, ".auth-form input[name=email]");
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  await until(`getComputedStyle(${genesisEmail}).animationName==="none"`);
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"no-preference"}]});
  await until(`getComputedStyle(${genesisEmail}).animationName==="mz-genesis-focus-turn"`);
  await evaluate('document.documentElement.setAttribute("data-mzt-reduce-motion","")');
  await until(`getComputedStyle(${genesisEmail}).animationName==="none"`);
  await evaluate('document.documentElement.removeAttribute("data-mzt-reduce-motion")');
  await fillAuth({ email: "invalid-email" });
  await click("Продолжить");
  await until('document.querySelector("[name=email]")?.getAttribute("aria-invalid") === "true"');
  await evaluate(`${genesisEmail}.focus()`);
  assert.ok(await evaluate(`(()=>{const e=${genesisEmail},s=getComputedStyle(e);return document.hasFocus()&&e.matches(":focus")&&!s.animationName.includes("mz-genesis-focus-turn")&&!s.backgroundImage.includes("conic-gradient")&&s.borderTopColor!=="rgba(0, 0, 0, 0)";})()`),"Invalid focused input keeps its real error border, not Genesis");
  await releaseGenesisFocus({ send });
  console.log("FE-04 Genesis Focus: native input, stable geometry, blur, OS/project reduction and error precedence");
  assert.equal(await evaluate('Boolean(document.querySelector("[name=password]"))'), false);
  assert.equal(loginRequests, 0);
  await fillAuth({ email: "synthetic@example.invalid" });
  await click("Регистрация");
  await until(authModeIs("register"));
  await until('document.querySelector("[name=email]")?.value === "synthetic@example.invalid"');
  await until('Boolean(document.querySelector("[name=confirmPassword]"))');
  await fit();
  await click("Вход");
  await until(authModeIs("login"));
  await until('document.querySelector("[name=email]")?.value === "synthetic@example.invalid" && !document.querySelector("[name=password]")');
  assert.equal(loginRequests, 0);
  assert.equal(registrationRequests, 0);
  await click("Продолжить");
  await until('document.activeElement.name === "password"');
  await click("Войти");
  await until('document.querySelector("[name=password]")?.getAttribute("aria-invalid") === "true"');
  assert.equal(loginRequests, 0);
  await fillAuth({ password: "discard-on-mode-change" });
  await click("Регистрация");
  await until(authModeIs("register"));
  await click("Вход");
  await until(authModeIs("login"));
  await until('document.querySelector("[name=password]")?.value === ""');
  assert.equal(registrationRequests, 0);
  await fillAuth({ password: "not-a-real-password" });
  assert.ok(await evaluate(`(() => {
    const button = document.querySelector(".auth-form button[type='submit']");
    button.scrollIntoView({block:"center"});
    const rect = button.getBoundingClientRect();
    return rect.top >= 0 && rect.bottom <= innerHeight;
  })()`));
  await click("Войти");
  await until(text("Неверная почта или пароль"));
  assert.ok(await evaluate('Boolean(document.querySelector(".mz-quiet-signal[data-tone=attention][data-appearance=bare][role=alert] svg"))'), "Credential rejection has semantic bare feedback");
  assert.equal(await evaluate('Boolean(document.querySelector(".mz-brand-opening"))'), false);
  loginOutcome = "unconfirmed";
  await click("Войти");
  await until(text("Не удалось подтвердить вход"));
  assert.equal(await evaluate('Boolean(document.querySelector(".mz-brand-opening"))'), false);
  loginOutcome = "confirmed";
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  await click("Войти");
  await until('Boolean(document.querySelector(".mz-brand-opening img")?.naturalWidth)');
  assert.ok(await evaluate('document.querySelector(".mz-brand-opening img").src.includes("mzt-assembly-")'));
  signedIn = false;
  await until(text("Не удалось подтвердить вход"));
  assert.equal(await evaluate('Boolean(document.querySelector(".mzt-account"))'), false);
  await fillAuth({ password: "not-a-real-password" });
  await click("Войти");
  await until('Boolean(document.querySelector(".mz-brand-opening"))');
  await until("location.pathname.startsWith('/account')");
  assert.equal(await evaluate("localStorage.getItem('mzt.last-sign-in-method')"), "email");
  assert.equal(await evaluate('Boolean(document.querySelector(".mz-brand-opening"))'), false);
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await send("Page.navigate", { url: origin + "/account?signed-in-with=google" });
  await until("location.search === '' && Boolean(document.querySelector('.mzt-account'))");
  assert.equal(await evaluate("localStorage.getItem('mzt.last-sign-in-method')"), "email");
  loginMethod = "google";
  await send("Page.navigate", { url: origin + "/account?signed-in-with=google" });
  await until("location.search === '' && Boolean(document.querySelector('.mzt-account'))");
  assert.equal(await evaluate("localStorage.getItem('mzt.last-sign-in-method')"), "google");
  assert.equal(await evaluate('Boolean(document.querySelector(".mz-brand-opening"))'), false);
  signedIn = false;
  await fit();
  const password = "local-test-password";
  oauthEnabled = true;
  await send("Page.navigate", { url: origin + "/login?error=OAUTH_DENIED" });
  await until("Boolean(document.querySelector('.oauth__buttons a'))");
  await until(`(() => {
    const icons = [...document.querySelectorAll(".oauth__buttons img.oauth__icon")];
    return icons.length === 2 && icons.every(icon => icon.complete && icon.naturalWidth > 0 &&
      new URL(icon.src).origin === location.origin && new URL(icon.src).pathname.endsWith(".svg"));
  })()`);
  await until('Boolean(document.querySelector(".mz-quiet-signal[data-tone=neutral][data-appearance=edge][role=alert] svg"))');
  assert.ok(await evaluate("location.search === '' && Boolean(document.querySelector('[role=alert]'))"));
  assert.ok(await evaluate('document.querySelector(".mz-signature-scene.auth-oauth-return") && getComputedStyle(document.querySelector(".mz-signature-scene")).alignContent === "start"'), "Callback anchor survives consuming the error parameter");
  assert.ok(await evaluate("[...document.querySelectorAll('.oauth__buttons a')].every(a => a.origin === location.origin && a.pathname.endsWith('/start'))"));
  passkeysEnabled = true;
  telegramOnly = true;
  const quickNames=["Войти с ключом доступа","Войти через Telegram"];
  for(const method of [null,"email","telegram","passkey","google","invalid"]){
    await evaluate(method===null?"localStorage.removeItem('mzt.last-sign-in-method')":`localStorage.setItem('mzt.last-sign-in-method',${JSON.stringify(method)})`);
    await send("Page.navigate",{url:origin+"/login"});
    await until('document.querySelectorAll(".oauth--quick .mz-action-rail > .mz-button").length===2');
    for(const width of [320,390,1440]){
      await send("Emulation.setDeviceMetricsOverride",{width,height:844,deviceScaleFactor:1,mobile:width<820});
      await fit();
      const state=await evaluate(`(() => {const rail=document.querySelector(".oauth--quick .mz-action-rail"),buttons=[...rail.querySelectorAll(":scope > .mz-button")];return {
        names:buttons.map(b=>b.getAttribute("aria-label")),recent:buttons.filter(b=>b.hasAttribute("data-last-method")).map(b=>b.getAttribute("aria-label")),
        valid:buttons.every(b=>b.offsetWidth===54&&b.offsetHeight===54&&b.textContent.trim()===""&&b.getAttribute("title")?.startsWith(b.getAttribute("aria-label"))&&!b.hasAttribute("aria-pressed")),
        below:rail.getBoundingClientRect().top>=document.querySelector(".auth-form--signin").getBoundingClientRect().bottom,
        centered:Math.abs((buttons[0].getBoundingClientRect().left+buttons.at(-1).getBoundingClientRect().right)-(rail.getBoundingClientRect().left+rail.getBoundingClientRect().right))<3
      };})()`);
      assert.deepEqual(state.names,quickNames);
      assert.deepEqual(state.recent,method==="telegram"?[quickNames[1]]:method==="passkey"?[quickNames[0]]:[]);
      assert.ok(state.valid&&state.below&&state.centered,"Fixed icon-only quick entry at "+width+" for "+method);
    }
  }
  telegramOnly=false;
  await evaluate("localStorage.setItem('mzt.last-sign-in-method','google')");
  await send("Page.navigate",{url:origin+"/login"});
  await until('document.querySelectorAll(".oauth--quick .mz-action-rail > .mz-button").length===3');
  assert.deepEqual(await evaluate('[...document.querySelectorAll(".oauth--quick .mz-action-rail > .mz-button")].map(b=>b.getAttribute("aria-label"))'),[...quickNames,"Войти через Google"]);
  assert.equal(await evaluate('document.querySelector(".oauth--quick [data-last-method]")?.getAttribute("aria-label")'),"Войти через Google");
  passkeysEnabled=false;
  oauthEnabled = false;
  await send("Emulation.setDeviceMetricsOverride",{width:360,height:800,deviceScaleFactor:1,mobile:true});
  await send("Page.navigate", { url: origin + "/register" });
  await until(authModeIs("register"));
  await click("Вход");
  await until("location.pathname === '/login'");
  await until(authModeIs("login"));
  assert.ok(await evaluate('!document.querySelector(".mz-signature-scene.auth-oauth-return")'), "Normal login retains centered geometry");
  await send("Page.navigate", { url: origin + "/register" });
  await until(text("Создать аккаунт"));
  await fillAuth({ mztName: "Rom" });
  await fillAuth({ mztName: "Roman_With_24_Characters" });
  await until(text("Имя доступно"));
  assert.equal(nameChecks, 1);
  nameAvailability = { available: true, panel: "NOT_CONFIGURED" };
  await fillAuth({ mztName: "AnotherName" });
  await until('document.querySelector(".mz-field[data-field-feedback=confirmed] .mz-field-note")?.textContent === "Имя доступно"');
  assert.equal(nameChecks, 2);
  assert.ok(await evaluate('!/(панел|remnawave|админ|в магазине)/i.test(document.querySelector(".mz-field[data-field-feedback=confirmed] .mz-field-note").textContent)'), "Name availability wording is independent of panel state");
  nameAvailability = { available: false, panel: "CHECKED" };
  await fillAuth({ mztName: "TakenName" });
  await until(text("Имя уже занято"));
  assert.equal(nameChecks, 3);
  assert.ok(await evaluate('document.querySelector("input[name=mztName]").getAttribute("aria-invalid") === "true" && document.querySelector(".mz-living-input").dataset.fieldState === "invalid"'), "Taken name is an explicitly invalid field");
  nameAvailabilityFailure = true;
  await fillAuth({ mztName: "OfflineName" });
  await until('document.querySelector(".mz-living-input")?.dataset.fieldState === "unavailable"');
  assert.equal(nameChecks, 4);
  assert.ok(await evaluate('Boolean(!document.querySelector("input[name=mztName]").hasAttribute("aria-invalid") && document.querySelector(".mz-field[data-field-feedback=unavailable] [role=status]"))'), "Availability failure is not an invalid name");
  nameAvailabilityFailure = false;
  nameAvailability = { available: true, panel: "CHECKED" };
  await fillAuth({ mztName: "Roman_With_24_Characters" });
  await until(text("Имя доступно"));
  assert.equal(nameChecks, 5);
  await fillAuth({ mztName: "SlowTakenName" });
  await until('document.querySelector(".mz-living-input")?.dataset.fieldState === "checking"');
  for (let i = 0; i < 100 && nameChecks < 6; i++) await delay(20);
  assert.equal(nameChecks, 6, "First name request actually started");
  await fillAuth({ mztName: "Roman_With_24_Characters" });
  await until(text("Имя доступно"));
  assert.equal(nameChecks, 7);
  for (let i = 0; i < 150 && !slowNameCompleted; i++) await delay(20);
  assert.ok(slowNameCompleted, "Delayed old response reached server completion");
  await delay(100);
  assert.ok(await evaluate('document.querySelector("input[name=mztName]").value === "Roman_With_24_Characters" && !document.querySelector("input[name=mztName]").hasAttribute("aria-invalid") && document.querySelector(".mz-living-input")?.dataset.fieldState === "confirmed"'), "Stale taken response cannot invalidate the latest available name");
  assert.ok(await evaluate(`(() => { const input = document.querySelector("input[name=mztName]"); const field = input.closest(".mz-field"); return Boolean(field.querySelector("[id$='-hint']") && input.getAttribute("aria-describedby").split(/\\s+/).length === 2 && getComputedStyle(input).borderTopLeftRadius === "14px" && getComputedStyle(field.querySelector(".mz-living-input-indicator")).position === "absolute"); })()`), "Living Field preserves hint, native geometry and shared indicator");
  await fit();
  await fillAuth({ email: "synthetic@example.invalid", password, confirmPassword: "different-password" });
  await evaluate(`window.__mztFeedbackEvents = [];
    document.addEventListener("animationstart", event => {
      if (event.animationName === "mz-form-shake") window.__mztFeedbackEvents.push(event.target.getAttribute("name") || event.target.textContent);
    });`);
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await until('matchMedia("(prefers-reduced-motion: reduce)").matches');
  await click("Создать аккаунт");
  await until(text("Пароли не совпадают"));
  // Wait for the committed field state and two paints, including feedback RAF.
  await until('document.querySelector("[name=confirmPassword]")?.getAttribute("aria-invalid") === "true"');
  await delay(350);
  const validationFeedback = await evaluate(`(() => {
    const field = document.querySelector('[name="confirmPassword"]');
    const alert = [...document.querySelectorAll('[role="alert"]')].find(node => node.textContent.includes("Пароли не совпадают"));
    return { invalid: field?.getAttribute("aria-invalid"), alertColor: alert ? getComputedStyle(alert).color : null,
      borderColor: getComputedStyle(field).borderTopColor, events: window.__mztFeedbackEvents.length,
      shaking: field.classList.contains("mz-form-shake"), reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
      localReduced: document.documentElement.hasAttribute("data-mzt-reduce-motion") };
  })()`);
  console.log("Registration feedback:", JSON.stringify(validationFeedback));
  assert.equal(validationFeedback.invalid, "true", "Invalid field semantics");
  assert.equal(validationFeedback.alertColor, "rgb(206, 157, 169)", "Muted message color");
  assert.equal(validationFeedback.borderColor, "rgb(206, 157, 169)", "Muted field border");
  assert.equal(validationFeedback.reduced, true, "System reduced motion");
  assert.equal(validationFeedback.events, 0, "No shake events in reduced motion");
  assert.equal(validationFeedback.shaking, false, "No pending shake class");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  await until('!matchMedia("(prefers-reduced-motion: reduce)").matches');
  await click("Создать аккаунт");
  await until("window.__mztFeedbackEvents.includes('confirmPassword')");
  await until("!document.querySelector('[name=confirmPassword]').classList.contains('mz-form-shake')");
  await evaluate("window.__mztFeedbackEvents = []");
  await click("Создать аккаунт");
  await until("window.__mztFeedbackEvents.includes('confirmPassword')");
  assert.ok(await evaluate("!window.__mztFeedbackEvents.includes('password')"), "Valid password field does not shake");
  assert.ok(await evaluate("window.__mztFeedbackEvents.every(value => value === 'confirmPassword')"), "Only the invalid field shakes, not its announcement");
  await until("!document.querySelector('[name=confirmPassword]').classList.contains('mz-form-shake')");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await fillAuth({ confirmPassword: password });
  await click("Создать аккаунт");
  await until(text("Заявка на регистрацию"));
  await until(text("b1d28ae0-4b81-483d-809f-a38d76b7e125"));
  await send("Page.navigate", { url: origin + "/forgot-password" });
  await until(text("Отправить ссылку"));
  await fillAuth({ email: "synthetic@example.invalid" });
  await click("Отправить ссылку");
  await until(text("Проверьте почту"));
  await send("Page.navigate", { url: origin + "/verify-email#token=" + emailToken });
  await until(text("Почта подтверждена"));
  assert.equal(await evaluate("location.search + location.hash"), "");
  await send("Page.navigate", { url: origin + "/reset-password#token=" + emailToken });
  await until(text("Сохранить пароль"));
  assert.equal(await evaluate("location.search + location.hash"), "");
  await fillAuth({ password, confirmPassword: password });
  await click("Сохранить пароль");
  await until(text("Пароль изменён"));
  mailEnabled = false;
  await send("Page.navigate", { url: origin + "/activation" });
  await until(text("Автоматические письма сейчас недоступны"));
  await send("Page.navigate", { url: origin + "/forgot-password" });
  await until(text("Автоматический сброс по почте сейчас недоступен"));
  mailEnabled = true;
  signedIn = true;
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  emptyCatalog = true;
  slowCatalog = true;
  await send("Page.navigate", { url: origin + "/account/plans" });
  await until('Boolean(document.querySelector("[data-load-layout=catalog]"))');
  assert.ok(await evaluate('!document.querySelector("[data-empty-kind]") && document.querySelectorAll("[data-load-layout=catalog] [role=status]").length === 1 && document.querySelector("[data-load-layout=catalog] .mz-load-content").getAttribute("aria-hidden") === "true" && !document.querySelector("[data-load-layout=catalog] button")'), "Pending catalog shows decorative structure, no false empty or controls");
  for (const width of [320, 360, 390, 768, 1280]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 820 });
    await fit();
    assert.ok(await evaluate(`(() => { const cards = [...document.querySelectorAll("[data-load-layout=catalog] .mz-load-offer")]; return cards.length === 3 && cards.every(card => { const r = card.getBoundingClientRect(), button = card.querySelector("[data-load-bar=button]").getBoundingClientRect(); return r.width > 0 && r.left >= -1 && r.right <= innerWidth + 1 && button.height === 44 && button.left >= r.left && button.right <= r.right && getComputedStyle(card).borderTopLeftRadius === "18px"; }); })()`), "Catalog skeleton fits " + width);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await until('[...document.querySelectorAll("[data-load-layout=catalog] .mz-load-bar")].every(node => getComputedStyle(node).animationName === "none")');
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  await until('[...document.querySelectorAll("[data-load-layout=catalog] .mz-load-bar")].some(node => getComputedStyle(node).animationName === "mz-load-breathe")');
  slowCatalog = false;
  await until('Boolean(document.querySelector(".mz-empty[data-empty-kind=quiet] .mz-empty-art"))');
  assert.ok(await evaluate('Boolean(document.querySelector(".mz-empty[data-empty-kind=quiet] h2")?.textContent === "Доступных предложений пока нет" && document.querySelector(".mz-empty[data-empty-kind=quiet] .mz-empty-art").getAttribute("aria-hidden") === "true")'));
  await fit();
  failCatalog = true;
  await send("Page.navigate", { url: origin + "/account/plans" });
  await until('Boolean(document.querySelector(".mz-quiet-signal[role=alert]"))');
  assert.ok(await evaluate('!document.querySelector("[data-empty-kind]")'), "Failed catalog cannot claim no offers");
  failCatalog = false;
  emptyCatalog = false;
  await send("Page.navigate", { url: origin + "/account/plans?renewal=1" });
  await until(text("Продление подписки"));
  await until(text(offer.name));
  holdRenewalPreview = true;
  const beforeRenewalPreview = checkoutKeys.length;
  await click("Выбрать");
  await until('Boolean(document.querySelector("dialog[open] .mz-quiet-load .mz-local-dots[data-local-active=true]"))');
  assert.ok(await evaluate(`(()=>{const load=document.querySelector("dialog[open] .mz-quiet-load"),dots=load.querySelector(".mz-local-dots"),button=[...document.querySelectorAll("dialog[open] button")].find(b=>b.textContent.trim()==="Создать заказ");return load.getAttribute("role")==="status"&&load.textContent.includes("Рассчитываем срок продления")&&dots.getAttribute("aria-hidden")==="true"&&dots.querySelectorAll("circle").length===3&&[...dots.querySelectorAll("circle")].every(c=>getComputedStyle(c).animationName==="mz-local-wait"&&getComputedStyle(c).animationIterationCount==="3"&&getComputedStyle(c).animationDuration==="0.84s")&&button?.disabled&&!document.querySelector("dialog[open] [role=progressbar]");})()`),"Local renewal cue follows a real pending read without enabling checkout or inventing progress");
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  await until('[...document.querySelectorAll("dialog[open] .mz-local-dots circle")].length===3&&[...document.querySelectorAll("dialog[open] .mz-local-dots circle")].every(c=>getComputedStyle(c).animationName==="none")');
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"no-preference"}]});
  await until('[...document.querySelectorAll("dialog[open] .mz-local-dots circle")].length===3&&[...document.querySelectorAll("dialog[open] .mz-local-dots circle")].every(c=>getComputedStyle(c).animationName==="mz-local-wait")');
  holdRenewalPreview = false;
  await until(text("Предварительная дата окончания"));
  assert.ok(await evaluate('!document.querySelector("dialog[open] .mz-local-dots")'),"Real preview replaces local waiting cue");
  assert.equal(checkoutKeys.length,beforeRenewalPreview,"Local loading never initiates checkout");
  await click("Отмена");
  console.log("FE-03B renewal: bounded local motion, reduced motion, actual preview, no checkout");
  slowOverview = true;
  holdOpeningSession = true;
  await send("Page.navigate", { url: origin + "/account" });
  await until('Boolean(document.querySelector(".page-status[role=status] > .mz-opening-morph"))');
  assert.ok(await evaluate('(() => { const p=document.querySelector(".page-status"), r=p.querySelector(".mz-opening-morph").getBoundingClientRect(); return Math.abs(r.left+r.width/2-innerWidth/2)<2 && Math.abs(r.top+r.height/2-innerHeight/2)<2 && !document.querySelector(".mz-skeleton.mz-state"); })()'), "Opening is centered, not a legacy corner loader");
  assert.ok(await evaluate('(()=>{const p=document.querySelector(".page-status"),slot=p.querySelector(".mz-opening-morph"),s=slot.querySelector(".mz-opening-morph-shape"),r=slot.getBoundingClientRect(),style=getComputedStyle(s);return slot.getAttribute("aria-hidden")==="true"&&p.getAttribute("aria-label")==="Загрузка"&&r.width===30&&r.height===30&&style.animationName==="mz-opening-morph"&&style.animationDuration==="1.8s"&&style.animationIterationCount==="2";})()'),"Opening uses the approved shared Morph without resizing its slot");
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  await until('getComputedStyle(document.querySelector(".page-status .mz-opening-morph-shape")).animationName==="none"');
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"no-preference"}]});
  holdOpeningSession = false;
  await until('Boolean(document.querySelector("main [data-load-layout=subscription] .mz-load-clock"))');
  assert.ok(await evaluate('!document.querySelector(".page-status") && !document.querySelector(".mz-skeleton.mz-state")'), "Shell replaces opening with contextual skeleton");
  console.log("MZT opening: delayed session to contextual subscription skeleton");
  assert.ok(await evaluate('!document.querySelector("[data-load-layout=subscription] .mz-chronograph")'), "Subscription placeholder never mounts live chronograph");
  assert.equal(await evaluate(text("Последние заказы")), false);
  for (const width of [320, 360, 390, 768, 1280]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 820 });
    await fit();
    assert.ok(await evaluate(`(() => { const card = document.querySelector("[data-load-layout=subscription] .mz-load-subscription"), r = card.getBoundingClientRect(), clock = card.querySelector(".mz-load-clock").getBoundingClientRect(), line = card.querySelector(".mz-load-lines").getBoundingClientRect(); return Math.abs(clock.width - clock.height) < 1 && clock.width > 0 && clock.left >= r.left && clock.right <= r.right && line.left >= r.left && line.right <= r.right && getComputedStyle(card).borderTopLeftRadius === "18px"; })()`), "Subscription skeleton fits " + width);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  slowOverview = false;
  await until(text("Активная подписка"));
  await until(text("Последние заказы"));
  assert.ok(await evaluate('!document.querySelector("[data-load-layout=subscription]") && Boolean(document.querySelector(".mz-chronograph"))'), "Only real subscription data mounts live chronograph");
  for (const [state, expected] of [["EMPTY", "Нет подписки"], ["HELD", "Доступ приостановлен"], ["SCHEDULED", "Подписка запланирована"], ["EXPIRED", "Подписка истекла"], ["WAITING", "Готовим подключение"], ["EXPIRING", "Подписка скоро истечёт"], ["ERROR", "Не удалось загрузить данные"]]) {
    subscriptionState = state;
    productState = state==="EXPIRING" ? "normal" : undefined;
    reminderPaymentsEnabled = state==="EXPIRING";
    await send("Page.navigate", { url: origin + "/account" });
    await until(text(expected));
    assert.equal(await evaluate(text("Показать ссылку")), state === "EXPIRING");
    if(state==="EXPIRING") {
      await until('Boolean(document.querySelector(".mzt-expiry-reminder a[href*=renewal]"))');
      for (const width of [320,360,390,768,1440]) {
        await send("Emulation.setDeviceMetricsOverride", { width, height:800, deviceScaleFactor:1, mobile:width<820 });
        await until('(()=>{const card=document.querySelector(".mzt-expiry-reminder"),a=card?.querySelector("a"),b=card?.querySelector("button");if(!a||!b)return false;const x=a.getBoundingClientRect(),y=b.getBoundingClientRect(),r=card.getBoundingClientRect();return Math.abs((x.top+x.bottom)-(y.top+y.bottom))<2&&y.width>=44&&y.height>=44&&x.right<=y.left&&y.right<=r.right;})()');
        await fit();
        await contextualShot("renewal-reminder",".mzt-expiry-reminder");
      }
      await send("Emulation.setDeviceMetricsOverride", { width:360, height:800, deviceScaleFactor:1, mobile:true });
      assert.match(await evaluate('document.querySelector(".mzt-expiry-clock").textContent'), /через \d+ д \d{2}:\d{2}:\d{2}/);
      await until('(()=>{const b=document.querySelector(".mzt-expiry-reminder button[aria-label=\\"Скрыть напоминание\\"]");if(!b?.checkVisibility())return false;b.click();return true;})()');
      await until('!document.querySelector(".mzt-expiry-reminder")');
      assert.ok(await evaluate('Boolean(document.querySelector(".mzt-subscription-summary__actions a[href*=renewal]"))'),"Dismissal keeps protected renewal action");
    } else assert.equal(await evaluate('Boolean(document.querySelector(".mzt-expiry-reminder"))'),false);
    if (state !== "ERROR") {
      await until('Boolean(document.querySelector(".mzt-overview-connection .mzt-overview-symbol"))');
      const symbol = await evaluate('document.querySelector(".mzt-overview-symbol").dataset.state');
      assert.equal(symbol, ({EMPTY:"locked",HELD:"locked",SCHEDULED:"waiting",EXPIRED:"expired",WAITING:"waiting",EXPIRING:"ready"})[state]);
      await until('Boolean(document.querySelector(".mzt-overview-support-link[href=\\"/account/support\\"]"))');
      if (state === "EMPTY") {
        assert.ok(await evaluate('Boolean(document.querySelector(".mzt-overview-footer a[href=\\"/account/plans\\"]"))'));
        assert.ok(await evaluate(text("Заказов пока нет.")));
      } else {
        await until('Boolean(document.querySelector(".mzt-overview-orders .mzt-latest-orders a[href=\\"/account/orders/order-smoke\\"]"))');
      }
      assert.ok(await evaluate('!document.querySelector(".mzt-private,.mzt-qr")'));
    }
    await fit();
  }
  // CX-04: finite expiring entitlement with sales disabled must not advertise renewal.
  reminderPaymentsEnabled=false;
  productState="normal";
  subscriptionState="EXPIRING";
  await send("Page.navigate",{url:origin+"/account"});
  await until(text("Подписка скоро истечёт"));
  await until(text("Последние заказы"));
  assert.equal(await evaluate('Boolean(document.querySelector(".mzt-expiry-reminder"))'),false);
  productState=undefined;
  console.log("CX-04 expiry reminder: server date, explicit dismissal and disabled sales");
  subscriptionState = "UNLIMITED";
  const savedRegisteredDevices = registeredDevices;
  try {
    for (const width of [360, 1440]) {
      await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
      for (const route of ["/account", "/account/subscription"]) {
        registeredDevices = width === 360 ? 0 : 3;
        holdInitialDevices = true;
        await send("Page.navigate", { url: origin + route });
        await until(text("Бессрочно"));
        await until(text("Лимит устройств: 3"));
        holdInitialDevices = false;
        await until(text("Зарегистрировано устройств: " + registeredDevices + " из 3"));
        await until(`document.querySelector('.mzt-subscription-summary__actions a')?.textContent.trim() === ${JSON.stringify(registeredDevices === 0 ? "Подключить устройство" : "Перейти к подключению")}`);
        await fit();
        assert.ok(await evaluate(`(() => {
          const hero = document.querySelector(".mzt-subscription-summary");
          const icon = hero.querySelector('.mz-chronograph__reading svg[data-local-atelier="infinity-regular"]');
          return !!icon && icon.getAttribute("viewBox") === "0 0 24 24" && icon.getAttribute("stroke-width") === "1.5" &&
            icon.closest('[aria-hidden="true"]') && icon.getBoundingClientRect().width > 0 &&
            !hero.innerText.includes("дн.") && !!hero.querySelector(".mz-orbit-ring") &&
            !hero.querySelector(".mz-chronograph circle, a[href*=renewal]") &&
            !!hero.querySelector(".mzt-hero-devices .mz-tooltip") &&
            !!hero.querySelector('a[href="/account/connect"]');
        })()`));
      }
    }
    failRegisteredDevices = true;
    await send("Page.navigate", { url: origin + "/account/subscription" });
    await until(text("Бессрочно"));
    await until(text("Лимит устройств: 3"));
    await fit();
    assert.ok(await evaluate('!document.querySelector(".mzt-hero-devices__label").textContent.includes("Зарегистрировано устройств")'));
    assert.equal(await evaluate('document.querySelector(".mzt-subscription-summary__actions a").textContent.trim()'), "Перейти к подключению");
    failRegisteredDevices = false;
    // The same unlimited entitlement can have different delivery facts. Never infer access from its term.
    const cases = [
      ["waiting order", { delivery: "WAITING", period: { orderId: order.id } }, "/account/orders/" + order.id, "Открыть заказ"],
      ["stale observation", { delivery: "READY", fresh: false, period: { orderId: order.id } }, "/account/orders/" + order.id, "Открыть заказ"],
      ["manual grant", { delivery: "WAITING", period: { kind: "ADMIN", orderId: null } }, null, null],
      ["panel grant", { delivery: "WAITING", period: { kind: "PANEL", orderId: null } }, null, null],
      ["held", { rightStatus: "HELD", delivery: "HELD", period: { orderId: order.id } }, "/account/support", "Написать в поддержку"],
      ["legacy review", { rightStatus: "LEGACY_REVIEW", delivery: "WAITING", period: { orderId: order.id } }, "/account/support", "Написать в поддержку"],
      ["delivery review", { delivery: "REVIEW", period: { orderId: order.id } }, "/account/support", "Написать в поддержку"],
      ["link denied", { delivery: "READY", linkAllowed: false }, null, null],
      ["scheduled", { rightStatus: "SCHEDULED", delivery: "SCHEDULED", period: { orderId: order.id } }, null, null],
      ["expired", { rightStatus: "EXPIRED", delivery: "EXPIRED", period: { orderId: order.id } }, null, null],
      ["not requested", { delivery: "NOT_REQUESTED", period: { orderId: null } }, null, null],
    ];
    const accessBefore = accessRequests;
    for (const [name, scenario, destination, label] of cases) {
      unlimitedScenario = scenario;
      for (const route of ["/account", "/account/subscription"]) {
        const width = route === "/account" ? 360 : 1440;
        const expectedPath = destination ?? (route === "/account" ? "/account/subscription" : null);
        const expectedLabel = label ?? (route === "/account" ? "Управлять подпиской" : null);
        const before = deviceRequests;
        await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
        await send("Page.navigate", { url: origin + route });
        await until(text("Бессрочно"));
        await until(`(() => {
          const hero = document.querySelector(".mzt-subscription-summary");
          if (!hero) return false;
          const actions = [...hero.querySelectorAll(".mzt-subscription-summary__actions a")];
          return ${expectedPath === null ? "actions.length === 0" : `actions.length === 1 && actions[0].getAttribute("href") === ${JSON.stringify(expectedPath)} && actions[0].textContent.trim() === ${JSON.stringify(expectedLabel)}`};
        })()`);
        await fit();
        assert.ok(await evaluate('!document.querySelector(".mzt-subscription-summary a[href*=renewal], .mzt-subscription-summary a[href=\\\"/account/connect\\\"], .mzt-private, .mzt-qr")'), name + " must not expose access or renewal");
        if (scenario.linkAllowed === false) {
          await until(text("Ссылка отключена"));
          assert.equal(await evaluate(text("Показать ссылку")), false);
        } else {
          assert.equal(deviceRequests, before, name + " must not fetch device registrations");
        }
      }
    }
    assert.equal(accessRequests, accessBefore, "Hero navigation must not request private access material");
    unlimitedScenario = null;
    const checkoutBefore = checkoutKeys.length;
    for (const width of [320, 390, 768, 1440]) {
      await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 820 });
      await send("Page.navigate", { url: origin + "/account/plans" + (width === 390 ? "?renewal=1" : "") });
      await until(text("У вас бессрочная подписка"));
      await fit();
      assert.ok(await evaluate(`(() => {
        const state = document.querySelector('.mzt-unlimited-plans .mz-empty[data-empty-kind="quiet"]');
        const art = state?.querySelector('.mz-empty-custom-art');
        const glyph = art?.querySelector('svg[data-local-atelier="infinity-regular"]');
        const link = state?.querySelector('a[href="/account/subscription"]');
        if (!state || !art || !glyph || !link) return false;
        const r = state.getBoundingClientRect(), a = art.getBoundingClientRect(), b = link.getBoundingClientRect();
        return art.getAttribute("aria-hidden") === "true" && glyph.getBoundingClientRect().width > 0 &&
          !!art.querySelector(".mz-chronograph .mz-orbit-ring") && !art.querySelector(".mz-chronograph circle") &&
          !state.querySelector(".mz-empty-art") && !state.querySelector('[role="alert"], [role="status"]') &&
          !document.querySelector(".mzt-offer, .mzt-checkout-dialog[open]") &&
          state.innerText.includes("Дополнительное продление не требуется.") &&
          link.textContent.trim() === "Моя подписка" && b.height >= 44 &&
          Math.abs(a.left + a.width / 2 - r.left - r.width / 2) < 2 &&
          b.left >= r.left && b.right <= r.right;
      })()`), "Signature reuses the original clock and shared quiet state at " + width);
      await evaluate('document.querySelector(".mzt-unlimited-plans a").focus()');
      assert.ok(await evaluate('document.activeElement === document.querySelector(".mzt-unlimited-plans a")'));
    }
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await fit();
    await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
    await click("Моя подписка");
    await until('location.pathname === "/account/subscription"');
    await until(text("Без необходимости продления."));
    slowOverview = true;
    await send("Page.navigate", { url: origin + "/account/plans" });
    await until(text("Проверяем подписку…"));
    assert.ok(await evaluate('!document.querySelector(".mzt-unlimited-plans, .mzt-offer")'), "Unconfirmed entitlement is not an empty state or a purchase offer");
    slowOverview = false;
    await until(text("У вас бессрочная подписка"));
    subscriptionState = "ERROR";
    await send("Page.navigate", { url: origin + "/account/plans" });
    await until('Boolean(document.querySelector(".mz-quiet-signal[role=alert]"))');
    assert.ok(await evaluate('!document.querySelector(".mzt-unlimited-plans, .mzt-offer")'), "Failed overview cannot claim unlimited");
    assert.equal(checkoutKeys.length, checkoutBefore, "Signature and direct renewal route must not initiate a checkout");
    subscriptionState = "UNLIMITED";
    console.log("MZT Signature: shared quiet state, original clock, four widths, direct renewal, loading and error");
  } finally {
    unlimitedScenario = null;
    slowOverview = false;
    registeredDevices = savedRegisteredDevices;
    holdInitialDevices = false;
    failRegisteredDevices = false;
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  subscriptionState = "ACTIVE";
  registeredDevices = 0;
  await send("Page.navigate", { url: origin + "/account" });
  await until(text("Подключить устройство"));
  registeredDevices = 1;
  subscriptionState = "ACTIVE";
  assert.equal(accessRequests, 4);
  await click("Показать ссылку");
  await until('Boolean(document.querySelector(".mzt-overview-connection .mzt-secret-copy input"))');
  assert.ok(await evaluate('!document.querySelector(".mzt-qr")'));
  assert.equal(accessRequests, 5);
  await contextualShot("pp01-dashboard-masked",".mzt-private");
  await click("Показать QR");
  await until('Boolean(document.querySelector(".mzt-overview-connection .mzt-qr"))');
  await contextualShot("pp01-dashboard-qr",".mzt-private");
  await fit();
  await evaluate('document.querySelector(".mzt-private-actions button:last-child").scrollIntoView({block:"end",behavior:"instant"})');
  await until('(()=>{const b=document.querySelector(".mzt-private-actions button:last-child").getBoundingClientRect(),nav=document.querySelector(".mz-command-deck").getBoundingClientRect();return b.top>=0&&b.bottom<=nav.top+1;})()');
  await click("Скрыть данные");
  await until('!document.querySelector(".mzt-private,.mzt-qr") && document.activeElement.textContent.includes("Показать ссылку")');
  // CX-06: real list-to-detail link, same document, bounded actual card motion.
  spatialOrderFixture=true;
  const beforeSpatialCheckout=checkoutKeys.length;
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"no-preference"}]});
  await send("Page.navigate",{url:origin+"/account/orders"});
  await until('document.querySelectorAll(".mz-record-card").length===7');
  await until('!document.documentElement.hasAttribute("data-mzt-reduce-motion")');
  await evaluate('window.scrollTo(0,0)');
  await until('document.querySelector(".mzt-spatial-header")?.dataset.compact==="false"');
  const naturalHeaderHeight=await evaluate('document.querySelector(".mzt-spatial-header").offsetHeight');
  await evaluate('(()=>{const m=document.querySelector(".mzt-spatial-header-marker");window.scrollTo(0,Math.round(scrollY+m.getBoundingClientRect().top+20));})()');
  await until('(()=>{const p=Number(document.querySelector(".mzt-spatial-header").style.getPropertyValue("--header-progress"));return p>.35&&p<.65;})()');
  await evaluate('window.scrollTo(0,180)');
  await until('document.querySelector(".mzt-spatial-header")?.dataset.compact==="true"');
  assert.equal(await evaluate('document.querySelector(".mzt-spatial-header").offsetHeight'),naturalHeaderHeight,"Compact header retains its layout slot");
  assert.equal(await evaluate('document.querySelectorAll("main h1").length'),1);
  assert.ok(await evaluate('Math.abs(document.querySelector(".mzt-spatial-header").getBoundingClientRect().top)<2'));
  await fit();
  await contextualShot("compact-orders-header");
  await evaluate('window.scrollTo(0,0)');
  await until('document.querySelector(".mzt-spatial-header")?.dataset.compact==="false"');
  await evaluate(`(()=>{window.__spatialEvidence=[];new MutationObserver(records=>{for(const r of records){const e=r.target;if(e instanceof HTMLElement&&e.dataset.spatialMotion==="running"){const a=e.getAnimations()[0];if(a)window.__spatialEvidence.push({duration:a.effect.getTiming().duration,transform:a.effect.getKeyframes()[0].transform,direction:e.dataset.spatialDirection,live:Boolean(e.querySelector("h2,h3"))});}}}).observe(document.body,{subtree:true,attributes:true,attributeFilter:["data-spatial-motion"]});})()`);
  await evaluate('document.querySelector(".mz-record-card .mzt-record-link").click()');
  await until('location.pathname==="/account/orders/order-smoke"&&Boolean(document.querySelector(".mzt-order-spatial-target"))');
  await until('window.__spatialEvidence?.some(e=>e.duration===500&&e.transform.includes("scale")&&e.live&&e.direction==="open")');
  await until('!document.querySelector("[data-spatial-motion]")');
  await fit();
  await evaluate('history.back()');
  await until('location.pathname==="/account/orders"&&document.querySelectorAll(".mz-record-card").length===7');
  await until('document.activeElement.id==="account-main"');
  await until('window.__spatialEvidence?.some(e=>e.duration===500&&e.direction==="close")');
  await until('!document.querySelector("[data-spatial-motion]")');
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  await evaluate('window.scrollTo(0,0);window.__spatialEvidence=[]');
  await evaluate('document.querySelector(".mz-record-card .mzt-record-link").click()');
  await until('location.pathname==="/account/orders/order-smoke"&&Boolean(document.querySelector(".mzt-order-spatial-target"))');
  assert.equal(await evaluate('window.__spatialEvidence.length'),0);
  assert.equal(await evaluate('Boolean(document.querySelector("[data-spatial-motion]"))'),false);
  assert.equal(checkoutKeys.length,beforeSpatialCheckout);
  spatialOrderFixture=false;
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"no-preference"}]});
  console.log("CX-06 real route card transformation, compact single heading, stable slot, history and reduced motion");
  // Exercise the real account switch under the actual application CSS, not a component sandbox.
  await send("Page.navigate", { url: origin + "/account/security" });
  await until('Boolean(document.querySelector(".mz-switch input[role=switch]"))');
  const switchInitially = await evaluate('document.querySelector(".mz-switch input").checked');
  for (const width of [320, 375, 768, 1280]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 820 });
    await until(`(() => {
      const input = document.querySelector(".mz-switch input");
      const track = document.querySelector(".mz-switch-track");
      const label = document.querySelector(".mz-switch .mz-check-label");
      if (!input || !track || !label) return false;
      const t = track.getBoundingClientRect(), r = input.getBoundingClientRect(), l = label.getBoundingClientRect();
      return t.width === 58 && t.height === 32 && r.height >= 44 && r.width >= 58
        && l.right <= t.left && t.right <= innerWidth;
    })()`);
    await until('(()=>{const e=document.querySelector(".mz-switch[data-switch-appearance=capsule]");if(!e)return false;const t=e.querySelector(".mz-switch-track").getBoundingClientRect(),r=e.querySelector("input").getBoundingClientRect();return t.width===92&&t.height===36&&r.height>=44&&r.width>=92&&t.right<=innerWidth;})()');
    await fit();
  }
  await evaluate('document.querySelector(".mz-switch input").click()');
  await until(`document.querySelector(".mz-switch input").checked === ${!switchInitially}`);
  await until(`document.documentElement.hasAttribute("data-mzt-reduce-motion") === ${!switchInitially}`);
  if (!switchInitially) {
    assert.ok(await evaluate('getComputedStyle(document.querySelector(".mz-switch-track"),"::before").transitionDuration.split(",").every(t=>parseFloat(t)<=.001)'),"Switch honors project reduced motion");
  }
  await evaluate('document.querySelector(".mz-switch input").click()');
  await until(`document.documentElement.hasAttribute("data-mzt-reduce-motion") === ${switchInitially}`);
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  assert.equal(marketingConsent, false, "Local motion changes do not mutate marketing consent");
  for (const [variant, expected] of [["verified","Подтверждена"],["no-email","Не добавлена"],["no-name","Не выбрано"]]) {
    profileVariant = variant;
    await send("Page.navigate", { url: origin + "/account/security" });
    await until(`document.querySelector(".mzt-account-identity")?.innerText.includes(${JSON.stringify(expected)})`);
    if (variant === "no-email") assert.ok(await evaluate('!document.querySelector(".mzt-account-email .mz-semantic-status__label")'));
    if (variant === "no-name") await until('Boolean(document.querySelector(".mzt-account-identity input[name=mztName]")) && !document.querySelector(".mzt-account-name-lock")');
    await fit();
  }
  profileVariant = "default";
  console.log("MZT switch: native interaction, Claude square 58x32 and capsule 92x36, 44px hit targets passed");
  console.log("Chromium 360 px: checkout retry and UNKNOWN, support, local QR/copy/hide/logout, account states, auth validation/OAuth/registration/verify/reset passed");
  passkeysEnabled = true;
  signedIn = true;
  webauthnOrigin = origin.replace("127.0.0.1", "localhost");
  await send("WebAuthn.enable");
  const { authenticatorId } = await send("WebAuthn.addVirtualAuthenticator", { options: {
    protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true,
    isUserVerified: true, automaticPresenceSimulation: true,
  } });
  await send("Page.navigate", { url: webauthnOrigin + "/account/security" });
  await until('Boolean(document.querySelector(".mz-security-dock .mz-command-dock-trigger[aria-label^=Ключи]"))');
  await evaluate('document.querySelector(".mz-security-dock .mz-command-dock-trigger[aria-label^=Ключи]").click()');
  await click("Добавить ключ");
  await until('Boolean(document.querySelector("dialog[open] .mz-secure-panel [name=password]"))');
  assert.ok(await evaluate('(() => {const d=document.querySelector("dialog[open]");const panel=d.querySelector(".mz-secure-panel");const password=panel.querySelector("[name=password]");return password.required && password.autocomplete==="current-password" && d.querySelectorAll("form").length===1 && panel.querySelectorAll("[name=code]").length===0;})()'), "Passkey enrollment retains existing proof without introducing TOTP");
  await fillAuth({ label: "Ключ Chromium", password: "synthetic-password" });
  await click("Продолжить");
  await until(text("Ключ Chromium"));
  await until('document.querySelector(".mz-security-dock .mz-command-dock-trigger[aria-label^=Ключи]").getAttribute("aria-label").includes("1 ключ")');
  signedIn = false;
  await send("Page.navigate", { url: webauthnOrigin + "/login" });
  await until(`(() => { const b=document.querySelector('button.mz-passkey-login[aria-label="Войти с ключом доступа"]');if(!b?.checkVisibility()||b.disabled||b.closest("[inert]"))return false;b.click();return true;})()`);
  await until("location.pathname === '/account'");
  assert.equal(loginMethod, "passkey");
  assert.equal(await evaluate("localStorage.getItem('mzt.last-sign-in-method')"),"passkey","Only the confirmed discoverable sign-in records Passkey");
  await send("WebAuthn.removeVirtualAuthenticator", { authenticatorId });
  passkeysEnabled = false;
  loginMethod = "email";
  console.log("Chromium CTAP2: enrollment and discoverable passkey sign-in with verified signatures");
  if (process.env.MZT_VISUAL_DIR) {
    history = [{ id: "staff-response", author: "STAFF", text: "Уточните, пожалуйста, время оплаты.", createdAt: now },
      ...history.filter(entry => entry.text !== payload)];
    ticket.status = "WAITING_CUSTOMER";
    await visualQa({ site: "web", dist, send, evaluate, until, origin,
      prepare: async screen => {
        if (screen.quickMethod !== undefined) await evaluate(screen.quickMethod === null ? "localStorage.removeItem('mzt.last-sign-in-method')" : `localStorage.setItem('mzt.last-sign-in-method',${JSON.stringify(screen.quickMethod)})`);
        signedIn = !screen.guest;
        profileVariant = screen.profileVariant ?? "default";
        passkeysEnabled = Boolean(screen.passkeys);
        oauthEnabled = Boolean(screen.oauth);
        telegramOnly = Boolean(screen.telegramOnly);
        mailEnabled = !screen.noMail;
        productState = screen.product;
        subscriptionState = screen.subscription ?? "ACTIVE";
        registeredDevices = screen.devices ?? 1;
        longOrderRecord = screen.id === "orders-long";
        orderFinanceVisual = ["order","order-refunds"].includes(screen.id);
        if (screen.id === "support") ticket.unread = 1;
        if (screen.id === "notices" || screen.id === "notices-unread") noticeRead = screen.id === "notices";
      },
      afterLoad: async screen => {
        if (screen.id.startsWith("login-quick-")) {
          await until('document.querySelectorAll(".oauth--quick .mz-action-rail > .mz-button").length===2');
          const expected=screen.quickMethod === "telegram" ? "Войти через Telegram" : screen.quickMethod === "passkey" ? "Войти с ключом доступа" : null;
          assert.equal(await evaluate('document.querySelector(".oauth--quick [data-last-method]")?.getAttribute("aria-label")??null'),expected);
          return;
        }
        if (screen.id === "passkey-login") {
          await until('Boolean(document.querySelector("button.mz-passkey-login")?.checkVisibility())');
          return;
        }
        if (screen.id === "checkout-multi") {
          await until(`(() => {const card=[...document.querySelectorAll(".mzt-offer")].find(n=>n.querySelector("h2")?.textContent===${JSON.stringify("MZT · 3 месяца")});const button=card?.querySelector("button");if(!button?.checkVisibility()||button.disabled)return false;button.click();return true;})()`);
          await until('Boolean(document.querySelector("dialog[open] .mz-record-facts"))');
          return;
        }
        if (screen.id === "subscription") {
          await until(`(() => {const summary=[...document.querySelectorAll("main details > summary")].find(n=>n.textContent.trim()==="Подробности подключения");if(!summary?.checkVisibility())return false;if(!summary.parentElement.open)summary.click();return summary.parentElement.open;})()`);
          await until(`(() => {const facts=[...document.querySelectorAll("main details[open] .mz-record-facts")].find(n=>n.textContent.includes("Последняя проверка"));return !!facts?.checkVisibility() && facts.getBoundingClientRect().height>0 && !facts.closest("details").getAnimations({subtree:true}).some(a=>a.playState==="running"||a.pending) && !!document.querySelector(".mz-record-list .mz-record-card");})()`);
          return;
        }
        if (screen.id === "orders-long") {
          // FE-03A: the existing native disclosure is an integrated record row.
          assert.ok(await evaluate('(()=>{const d=document.querySelector(".mz-record-details > .mz-record-expand"),card=d?.closest(".mz-record-card"),s=d?.querySelector("summary");return Boolean(d&&!d.open&&s?.checkVisibility()&&s.getBoundingClientRect().height>=44&&getComputedStyle(s).borderTopWidth==="0px"&&card.querySelector(".mz-record-action a")?.checkVisibility()&&!d.querySelector(".mz-record-facts")?.checkVisibility());})()'),"Closed order details retain visible primary action and quiet row");
          // Disclosure is native details/summary, not a button or link.
          await until(`(() => {
            const trigger=document.querySelector(".mz-record-details > details > summary");
            if (!trigger?.checkVisibility() || trigger.textContent.trim() !== "Детали заказа" || trigger.getAttribute("aria-disabled")==="true") return false;
            if (!trigger.parentElement.open) trigger.click();
            return trigger.parentElement.open;
          })()`);
          // Wait for the actual facts and completed reveal before taking layout measurements.
          await until(`(() => {
            const details=document.querySelector(".mz-record-details > details[open]");
            const facts=details?.querySelector(".mz-record-facts");
            return !!facts?.checkVisibility() && facts.getBoundingClientRect().height>0 &&
              facts.querySelectorAll(":scope > .mz-record-fact").length===5 &&
              !details.getAnimations({subtree:true}).some(animation=>animation.playState==="running" || animation.pending);
          })()`);
          return;
        }
        if (screen.id === "oauth-login") {
          await until('Boolean(document.querySelector(".auth-oauth-return .mz-quiet-signal[data-appearance=edge][role=alert]"))');
          return;
        }
        if (screen.id === "passkey-security" || screen.id === "security-methods") {
          const prefix = screen.id === "passkey-security" ? "Ключи" : "Способы";
          await until(`Boolean(document.querySelector(".mz-security-dock .mz-command-dock-trigger[aria-label^=" + ${JSON.stringify(prefix)} + "]"))`);
          await evaluate(`document.querySelector(".mz-security-dock .mz-command-dock-trigger[aria-label^=" + ${JSON.stringify(prefix)} + "]").click()`);
          await until(text(screen.id === "passkey-security" ? "Добавить ключ" : "Почта и пароль"));
          if (screen.id === "security-methods") assert.equal(await evaluate(
            '[...document.querySelectorAll("button")].some(b=>/^(Установить|Изменить) пароль$/.test(b.textContent.trim()))'),false);
          return;
        }
        if (screen.id === "connection-actions-open") {
          await click("Подключить другое устройство");
          await until(text("Показать ссылку"));
          return;
        }
        if (screen.id === "connection") {
          await click("Показать устройства");
          await until(text("Synthetic device"));
        } else {
          await click("Выбрать");
          await until(text("Проверьте условия"));
        }
      },
      screens: [
        { id: "login", path: "/login", ready: "Войти в кабинет", guest: true, measure: true },
        { id: "passkey-login", path: "/login", ready: "Вход", guest: true, passkeys: true, afterLoad: true },
        { id: "login-quick-first", path: "/login", ready: "Быстрый вход", guest: true, passkeys: true, oauth: true, telegramOnly: true, quickMethod: null, afterLoad: true },
        { id: "login-quick-telegram", path: "/login", ready: "Быстрый вход", guest: true, passkeys: true, oauth: true, telegramOnly: true, quickMethod: "telegram", afterLoad: true },
        { id: "login-quick-passkey", path: "/login", ready: "Быстрый вход", guest: true, passkeys: true, oauth: true, telegramOnly: true, quickMethod: "passkey", afterLoad: true },
        { id: "passkey-security", path: "/account/security", ready: "Ключи доступа", passkeys: true, afterLoad: true },
        { id: "security-methods", path: "/account/security", ready: "Способы входа", afterLoad: true },
        { id: "maintenance", path: "/maintenance", ready: "Техническое обслуживание", guest: true, product: "maintenance" },
        { id: "registration-closed", path: "/register", ready: "Регистрация закрыта", guest: true, product: "closed" },
        { id: "login-registration-closed", path: "/login", ready: "Регистрация временно закрыта", guest: true, product: "closed" },
        { id: "payments-closed", path: "/account/plans", ready: "Покупка временно недоступна", product: "closed" },
        { id: "support-closed", path: "/account/support", ready: "Приём новых обращений временно прекращён", product: "closed" },
        { id: "register", path: "/register", ready: "Пароль", guest: true },
        { id: "forgot-password", path: "/forgot-password", ready: "Отправить ссылку", guest: true },
        { id: "activation-pending", path: "/activation", ready: "ручной активации", guest: true, noMail: true },
        { id: "verify-email", path: "/verify-email#token=" + emailToken, ready: "Почта подтверждена", guest: true },
        { id: "reset-password", path: "/reset-password#token=" + emailToken, ready: "Сохранить пароль", guest: true },
        { id: "oauth-login", path: "/login?error=OAUTH_DENIED", ready: "Быстрый вход", guest: true, oauth: true, measure: true, afterLoad: true },
        { id: "not-found", path: "/page-not-found", ready: "Страница не найдена", guest: true },
        { id: "dashboard", path: "/account", ready: "Показать ссылку", measure: true },
        { id: "subscription-unlimited", path: "/account/subscription", ready: "Бессрочно", subscription: "UNLIMITED" },
        { id: "dashboard-unlimited", path: "/account", ready: "Зарегистрировано устройств: 1 из 3", subscription: "UNLIMITED" },
        { id: "plans-unlimited", path: "/account/plans", ready: "У вас бессрочная подписка", subscription: "UNLIMITED" },
        { id: "subscription-empty", path: "/account", ready: "Нет подписки", subscription: "EMPTY" },
        { id: "subscription-first-device", path: "/account", ready: "Подключить устройство", devices: 0 },
        { id: "subscription-expiring", path: "/account", ready: "Подписка скоро истечёт", subscription: "EXPIRING" },
        { id: "subscription-expired", path: "/account", ready: "Подписка истекла", subscription: "EXPIRED" },
        { id: "subscription-delivery", path: "/account", ready: "Готовим подключение", subscription: "WAITING" },
        { id: "subscription-held", path: "/account", ready: "Доступ приостановлен", subscription: "HELD" },
        { id: "subscription-scheduled", path: "/account", ready: "Подписка запланирована", subscription: "SCHEDULED" },
        { id: "plans", path: "/account/plans", ready: offer.name },
        { id: "checkout", path: "/account/plans", ready: offer.name, afterLoad: true },
        { id: "checkout-multi", path: "/account/plans", ready: "MZT · 3 месяца", afterLoad: true },
        { id: "order", path: "/account/orders/order-smoke", ready: "Попытки оплаты" },
        { id: "order-refunds", path: "/account/orders/order-smoke", ready: "Подтверждённые возвраты", captureSelector:'[aria-label="Подтверждённые возвраты"]' },
        { id: "orders", path: "/account/orders", ready: offer.name },
        { id: "orders-long", path: "/account/orders", ready: longOrderName, afterLoad: true },
        { id: "subscription", path: "/account/subscription", ready: "Состояние подписки", afterLoad: true },
        { id: "connection", path: "/account/connect", ready: "Выберите платформу", afterLoad: true },
        { id: "connection-actions-open", path: "/account/connect", ready: "Выберите платформу", afterLoad: true },
        { id: "notices", path: "/account/notices", ready: "Сервисное обновление" },
        { id: "notices-unread", path: "/account/notices", ready: "Сервисное обновление" },
        { id: "support", path: "/account/support", ready: "Мои обращения" },
        { id: "support-thread", path: "/account/support/case-smoke", ready: "Можно уточнить?" },
        { id: "security", path: "/account/security", ready: "Safari · iOS" },
        { id: "profile-verified", path: "/account/security", ready: "Подтверждена", profileVariant: "verified" },
        { id: "profile-no-email", path: "/account/security", ready: "Не добавлена", profileVariant: "no-email" },
        { id: "profile-no-name", path: "/account/security?purchaseName=1", ready: "Сохранить имя", profileVariant: "no-name" },
      ] });
    if (process.env.MZT_VISUAL_DIR && process.env.MZT_CAPTURE_SCREENSHOTS !== "false") {
      const images = (await readdir(process.env.MZT_VISUAL_DIR, {recursive:true})).filter(name=>/^web\/security-\d+[.]png$/.test(name));
      for (const width of [390,1440]) assert.ok(images.includes("web/security-"+width+".png"));
      const commerceImages = await readdir(process.env.MZT_VISUAL_DIR, {recursive:true});
      for(const name of ["login-quick-first","login-quick-telegram","login-quick-passkey"])
        for(const width of [320,390,1440]) assert.ok(commerceImages.includes("web/"+name+"-"+width+".png"),"Quick-entry visual evidence: "+name+" at "+width);
      for(const name of ["order","order-refunds","orders","checkout-multi"])
        for(const width of [320,390,1440]) assert.ok(commerceImages.includes("web/"+name+"-"+width+".png"),"Client commerce evidence: "+name+" at "+width);
      console.log("04B client PNG files:",images.length,images.sort().join(" "));
    }
  }
  }
} finally {
  chromium?.ws.close();
  await chromium?.close();
  server.closeAllConnections();
  server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
}

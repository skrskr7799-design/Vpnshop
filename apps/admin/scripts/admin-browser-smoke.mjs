import { captureContextualState } from "../../../scripts/capture-contextual-state.mjs";
// Run with node >=22 and a local Chromium after building @vpn/admin.
// All backend responses are synthetic; the browser uses the real bundled client.
import assert from "node:assert/strict";
import { launchChromium } from "../../../scripts/smoke-chromium.mjs";
import { serveAsset, visualQa } from "../../../scripts/visual-qa.mjs";
import { verifyMobileCommandDeck } from "../../../scripts/smoke-mobile-sidebar.mjs";
import { focusGenesisField, releaseGenesisFocus } from "../../../scripts/smoke-genesis-focus.mjs";
import { captureAtelierNavigation } from "../../../scripts/atelier-fast-browser.mjs";
import { verifyComposerMotion } from "../../../scripts/smoke-composer-motion.mjs";
import { once } from "node:events";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const dist = resolve(import.meta.dirname, "../dist");
const profile = await mkdtemp(join(tmpdir(), "mzt-admin-smoke-"));
const now = new Date().toISOString();
let signedIn = false;
let contextNoticeFixture = false;
let mixedNoticeFixture = false;
let activationFixture = false;
let activationVersion = 1;
let allowActivationWithoutReference = false;
let activationDone = false;
let initialOffer = null;
let grantCase = null;
let grantAttempts = [];
let grantProofs = [];
let role = "OWNER";
// Use exact server permission groups for the dedicated full-role matrix.
// Keep the earlier narrow synthetic permission scenarios unchanged.
const permissionSource = await readFile(new URL("../../api/src/modules/admin/admin.permissions.ts", import.meta.url), "utf8");
function permissionGroup(name) {
  const group = permissionSource.match(new RegExp("const " + name + " = \\[([\\s\\S]*?)\\] as const;"));
  assert.ok(group, "Server permission group missing: " + name);
  const entries = [...group[1].matchAll(/"([^"]+)"/g)].map(match=>match[1]);
  assert.ok(entries.length && entries.length===new Set(entries).size, "Invalid permission group: " + name);
  return entries;
}
const operationalPermissions = permissionGroup("operational");
const restrictedPermissions = permissionGroup("restricted");
const ownerPermissions = permissionGroup("owner");
assert.match(permissionSource, /OWNER: PERMISSIONS,\s*ADMIN: \[\.\.\.operational, \.\.\.restricted\],\s*SUPPORT: operational/);
const fullRolePermissions = {
  OWNER: [...operationalPermissions,...restrictedPermissions,...ownerPermissions],
  ADMIN: [...operationalPermissions,...restrictedPermissions],
  SUPPORT: operationalPermissions,
};
let roleMatrix = false;
const roleMatrixReads = [];
let capturingScreens = false;
let customerRight = "ACTIVE";
let panelDevicesReady = false;
let emptyDeviceTotal = null;
let panelAccessReadStatus = 200, panelDeviceReadStatus = 200, planVersionReadStatus = 200;
let holdPanelAccessRead = false;
let customerPortalFixture = false;
let registryCustomer = false;
let supportPaginationFixture = false;
let refundVisualFixture = false;
// Granted for the subscription Portal scenario; explicitly revoked for the audience isolation scenario.
let subscriptionAdjustmentGranted = true;
let segmentSaveGate = Promise.resolve(), segmentCreateCalls = 0;
let panelDisabled = false;
let emptyObservations = false;
let diagnosticFixture = false;
let serviceReadStatus = 200;
let jobRevision = 3;
let jobCurrentRevision = 3;
let registrationMultipleClaims = false;
let accessMixedFixture = false;
let failedExactSearch = false;
let holdUsersRefresh = false;
let usersRefreshStatus = 200;
let usersRefreshRequests = 0;
let holdDashboard = false;
let dashboardNewCount = 18;
let dashboardUsersState = "FRESH";
let dashboardRequests = 0;
let holdAdminOpening = false;
let commandCalls = 0;
let draftCalls=0, draftKey, draftBody;
let receiptChecks=0;
let audiencePreviewCalls = 0;
let audienceApplyCalls = 0;
let audienceExportReads = 0, audienceExportStatus = 403;
const audienceExportFixture = "customer_id\r\nb1a2c3d4-1111-4222-8333-444455556666\r\n";
const audiencePreviewId = "fixture-preview";
let audiencePreviewExpiresAt;
let audienceEffect;
let planCreateCalls = 0;
let rejectedPlanKey;
let retryPlanKey;
let retryPlanBody;
let commandKey;
let commandBody;
const fixtureSignInPassword = ["local", "test", "password"].join("-");
const fixtureTemporary = ["fixture", "disposable", "2026"].join("-");
const fixtureReplacement = ["fixture", "replacement", "2026"].join("-");
const visitedStaffOperations = [];
let stepUps = 0;
let unreadNotices = 105;
let noticeReads = 0;
let notificationFetches = 0;
let campaignFetches = 0;
let campaignCursorFetches = 0;
let campaignFirstFetches = 0;
let serviceReads = 0;
let versionReads = 0;
let planHistoryPagination = false;
let planHistoryCursorReads = 0;
let planHistoryDeniedReads = 0;
let pendingSchedule = false;
let registrationReads = 0;
let holdRegistrationRead = false;
let staffKeyReads = 0;
let customerKeyMode = "normal";
let managedSessionReadStatus = 200;
let inventoryExpectedTotal = 251;
let inventoryOffset = 50, inventoryFetches = 0;
let inventoryReadStatus = 200;
let findingReadStatus = 200;
let findingApproval = "a".repeat(64);
const findingPreview = {panelExpiresAt:"2027-01-01T00:00:00.000Z",paidEndsAt:"2027-02-01T00:00:00.000Z",localEndAt:"2027-02-02T00:00:00.000Z",resultEndsAt:"2027-02-02T00:00:00.000Z",deviceLimit:5};
const customer = { activation: "PENDING", emailVerified: false, id: "id-customer", email: "p•••@example.invalid", status: "ACTIVE", createdAt: now };
const plan = { id: "fixture-plan", name: "MZT Standard", code: "standard", revision: 1, deviceLimit: 5, isActive: true };
const ticket = { id: "case-1", customer: customer.email, userId: customer.id, createdAt: now, subject: "Уточнение по выдаче доступа", category: "DELIVERY", orderId: "order-1", status: "OPEN",
  priority: "HIGH", assignee: "team-operator", assigneeId: "staff-001", unread: 2, updatedAt: now };
const html = '<img src=x onerror="window.adminUnsafe=true">';
const order = { id: "order-1", userId: customer.id, status: "PAID", delivery: "VERIFY_PENDING", version: 2,
  createdAt: now, revision: 3, allocated: true, entitlement: "ACTIVE",
  snapshot: { name: "MZT Standard", durationMonths: 3, deviceLimit: 5, price: { amountMinor: 27000, currency: "RUB" } },
  attempts: [{ status: "SUCCEEDED", providerTime: now }], allocation: { amountMinor: 27000, currency: "RUB" },
  period: { startAt: now, deviceLimit: 5 }, job: { id: "job-pending", status: "VERIFY_PENDING" },
  observations: [{ status: "STALE", receivedAt: now }] };
const job = { id: "job-pending", status: "VERIFY_PENDING", revision: 3, currentRevision: 3, attempts: 2, userId: customer.id, leaseUntil: null };
const movement = { id: "capture-001", kind: "CAPTURE", currency: "RUB", amountMinor: "27000", providerTime: now, allocation: { id: "allocation-001", orderId: order.id } };
const unsettledMovement = { ...movement, id: "movement-002", currency: "USD", allocation: null };
const paymentAttempt = { id: "attempt-001", orderId: order.id, status: "SUCCEEDED", amount: 27000, currency: "RUB", channel: "PLATEGA", provider: "PLATEGA", createdAt: now, updatedAt: now, nextCheckAt: null };
const paymentCase = { id: "case-payment-001", kind: "UNKNOWN", status: "OPEN", priority: 2, nextCheckAt: now, updatedAt: now, version: 1 };
const staff = { username: "team-operator", id: "staff-001", email: "team@example.invalid", role: "ADMIN", version: 3, status: "ACTIVE", enrollmentState: "ENROLLED" };
const session = { id: "session-fixture-001", userAgent: "Raw fixture UA must not render", current: true, state: "ACTIVE", createdAt: now, lastSeenAt: now, expiresAt: now, revokedAt: null,
  client: { deviceType: "mobile", browser: "Safari", os: "iOS" }, network: { prefix: "192.0.2.0/24", source: "login", approximateCity: null } };
const expiredSession = { ...session, id: "session-expired", current: false, state: "EXPIRED", client: null, network: { prefix: null, source: "login" } };
let auditComparisonFixture=false;
const historical = { id: "audit-fixture-001", action: "plan.publish", actorId: staff.id, actorUsername: staff.username, permission: "plans:write",
  entityId: plan.id, commandId: "local-audit-command", reason: "Локальная проверка", createdAt: now };
const listCustomer = Array.from({ length: 1010 }, (_, index) => index === 0 ? customer : {
  ...customer, id: "synthetic-operator-list-record-" + index, email: "synthetic-long-identifier-" + index + "•••@example.invalid",
});
const pages = items => ({ items, nextCursor: null });
const block = (data, state = "FRESH") => ({ data, state, observedAt: now });
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };
const server = createServer(async (req, res) => {
  const { pathname: path, searchParams } = new URL(req.url, "http://127.0.0.1");
  if (!path.startsWith("/api/")) {
    const filename = path.startsWith("/assets/") ? join(dist, path) : join(dist, "index.html");
    try {
      serveAsset(req, res, mime[extname(filename)] ?? "application/octet-stream", filename, await readFile(filename));
    } catch { res.writeHead(404).end(); }
    return;
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const input = chunks.length ? JSON.parse(Buffer.concat(chunks)) : {};
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  const json = (body, status = 200) => res.writeHead(status).end(JSON.stringify(body));
  if (signedIn && path === "/api/notifications") notificationFetches++;
  if (signedIn && path === "/api/notifications") return json({
    unreadCount: unreadNotices, supportAcceptingNew: true, nextCursor: null,
    items: unreadNotices ? [{ id: "fixture-ticket-event", kind: "CREATED", priority: "URGENT",
      reference: "case-1", destination: "/support/case-1", createdAt: now }, ...(contextNoticeFixture ? [{id:"fixture-context-event",kind:"CUSTOMER_REPLY",reference:"case-2",destination:"/support/case-2",createdAt:now}] : []), ...(mixedNoticeFixture ? [{id:"fixture-finance-event",kind:"PAYMENT_CASE",reference:"payment-fixture",destination:"/payments/cases/payment-fixture",createdAt:now}] : [])] : [],
  });
  if (signedIn && path === "/api/notifications/read") {
    assert.equal(input.id, "fixture-ticket-event");
    noticeReads++;
    unreadNotices = 0;
    return res.writeHead(204).end();
  }
  if (path === "/api/auth/login") {
    if (input.password !== fixtureSignInPassword) return json({ error: { code: "INVALID_CREDENTIALS" } }, 401);
    if (input.username === "initial-owner") { role = "OWNER"; return json({ step: "change_password", stageToken: "initial-only" }); }
    role = input.username.startsWith("support") ? "SUPPORT" : "OWNER";
    return json({ step: "verify_2fa", stageToken: "synthetic-only" });
  }
  if (path === "/api/auth/password/change-temporary") {
    assert.equal(input.stageToken, "initial-only");
    assert.equal(input.password, fixtureReplacement);
    signedIn = true;
    return json({ step: "authenticated" });
  }
  if (path === "/api/auth/2fa/verify") {
    if (input.code !== "123456") return json({ error: { code: "INVALID_CODE" } }, 401);
    signedIn = true;
    return json({});
  }
  // Public capability is queried before sign-in, unlike key records.
  if (path === "/api/auth/staff-passkeys/capability") return json({ enabled: true });
  if (!signedIn) return json({ error: { code: "UNAUTHENTICATED" } }, 401);
  if (path === "/api/auth/logout") { signedIn = false; return res.writeHead(204).end(); }
  const admin = role === "OWNER" || (roleMatrix && role === "ADMIN");
  if (roleMatrix && req.method === "GET") roleMatrixReads.push(path);
  const permissions = roleMatrix || refundVisualFixture ? fullRolePermissions[role] : ["dashboard:read", "users:read", "orders:read", "plans:read", "support:read", "support:reply", "ops:read", "jobs:read",
    ...(admin ? ["jobs:write", "bindings:write", "access:write", "plans:write", "finance:read", "audit:read", "staff:read", "staff:write", "users:create", "users:write", "security:self", "support:write", "settings:write", ...(subscriptionAdjustmentGranted ? ["subscription:adjust"] : [])] : [])];
  if (path === "/api/me") {
    for (let i = 0; holdAdminOpening && i < 200; i++) await delay(50);
    return json({ sessionId:"fixture-session-"+role, user: { id: role, username: role.toLowerCase(), email: role.toLowerCase() + "@example.invalid", role },
      security: { policy: "required", enrolled: true, requiresTotp: true, version: 3 }, permissions });
  }
  if (path === "/api/dashboard") {
    dashboardRequests++;
    for (let i = 0; holdDashboard && i < 200; i++) await delay(50);
    return json({ asOf: now, range: { from: "2026-11-01T00:00:00Z", to: "2026-12-01T00:00:00Z" }, users: block({ total: 1010, new: dashboardNewCount, ...(admin ? { paidInWindow: 3 } : {}) }, dashboardUsersState), subscriptions: block({ active: 82, panelReady: 75 }), orders: block({ paid: 56 }),
    jobs: block({ overdue: 3, errors: 1 }), payments: block({ stuck: 1, awaiting: 2 }), support: block({ open: 2 }), panel: block(null, "UNAVAILABLE"),
    worker: block(null, "STALE"), alerts: [{ kind: "jobs", reasonCode: "JOBS_OVERDUE" }], ...(admin ? { finance: block([{ currency: "RUB", captured: "100" }]) } : {}) });
  }
  if (path === "/api/users/search" && req.method === "POST") {
    assert.equal(new URL(req.url, "http://127.0.0.1").search, "");
    if (failedExactSearch) return json({ error: { code: "INTERNAL" } }, 503);
    return json({ ...pages(input.query === "synthetic@example.invalid" || input.userId === customer.id ? [customer] : []), truncated: false });
  }
  if (path === "/api/users") {
    if (searchParams.get("status") === "ACTIVE" && !searchParams.has("cursor")) {
      usersRefreshRequests++;
      for (let i = 0; holdUsersRefresh && i < 200; i++) await delay(50);
      if (usersRefreshStatus !== 200) return json({ error: { code: usersRefreshStatus === 403 ? "FORBIDDEN" : "INTERNAL" } }, usersRefreshStatus);
    }
    if (!process.env.MZT_VISUAL_DIR) return json(pages([customer]));
    const start = Number(searchParams.get("cursor") ?? 0);
    const limit = Number(searchParams.get("limit") ?? 25);
    return json({ items: listCustomer.slice(start, start + limit), nextCursor: start + limit < listCustomer.length ? String(start + limit) : null });
  }
  if (path === "/api/users/registrations") {
    if (!admin) return json({ error: { code: "FORBIDDEN" } }, 403);
    registrationReads++;
    for (let i=0;holdRegistrationRead && i<200;i++) await delay(50);
    if (activationFixture && activationDone) return json(pages([]));
    return json(pages([{ ...(activationFixture && allowActivationWithoutReference && { activationPolicyVersion: activationVersion, multipleClaims: registrationMultipleClaims }),
      id:"registration-fixture", email:"pending@example.invalid", state:"AWAITING_REVIEW", createdAt:now, expiresAt:new Date(Date.parse(now)+86400000).toISOString(), version:now }]));
  }
  if (path === "/api/users/id-customer/notices") {
    if (!admin) return json({ error: { code: "FORBIDDEN" } }, 403);
    return json(pages([{ id:"customer-notice-fixture", title:"Сервисное сообщение", body:"Проверка доставки уведомления.", marketing:false, createdAt:now, readAt:null }]));
  }
  if (path === "/api/users/id-customer/passkeys") {
    if (!admin || customerKeyMode==="denied") return json({error:{code:"FORBIDDEN"}},403);
    if (customerKeyMode==="stale") return json({error:{code:"UNAVAILABLE"}},503);
    if (customerKeyMode==="empty" || customerKeyMode==="disabled") return json({...pages([]),enabled:customerKeyMode!=="disabled"});
    return json(pages([{id:"key-customer",label:"Ключ клиента",createdAt:now,lastUsedAt:null},{id:"key-customer-2",label:"Резервный ключ клиента",createdAt:now,lastUsedAt:now}]));
  }
  if (path === "/api/users/id-customer/sessions") {
    if (managedSessionReadStatus!==200) return json({error:{code:managedSessionReadStatus===403?"FORBIDDEN":"UNAVAILABLE"}},managedSessionReadStatus);
    if (!admin) return json({ error: { code: "FORBIDDEN" } }, 403);
    const section=searchParams.get("section");
    return json({...pages([...(section!=="history"?[{...session,current:false,network:null}]:[]),...(section!=="active"?[expiredSession]:[])]),sessionCounts:{active:1,history:1}});
  }
  if (path === "/api/orders") return json(pages([order]));
  if (path === "/api/orders/order-1") return json(order);
  if (path === "/api/orders/order-1/refunds") return json(pages(refundVisualFixture ? [
    {id:"refund-001",amountMinor:"27000",currency:"RUB",expiresAt:now,status:"AWAITING_APPROVAL",initiatorId:"other"},
    {id:"refund-002",amountMinor:"49000",currency:"RUB",expiresAt:now,status:"AWAITING_APPROVAL",initiatorId:role},
    {id:"refund-003",amountMinor:"300",currency:"XTR",expiresAt:now,status:"EXPIRED",initiatorId:"other"},
    {id:"refund-004",amountMinor:"1250",currency:"USD",expiresAt:now,status:"APPROVED_WAITING_PROVIDER",initiatorId:"other"},
  ] : []));
  if (path === "/api/orders/order-1/finance") return json(pages(searchParams.get("kind") === "attempts" ? [paymentAttempt] : [movement]));
  if (path === "/api/payments/attempts") return json(pages([paymentAttempt]));
  if (path === "/api/payments/cases") return json(pages([paymentCase]));
  if (path === "/api/payments/cases/case-payment-001") return json(paymentCase);
  if (path === "/api/payments/transactions") return json(pages([movement, unsettledMovement]));
  if (path === "/api/jobs") return json(pages([job]));
  if (path === "/api/jobs/job-pending") return json({...job,revision:jobRevision,currentRevision:jobCurrentRevision});
  if (path === "/api/staff") return json(pages([searchParams.get("status")==="ARCHIVED" ? {...staff,status:"ARCHIVED"} : staff]));
  if (path === "/api/staff/invitations") return json(pages([{id:"invite-04",email:"new@example.invalid",role:"SUPPORT",status:"ACTIVE",expiresAt:now},{id:"invite-05",email:"used@example.invalid",role:"ADMIN",status:"CONSUMED",expiresAt:now}]));
  if (path === "/api/staff/staff-001/resets") return json(pages([{id:"reset-04",caseId:"CASE-04",actorId:"other",canApprove:true,status:"PENDING",expiresAt:now},{id:"reset-05",caseId:"CASE-05",actorId:"other",canApprove:false,status:"CANCELED",expiresAt:now}]));
  if (path === "/api/staff/staff-001/passkeys") return json(pages([{id:"key-04",label:"Ключ оператора",createdAt:now,lastUsedAt:null},{id:"key-05",label:"Резервный ключ",createdAt:now,lastUsedAt:now}]));
  if (path === "/api/staff/retired") return json({...staff,id:"retired",status:"DEACTIVATED"});
  if (path === "/api/staff/archived") return json({...staff,id:"archived",status:"ARCHIVED"});
  if (path === "/api/staff/staff-001") return json(staff);
  if (path === "/api/staff/staff-001/sessions" || path === "/api/auth/sessions") {
    const section=searchParams.get("section"),current=path==="/api/auth/sessions";
    return json({...pages([...(current||section!=="history"?[{...session,current,idleExpiresAt:now}]:[]),...(section!=="active"?[{...expiredSession,idleExpiresAt:null}]:[])]),sessionCounts:{active:1,history:1}});
  }
  if (path === "/api/auth/staff-passkeys") { staffKeyReads++; return json({ items: [{ id: "fixture-staff-key", label: "Ключ сотрудника", createdAt: now, lastUsedAt: null }] }); }
  if (path === "/api/audit") return json(pages([historical]));
  if (path === "/api/audit/audit-fixture-001") return json(auditComparisonFixture ? {...historical,action:"staff.role",outcome:"SUCCEEDED",entityId:staff.id,delta:{userId:staff.id,before:"SUPPORT",after:"ADMIN",version:3}} : historical);
  if (path === "/api/subscriptions") {
    const distant = "2101-01-02T01:00:00.000Z";
    const current = { id: "cc936e84-5d6d-44a2-b783-257a666c10e1", userId: customer.id, customer: customer.email,
      right: "ACTIVE", delivery: "REVIEW", revision: 3, termType: "UNLIMITED", endsAt: distant, deviceLimit: 7,
      panelBinding: null, _count: { periods: 1 }, nextBoundaryAt: distant, currentPeriod: { startAt: now, effectiveEndAt: distant } };
    const finite = { ...current, id: "bf6dca71-c42e-4cda-8c7f-ff2a415be71d", userId: "930ae09b-1190-4206-8c35-fd74cb29cf74",
      customer: "MZT_Test", delivery: "READY", deviceLimit: 3, termType: "FINITE", endsAt: new Date(Date.parse(now)+86400000).toISOString(),
      nextBoundaryAt: new Date(Date.parse(now)+86400000).toISOString(),
      currentPeriod: { startAt: now, effectiveEndAt: new Date(Date.parse(now)+86400000).toISOString() } };
    const items = [current, finite].filter(row => ["right", "delivery", "term"].every(key =>
      !searchParams.has(key) || searchParams.get(key) === row[key === "term" ? "termType" : key]));
    return json({ ...pages(items), unlimitedCount: 1, counts: { total: items.length, ACTIVE: items.length, EXPIRED: 0, HELD: 0,
      SCHEDULED: 0, REVIEW: Number(items.includes(current)), UNLIMITED: Number(items.includes(current)) } });
  }
  if (path === "/api/config") return json({ version: 1, product: { brandName: "Компания «Магазин связи»" } });
  if (path === "/api/operations/status") serviceReads++;
  if (path === "/api/operations/status" && serviceReadStatus !== 200) return json({error:{code:serviceReadStatus===403?"FORBIDDEN":"INTERNAL"}},serviceReadStatus);
  if (path === "/api/operations/status" && diagnosticFixture) return json({ asOf: now,
    product: { registration: false, payments: false, support: true, maintenance: false, remnawave: "CONFIGURED_UNVERIFIED", runtimeConfigVersion: 17, privateToken: "MZT_DIAG_SECRET_FIXTURE" },
    services: [
      { key: "panel", state: "STALE", observedAt: now, reasonCode: "PANEL_PROBE_FAILED", data: { version: "2.7.4", token: "MZT_DIAG_SECRET_FIXTURE" } },
      { key: "worker", state: "UNAVAILABLE", observedAt: null, reasonCode: "MZT_DIAG_SECRET_FIXTURE", data: { ready: false, nested: { secret: "MZT_DIAG_SECRET_FIXTURE" } } },
      { key: "constructor", state: "UNAVAILABLE", observedAt: null, reasonCode: null, data: null },
    ], alerts: [] });
  if (path === "/api/operations/status") return json({ asOf: now, ...(admin && { panelAccessReview: 1 }),
    product: { registration: true, payments: false, support: true, maintenance: false, remnawave: panelDisabled ? "DISABLED" : "CONFIGURED_UNVERIFIED", smtp: "DISABLED", telegram: "CONFIGURED_UNVERIFIED", google: "DISABLED", platega: "CONTRACT_BLOCKED" }, services: emptyObservations ? [] : [
    { key: "worker", state: "STALE", observedAt: now, data: null, reasonCode: "WORKER_STALE" },
    { key: "panel", state: "UNAVAILABLE", observedAt: null, data: null, reasonCode: panelDisabled ? "PANEL_DISABLED" : "PANEL_UNAVAILABLE" },
  ], alerts: [{ id: "worker", kind: "worker", reasonCode: "WORKER_STALE" },
    ...(!panelDisabled ? [{ id: "panel", kind: "panel", reasonCode: "PANEL_UNAVAILABLE" }] : [])] });
  const identityRules = { addEmail: true, changeEmail: false, linkTelegram: true, replaceTelegram: false, linkGoogle: true, unlink: true };
  if (path === "/api/users/id-customer/identity-limits" && role === "OWNER")
    return json({ version: 0, denied: [], effective: identityRules });
  if (path === "/api/operations/settings" && admin) return json({
    ...(role === "OWNER" && { identityRules, activationRules: { mode: "HYBRID", email: false, google: true, telegram: true } }),
    version: activationVersion, allowActivationWithoutReference, registrationEnabled: true,
    emailRegistrationEnabled: true, telegramRegistrationEnabled: false, googleRegistrationEnabled: false,
    subscriptionLinkAllowed: true, fulfillmentLagWarnSeconds: 900, paymentLagWarnSeconds: 900 });
  if (path === "/api/operations/adoption/pending") return json(pages([
    { id:"adoption-queue-fixture", userId:customer.id, customerName:"AdoptionFixture", remoteUserId:"781",
      code:"PANEL_VISIBLE_CANDIDATE", adoptionState:null, adoptionAvailable:true, rejectionAvailable:true,
      contactSummary:{expiresAt:now,deviceLimit:null,methods:["EMAIL"]}, createdAt:now },
  ]));
  if (path === "/api/operations/adoption/conflicts") return json(pages([
    { id:"adoption-queue-conflict", userId:customer.id, customerName:"ConflictFixture", remoteUserId:"782",
      code:"PANEL_CONTACT_AMBIGUOUS", adoptionState:"REVIEW", adoptionAvailable:false, createdAt:now },
  ]));
  if (path === "/api/operations/adoption/adopted") return json(pages([
    { id:"adoption-queue-adopted", userId:customer.id, customerName:"AdoptedFixture", remoteUserId:"783",
      code:"PANEL_VISIBLE_CANDIDATE", adoptionState:"ADOPTED", adoptionAvailable:false, createdAt:now },
  ]));
  if (path === "/api/operations/adoption/rejected") return json(pages([
    { id:"adoption-queue-rejected", userId:customer.id, customerName:"RejectedFixture", remoteUserId:"784",
      code:"PANEL_VISIBLE_CANDIDATE", adoptionState:"REJECTED", adoptionAvailable:false, reopenAvailable:true, createdAt:now },
  ]));
  if (path === "/api/operations/inventory") inventoryFetches++;
  if (path === "/api/operations/inventory" && inventoryReadStatus !== 200) return json({error:{code:inventoryReadStatus===403?"FORBIDDEN":"INTERNAL"}},inventoryReadStatus);
  if (path === "/api/operations/inventory") return json({ configured: true, pageSize: 50, cadenceSeconds: 10,
    ...pages([{ id: "inventory-fixture", status: "RUNNING", offset: inventoryOffset, expectedTotal: inventoryExpectedTotal, matched: 48, unbound: 1, conflicts: 1, createdAt: now },
      { id: "inventory-completed", status: "COMPLETED", offset: 251, expectedTotal: 251, matched: 249, unbound: 1, conflicts: 1,
        createdAt: now, adoptionAvailable: true, adoptionQueued: 1 }]) });
  if (path === "/api/operations/inventory/inventory-completed/findings" && findingReadStatus !== 200) return json({error:{code:findingReadStatus===403?"FORBIDDEN":"INTERNAL"}},findingReadStatus);
  if (path === "/api/operations/inventory/inventory-completed/findings") return json(pages([
    { id: "profile-finding", userId: customer.id, remoteUserId: "771", code: "PANEL_CONTACT_CANDIDATE", adoptionState: null, adoptionAvailable: true, createdAt: now },
    { id: "profile-adopted", userId: "customer-fixture-2", remoteUserId: "772", code: "PANEL_CONTACT_CANDIDATE", adoptionState: "ADOPTED",
      adoptionCode: "PANEL_PROFILE_ADOPTED", adoptionAvailable: false, createdAt: now },
    { id:"finding-conflict-confirm", userId:customer.id,remoteUserId:"773",code:"PANEL_CONTACT_LOCAL_SUBSCRIPTION",adoptionState:"REVIEW",adoptionCode:"PANEL_ADOPTION_CONFIRM_REQUIRED",adoptionAvailable:true,createdAt:now,
      adoptionPreview:{...findingPreview,approval:findingApproval,resolvable:true}},
    { id:"finding-conflict-blocked", userId:"customer-fixture-3",remoteUserId:"774",code:"PANEL_CONTACT_LOCAL_SUBSCRIPTION",adoptionState:"REVIEW",adoptionCode:"PANEL_ADOPTION_LOCAL_RIGHTS",adoptionAvailable:true,createdAt:now,
      adoptionPreview:{...findingPreview,approval:"c".repeat(64),resolvable:false}},
    { id:"finding-invalid",userId:"customer-fixture-4",remoteUserId:"775",code:"PANEL_CONTACT_LOCAL_SUBSCRIPTION",adoptionState:"REVIEW",adoptionAvailable:true,createdAt:now,
      adoptionPreview:{...findingPreview,approval:"invalid",resolvable:true}},
  ]));
  if (path === "/api/operations/panel-access") return json(pages([
    { id: "panel-action-fixture", kind: "ROTATE", status: "REVIEW", userId: customer.id, updatedAt: now },
  ]));
  if (path === "/api/users/id-customer/panel-access") {
    for(let i=0;holdPanelAccessRead && i<200;i++)await delay(50);
    if(panelAccessReadStatus!==200)return json({error:{code:panelAccessReadStatus===403?"FORBIDDEN":"INTERNAL"}},panelAccessReadStatus);
  }
  if (path === "/api/users/id-customer/panel-devices" && panelDeviceReadStatus!==200) return json({error:{code:panelDeviceReadStatus===403?"FORBIDDEN":"INTERNAL"}},panelDeviceReadStatus);
  if (path === "/api/users/id-customer/panel-access") return json({ enabled: true, linkAllowed: true, remaining: 1, version: now,
    actions: panelDevicesReady ? [] : [...(accessMixedFixture ? [{id:"panel-completed-fixture",kind:"UNLINK_ONE",status:"CONFIRMED",createdAt:now,updatedAt:now}] : []), { id: "panel-action-fixture", kind: "ROTATE", status: "REVIEW", createdAt: now, updatedAt: now }] });
  if (path === "/api/users/id-customer/panel-devices" && emptyDeviceTotal !== null) return json({total:emptyDeviceTotal,limit:5,items:[]});
  if (path === "/api/users/id-customer/panel-devices") return json({total:2,limit:5,items:[
    {selector:"a".repeat(64),model:"Synthetic Android",platform:"Android",registeredAt:now,updatedAt:now},
    {selector:null,model:null,platform:"Windows",registeredAt:now,updatedAt:now},
  ]});
  if (initialOffer && path === "/api/users/id-customer") return json({ ...customer, activation: "ACTIVE", right: "EMPTY",
    initialOffer, subscription: null, version: now, identities: [] });
  if (path === "/api/users/id-customer") return json({ ...customer, right: customerRight,
    coverage: customerRight === "EMPTY" ? null : registryCustomer ?
      { endsAt: "2101-01-02T01:00:00.000Z", termType: "UNLIMITED", deviceLimit: 7, delivery: "REVIEW" } : { endsAt: new Date(Date.parse(now) + 20 * 86_400_000).toISOString(), deviceLimit: 5, delivery: "READY" },
    subscription: customerPortalFixture ? { id: "fixture-subscription", revision: 2, canChange: true, legacy: false, nextBoundaryAt: now, binding: { username: "fixture-user", panelInstance: "fixture-panel", remoteUserId: "remote-fixture", confirmedAt: now, confirmedRevision: 2, blockedReason: null, disabledByShop: false }, holds: [] } : capturingScreens ? { id: "fixture-subscription", revision: 2, binding: { confirmedAt: now, confirmedRevision: 2 }, holds: [] } : null, version: now,
    ...(customerPortalFixture && { subscriptionLinkPolicy: "INHERIT" }),
    identities: [{ provider: "EMAIL" }, { provider: "TELEGRAM" }],
    ...(admin && { access: { hasPassword: true, mailAvailable: false, emailResetEligible: false } }) });
  if (path === "/api/users/id-customer/periods") return json(pages([{ id: "period-fixture-001", orderId: order.id, serial: 1,
    startAt: now, endAt: now, deviceLimit: 5 }]));
  if (path === "/api/segments") return json(pages([{ id: "segment-demo", name: "Недавние регистрации", revision: 1, kind: "RECENT" }]));
  if (path === "/api/segments/campaign") return json({ items: [{ id: "campaign-fixture", queuedAt: now, total: 150 }] });
  if (path === "/api/segments/campaign/campaign-fixture") { campaignFetches++; if (searchParams.get("after") === "campaign-page-2") campaignCursorFetches++; else if (!searchParams.has("after")) campaignFirstFetches++; return json({ items: [{ id: customer.id, status: "DELIVERED" }], total: 150, processed: 128, completedAt: null, next: searchParams.has("after") ? null : "campaign-page-2" }); }
  if (path === "/api/segments/preview/" + audiencePreviewId + "/export") {
    audienceExportReads++;
    if(audienceExportStatus!==200)return json({error:{code:"FORBIDDEN"}},audienceExportStatus);
    return res.writeHead(200,{"Content-Type":"text/csv; charset=utf-8","Content-Disposition":"attachment; filename=audience.csv","Cache-Control":"private, no-store"}).end(audienceExportFixture);
  }
  if (path === "/api/segments/preview/" + audiencePreviewId) return json({ recipients: [{ id: customer.id }], expiresAt: audiencePreviewExpiresAt });
  if (path === "/api/plans") return json(pages([plan]));
  if (path === "/api/plans/fixture-plan/versions") {
    versionReads++;
    if (searchParams.get("cursor") === "offer-history-older") planHistoryCursorReads++;
    if(planVersionReadStatus!==200){
      if(planVersionReadStatus===403)planHistoryDeniedReads++;
      return json({error:{code:planVersionReadStatus===403?"FORBIDDEN":"INTERNAL"}},planVersionReadStatus);
    }
    const current = { id: "offer-002", version: 2, name: plan.name, amount: 11000, currency: "RUB", deviceLimit: 5,
      durationMonths: 1, publishedAt: now, withdrawnAt: null, priceActive: true, catalogAvailable: true };
    const usd = { ...current, id: "offer-usd", durationMonths: 3, currency: "USD", amount: 599 };
    return json({ plan, currentOffers: [current, usd], ...pages([
      { id: "offer-001", version: 1, name: plan.name, amount: 9000, currency: "RUB", deviceLimit: 3, durationMonths: 1, withdrawnAt: now },
      current,
    ]), ...(planHistoryPagination && !searchParams.has("cursor") ? {nextCursor:"offer-history-older"} : {}),
    publications: pendingSchedule ? [{ id: "pending", status: "SCHEDULED", dueAt: new Date(Date.now()+3600000).toISOString(),
      name: "Будущая публикация", amountMinor: 13000, currency: "RUB", durationMonths: 1 }] : [] });
  }
  if (path === "/api/plans/fixture-plan/publications") {
    const archived = { id: "publication-fixture", status: "CANCELED", dueAt: now, finishedAt: now,
      name: "Архивная публикация", amountMinor: 12000, currency: "RUB", durationMonths: 1 };
    return json(searchParams.get("cursor") === "older" ?
      pages([{ ...archived, id: "older", status: "SUPERSEDED", name: "Предыдущая публикация" }]) :
      { items: [archived], nextCursor: "older" });
  }
  if (path === "/api/support/assignees") return json({ items: [{ id: staff.id, username: staff.username }] });
  if (path === "/api/support/cases") return json(pages([{ ...ticket, customer: "Roman", customerIdentities: ["Email · " + customer.email, "Google подключён"] }]));
  if (path === "/api/support/cases/case-1" && supportPaginationFixture) {
    const messagePage=searchParams.get("cursor")??"latest", historyPage=searchParams.get("historyCursor")??"latest";
    const next=page=>page==="latest"?"middle":page==="middle"?"oldest":null;
    const index=page=>page==="latest"?3:page==="middle"?2:1;
    return json({case:{...ticket,customerIdentities:["Email · "+customer.email,"Google подключён"]},
      messages:{items:[{id:"message-"+messagePage,author:"CUSTOMER",text:"Сообщение страницы "+index(messagePage),createdAt:now}],nextCursor:next(messagePage)},
      history:{items:[{id:"event-"+historyPage,status:"OPEN",author:"STAFF",reason:"История страницы "+index(historyPage),createdAt:now}],nextCursor:next(historyPage)}});
  }
  if (path === "/api/support/cases/case-1") return json({ case: { ...ticket, customerIdentities: ["Email · " + customer.email, "Google подключён"] }, messages: pages([{ id: "msg", author: "CUSTOMER", text: capturingScreens ? "Платёж подтверждён. Когда появится доступ?" : html, createdAt: now }]),
    history: pages([]) });
  if (path === "/api/auth/sessions/revoke-others" && req.method === "POST") {
    visitedStaffOperations.push("revoke-others");
    return res.writeHead(204).end();
  }
  if (path === "/api/auth/step-up") {
    stepUps++;
    if (grantCase && input.operation === "subscription.initial") {
      grantProofs.push({targetId:input.targetId, expectedVersion:input.expectedVersion, command:input.command, reason:input.reason});
      if (input.code !== "123456") return json({error:{code:"INVALID_CODE"}},403);
    }
    if (input.code !== "123456" || !permissions.includes(input.permission) || !admin) return json({ error: { code: "FORBIDDEN" } }, 403);
    return json({ confirmationId: "confirmation-test" });
  }
  if (path === "/api/command-receipts/plan.update/fixture-plan") {
    receiptChecks++;
    assert.equal(req.method,"POST");
    assert.equal(req.headers["idempotency-key"],draftKey);
    assert.deepEqual(input,draftBody);
    assert.equal(input.confirmationId,undefined);
    if(receiptChecks===1) return json({status:"NOT_CONFIRMED"});
    return json({status:"SUCCEEDED",targetId:plan.id,operation:"plan.update",commandId:"draft-saved"});
  }
  if (path.startsWith("/api/commands/")) {
    const operation = path.split("/")[3];
    const receipt = body => json({status:"SUCCEEDED",targetId:decodeURIComponent(path.split("/")[4]),...body});
    if (activationFixture && operation === "settings.registration_activation") {
      assert.equal(role, "OWNER");
      assert.equal(input.expectedVersion, String(activationVersion));
      assert.equal(input.confirmationId, "confirmation-test");
      assert.deepEqual(input.command, { allowActivationWithoutReference: !allowActivationWithoutReference });
      allowActivationWithoutReference = !allowActivationWithoutReference;
      return receipt({ commandId: "activation-policy", result: { allowActivationWithoutReference, version: ++activationVersion } });
    }
    if (activationFixture && operation === "user.registration.activate") {
      assert.equal(role, "ADMIN");
      assert.equal(path.split("/")[4], "registration-fixture");
      assert.equal(input.expectedVersion, now);
      assert.equal(input.confirmationId, "confirmation-test");
      assert.ok(allowActivationWithoutReference);
      assert.deepEqual(input.command, { independentlyVerified: true, activationPolicyVersion: activationVersion });
      activationDone = true;
      return receipt({ commandId: "activated", result: { id: "user-fixture", active: true } });
    }
    if (operation === "subscription.initial" && initialOffer) {
      assert.equal(input.expectedVersion, initialOffer.version);
      assert.equal(input.confirmationId, "confirmation-test");
      assert.deepEqual(input.command, grantCase?.command ?? { manual: initialOffer.manual, term: initialOffer.manual ? "UNLIMITED" : "FINITE",
        deviceLimit: 4, ...(initialOffer.manual ? { expiresAt: initialOffer.preset } : { durationMonths: 1 }) });
      if (grantCase) {
        assert.equal(role,"OWNER");
        assert.equal(input.reason,grantCase.reason);
        const attempt = {key:req.headers["idempotency-key"],body:input};
        assert.ok(attempt.key);
        if (grantAttempts.length) assert.deepEqual(attempt,grantAttempts[0],"Replay must preserve the exact key and command envelope");
        grantAttempts.push(attempt);
        if (grantAttempts.length === 1 && grantCase.outcome === "stale") return json({error:{code:"VERSION_CONFLICT"}},409);
        if (grantAttempts.length === 1 && grantCase.outcome === "unknown") return json({error:{code:"UNAVAILABLE"}},503);
      }
      return receipt({ commandId: "initial-proof", result: { status: "WAITING_EXTERNAL" } });
    }
    if (operation === "segment.create") {
      assert.equal(role, "OWNER");
      assert.equal(decodeURIComponent(path.split("/")[4]), "new");
      assert.equal(input.expectedVersion, "0");
      assert.equal(input.confirmationId, undefined);
      assert.ok(typeof input.command.name === "string" && input.command.name.startsWith("FE-01"));
      segmentCreateCalls++;
      await segmentSaveGate;
      return receipt({commandId:"segment-saved-"+segmentCreateCalls,result:{id:"segment-created-"+segmentCreateCalls,revision:1}});
    }
    if (operation === "audience.preview") {
      assert.equal(role, "OWNER");
      assert.equal(input.expectedVersion, "0");
      assert.equal(input.confirmationId, undefined);
      assert.equal(decodeURIComponent(path.split("/")[4]), "all");
      assert.deepEqual(input.command, { kind: "MARKETING", title: "Fixture notice", body: "Fixture message" });
      audienceEffect = input.command; audiencePreviewCalls++;
      audiencePreviewExpiresAt = new Date(Date.now() + 900000).toISOString();
      return receipt({ commandId: "audience-preview-command", result: { id: audiencePreviewId, count: 1 } });
    }
    if (operation === "audience.apply") {
      assert.equal(role, "OWNER");
      assert.equal(input.expectedVersion, "0");
      assert.equal(input.confirmationId, "confirmation-test");
      assert.ok(input.reason.length >= 5);
      assert.equal(decodeURIComponent(path.split("/")[4]), audiencePreviewId);
      assert.deepEqual(input.command, audienceEffect);
      audienceApplyCalls++;
      return receipt({ commandId: "audience-apply-command", result: { id: audiencePreviewId, outcomes: [{ id: customer.id, status: "NO_CONSENT" }] } });
    }
    if (operation === "plan.create") {
      assert.equal(role, "OWNER");
      assert.equal(input.expectedVersion, "0");
      assert.equal(input.confirmationId, undefined);
      assert.equal(input.reason, undefined);
      assert.deepEqual(Object.keys(input.command).sort(), ["code", "deviceLimit", "name"]);
      assert.equal(input.command.name, "Тариф 東京");
      assert.equal(input.command.deviceLimit, 5);
      assert.equal(decodeURIComponent(path.split("/")[4]), input.command.code);
      assert.match(input.command.code, /^[a-z0-9][a-z0-9-]{1,30}$/);
      planCreateCalls++;
      if (planCreateCalls === 1) {
        assert.equal(input.command.code, "standard");
        rejectedPlanKey = req.headers["idempotency-key"];
        return json({ error: { code: "CODE_TAKEN" } }, 409);
      }
      assert.notEqual(req.headers["idempotency-key"], rejectedPlanKey);
      assert.notEqual(input.command.code, "standard");
      if (planCreateCalls === 2) {
        retryPlanKey = req.headers["idempotency-key"]; retryPlanBody = input;
        return json({ error: { code: "UNAVAILABLE" } }, 503);
      }
      assert.equal(req.headers["idempotency-key"], retryPlanKey);
      assert.deepEqual(input, retryPlanBody);
      return receipt({ commandId: "plan.create-saved", result: { id: "new-plan", version: 1 } });
    }
    if (operation === "support.reply" || operation === "support.action") {
      assert.equal(input.confirmationId, undefined);
      assert.equal(input.reason, undefined);
      if (operation === "support.reply") {
        assert.deepEqual(Object.keys(input.command), ["publicReply"]);
        ticket.status = "WAITING_CUSTOMER";
      } else {
        assert.equal(role, "OWNER");
        assert.deepEqual(Object.keys(input.command), ["status"]);
        ticket.status = input.command.status;
      }
      return receipt({ commandId: operation + "-saved", result: { replied: operation === "support.reply", after: ticket.status } });
    }
    if (["staff.create", "user.create", "user.activate", "staff.role", "support.reply", "user.password.set"].includes(operation)) {
      if (["staff.role", "staff.create", "user.password.set"].includes(operation)) assert.equal(input.confirmationId, "confirmation-test");
      else assert.equal(input.confirmationId, undefined);
      if (operation !== "staff.role") assert.equal(input.reason, undefined);
      if (operation === "user.create") assert.deepEqual(Object.keys(input.command), ["email"]);
      visitedStaffOperations.push(operation);
      return receipt({ commandId: operation + "-saved", result: { id: "fixture-committed" } });
    }
    if (operation === "plan.update" && !Object.hasOwn(input.command,"isActive")) {
      assert.equal(input.confirmationId,undefined);
      assert.equal(input.reason,undefined);
      draftCalls++;
      if (draftCalls===1) { draftKey=req.headers["idempotency-key"];draftBody=input;return json({error:{code:"UNAVAILABLE"}},503); }
      assert.equal(req.headers["idempotency-key"],draftKey);assert.deepEqual(input,draftBody);
      return receipt({commandId:"draft-saved",result:{id:plan.id,version:2}});
    }
    commandCalls++;
    if (commandCalls === 1) {
      commandKey = req.headers["idempotency-key"];
      commandBody = input;
      return json({ error: { code: "UNAVAILABLE" } }, 503);
    }
    assert.equal(req.headers["idempotency-key"], commandKey);
    assert.deepEqual(input, commandBody);
    // The first write is considered committed but its response was lost. A later
    // permission rejection and malformed 2xx must not free the original key.
    if (commandCalls === 2) return json({error:{code:"STEP_UP_REQUIRED"}},403);
    if (commandCalls === 3) return json({status:"SUCCEEDED",targetId:decodeURIComponent(path.split("/")[4]),result:null});
    return receipt({ commandId: "persisted-command", result: { id: "offer-1" } });
  }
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
    const response = await send("Runtime.evaluate", { expression, returnByValue: true });
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description);
    return response.result.value;
  };
  async function until(expression, attempts = 100) {
    for (let i = 0; i < attempts; i++) {
      if (await evaluate(expression)) return;
      await delay(50);
    }
    throw new Error("Missing expected UI state: " + expression);
  }
  const text = value => "Boolean(document.body?.innerText.includes(" + JSON.stringify(value) + "))";
  async function click(value) {
    const target = `[...document.querySelectorAll("a,button,summary")].find(node =>
      node.textContent.trim() === ${JSON.stringify(value)} && node.checkVisibility() && !node.disabled && !node.closest("[inert]") &&
      (!document.querySelector("dialog[open]") || node.closest("dialog[open]") === [...document.querySelectorAll("dialog[open]")].at(-1)))`;
    await until(`(() => { const control = ${target}; if (!control) return false; control.click(); return true; })()`);
  }
  async function openSignInMethods() {
    await until(`(() => {const b=document.querySelector('.mz-security-dock .mz-command-dock-trigger[aria-label^="Способы входа"]');if(!b?.checkVisibility())return false;if(b.getAttribute("aria-expanded")!=="true"){if(b.disabled)return false;b.click();}return true;})()`);
    await until('document.querySelector(".admin-sign-in-methods")?.checkVisibility()');
  }
  async function openStaffKeys() {
    await openSignInMethods();
    await until('Boolean(document.querySelector(".admin-sign-in-keys > summary")?.checkVisibility())');
    await evaluate('(()=>{const d=document.querySelector(".admin-sign-in-keys");if(!d.open)d.querySelector("summary").click()})()');
    await until('document.querySelector(".admin-passkey-panel")?.checkVisibility()');
  }
  const clickTicket = () => until(`(() => {
    const link = [document.getElementById(${JSON.stringify("compact-row-" + ticket.id)}), document.getElementById(${JSON.stringify("row-" + ticket.id)})].find(node => node?.checkVisibility());
    if (!link) return false;
    link.click(); return true;
  })()`);
  // Acknowledgement is concise, but the exact command ID remains accessible in details.
  async function verifyCommandResult(commandId) {
    const result = `[...document.querySelectorAll(".admin-command-result")].find(node =>
      node.checkVisibility() && [...node.querySelectorAll("code")].some(code => code.textContent === ${JSON.stringify(commandId)}))`;
    await until(`Boolean((${result})?.querySelector(".mz-feedback[role=status]")?.checkVisibility())`);
    assert.ok(await evaluate(`(() => {
      const node = ${result};
      const details = node.querySelector("details");
      return details && !details.open && !node.innerText.includes(${JSON.stringify(commandId)});
    })()`), "Command identifier is hidden until diagnostics are requested");
    await evaluate(`(${result}).querySelector("details > summary").click()`);
    await until(`(${result})?.innerText.includes(${JSON.stringify(commandId)})`);
  }
  const submitRoutine = value => until(`(() => {
    const section = [...document.querySelectorAll("details[open], .mz-command-embedded")].find(node =>
      node.checkVisibility() && (node.getAttribute("aria-label") === ${JSON.stringify(value)} || node.querySelector("summary")?.textContent.trim() === ${JSON.stringify(value)}));
    const button = section?.querySelector('button[type="submit"]');
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`);
  const fillReply = value => evaluate(`(() => {
    const field = document.querySelector(".admin-support-composer textarea[name=publicReply]");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(field, ${JSON.stringify(value)});
    field.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  const fill = (name, value) => evaluate(`(() => {const node=[...document.querySelectorAll('[name=' + ${JSON.stringify(name)} + ']')].find(node => node.checkVisibility() && (!document.querySelector('dialog[open]') || node.closest('dialog[open]') === [...document.querySelectorAll('dialog[open]')].at(-1)));
    if (node.closest("details[data-form-phase]") && ["reason","dueAt"].includes(node.name)) {
      const proto=node instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto,"value").set.call(node,${JSON.stringify(value)});
      node.dispatchEvent(new Event("input",{bubbles:true}));
    } else node.value=${JSON.stringify(value)};
  })()`);
  const fillOfferPrice = value => evaluate(`(() => {
    const field = [...document.querySelectorAll('input[name="amountMajor"]')].find(node=>node.checkVisibility());
    if (!field) throw new Error("Visible price input missing");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(field,${JSON.stringify(value)});
    field.dispatchEvent(new Event("input",{bubbles:true}));
  })()`);
  const menu = async value => {
    await until('(()=>{const b=document.querySelector(".mz-deck-more");return Boolean(b?.checkVisibility()&&!document.querySelector("dialog[open]")&&!document.querySelector(".mz-deck-clip").getAnimations().some(a=>a.playState==="running"||a.pending));})()');
    const before=await evaluate('location.pathname+location.search+location.hash');
    if(await evaluate('document.querySelector(".mz-deck-more").getAttribute("aria-expanded")!=="true"')){
      await evaluate('document.querySelector(".mz-deck-more").click()');
    }
    await until('document.querySelector(".mz-command-deck")?.dataset.open==="true"&&Boolean(document.querySelector("main").closest("[inert]"))');
    const destination=await evaluate("(()=>{const b=[...document.querySelectorAll('.mz-deck-clip a,.mz-deck-profile button')].find(e=>e.textContent.trim()==="+JSON.stringify(value)+");return b?{href:b.getAttribute('href'),label:b.textContent.trim()}:null;})()");
    assert.ok(destination,"Missing authorized deck destination "+value+" from "+before);
    await until("(()=>{const b=[...document.querySelectorAll('.mz-deck-clip a,.mz-deck-profile button')].find(e=>e.textContent.trim()==="+JSON.stringify(value)+"&&!e.closest('[inert]')&&e.checkVisibility());if(!b)return false;b.click();return true;})()");
    if(destination.href){
      await until('location.pathname==='+JSON.stringify(destination.href)+'&&document.querySelector(".mz-command-deck")?.dataset.open==="false"&&!document.querySelector("main").closest("[inert]")');
    }
  };
  const fit = () => until("Boolean(document.documentElement && document.documentElement.scrollWidth <= innerWidth)");
  const contextualShot=(name,selector)=>captureContextualState({site:"admin",name,selector,send,evaluate});
  async function login(username) {
    await until(text("Вход"));
    await fill("username", username.split("@")[0]);
    await fill("password", fixtureSignInPassword);
    await click("Продолжить");
    await until(text("Код приложения"));
    await fill("code", "000000");
    await click("Подтвердить");
    await until(text("Код неверен или уже использован"));
    assert.ok(await evaluate(`[...document.querySelectorAll('.mz-quiet-signal[data-tone="attention"][role="alert"]')].some(node =>
      node.textContent.includes("Код неверен или уже использован") && getComputedStyle(node.querySelector("svg")).color === "rgb(217, 173, 104)")`),
      "Staff sign-in error uses shared attention semantics");
    assert.equal(await evaluate(text("Админ-панель MZT")), false);
    await fill("code", "123456");
    await click("Подтвердить");
    await until(text("Админ-панель MZT"));
  }
  await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await send("Page.navigate", { url: origin });
  await until(text("Вход"));
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  // Check pristine native controls before the existing invalid-submit test.
  await focusGenesisField({ send, evaluate, until }, ".admin-signin input[name=username]");
  await focusGenesisField({ send, evaluate, until }, ".admin-signin input[name=password]");
  await until('getComputedStyle(document.querySelector(".admin-signin input[name=username]")).animationName==="none"');
  await evaluate('document.querySelector(".admin-signin .mz-password-toggle").focus()');
  await until('document.activeElement.classList.contains("mz-password-toggle")&&getComputedStyle(document.querySelector(".admin-signin input[name=password]")).animationName==="none"');
  await evaluate(`window.__mztFeedbackEvents = [];
    document.addEventListener("animationstart", event => {
      if (event.animationName === "mz-form-shake") window.__mztFeedbackEvents.push(event.target.getAttribute("name") || event.target.textContent);
    });`);
  await click("Продолжить");
  await until("window.__mztFeedbackEvents.includes('username')");
  assert.ok(await evaluate("document.querySelector('[name=username]').validity.valueMissing"), "Native validation still blocks an empty login");
  await until("!document.querySelector('[name=username]').classList.contains('mz-form-shake')");
  await evaluate('document.querySelector(".admin-signin input[name=username]").focus()');
  assert.ok(await evaluate('(()=>{const e=document.querySelector(".admin-signin input[name=username]"),s=getComputedStyle(e);return document.hasFocus()&&e.matches(":focus")&&e.matches(":user-invalid")&&s.animationName!=="mz-genesis-focus-turn"&&!s.backgroundImage.includes("conic-gradient");})()'),"Native invalid focused username takes precedence over Genesis focus");
  await releaseGenesisFocus({ send });
  holdDashboard = true;
  await login("admin@example.invalid");
  console.log("FE-04 Genesis Focus: shared admin username/password border and native password toggle focus");
  await until('Boolean(document.querySelector("[data-load-layout=metrics]"))');
  for (const width of [320, 360, 390, 768, 1280]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 820 });
    await fit();
    assert.ok(await evaluate(`(() => { const root = document.querySelector("[data-load-layout=metrics]"); const cards = [...root.querySelectorAll(".mz-load-metric")]; return cards.length === 4 && cards.every(card => { const r = card.getBoundingClientRect(); return r.width > 0 && r.left >= -1 && r.right <= innerWidth + 1 && getComputedStyle(card).borderTopLeftRadius === "18px"; }) && root.querySelectorAll("[role=status]").length === 1 && !root.querySelector("button,a,input"); })()`), "Admin metrics skeleton geometry at " + width);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  holdDashboard = false;
  await until(text("Движения по валюте"));
  await until('!document.querySelector("[data-load-layout=metrics]")');
  await fit();
  await verifyMobileCommandDeck({ send, evaluate, until, rail: ".sidebar", main: "#main" });
  if (process.argv.includes("--atelier-fast")) {
    await captureAtelierNavigation({site:"admin",send,evaluate,until,rail:".sidebar"});
    await evaluate('document.querySelector(".admin-search-trigger").click()');
    await until('Boolean(document.querySelector("dialog[open] #admin-search-query"))');
    await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    await until('!document.querySelector("dialog[open]")');
    await evaluate('document.querySelector(".admin-notification-trigger button").click()');
    await until('Boolean(document.querySelector("dialog.admin-notification-panel[open]"))');
    await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    await until('!document.querySelector("dialog[open]")');
    await evaluate('document.querySelector(".mz-deck-bar a[href=\\\"/users\\\"]").click()');
    await until('location.pathname==="/users"&&document.querySelector(".mz-deck-bar a[aria-current=page]")?.getAttribute("href")==="/users"');
    console.log("Atelier Fast admin: real shell, search, notices and shared navigation checks");
    break browserSmoke;
  }
  await until(text("Движения по валюте"));
  await until('document.querySelector(".mz-observation[data-observation=STALE] .mz-semantic-status__label")?.textContent === "Устарело"');
  await until('document.querySelector(".mz-observation[data-observation=UNAVAILABLE] .mz-semantic-status__label")?.textContent === "Недоступно"');
  await until('Boolean(document.querySelector(".mz-observation[data-observation=STALE] .mz-semantic-status[data-tone=attention] svg"))');
  assert.ok(await evaluate('Boolean(document.querySelector(".mz-observation[data-observation=UNAVAILABLE] .mz-semantic-status[data-tone=danger] svg"))'));
  assert.ok(await evaluate('document.querySelector(".admin-attention").innerText.includes("Обновлено")'));
  assert.ok(await evaluate('!document.querySelector(".admin-attention").innerText.includes("Снимок")'));
  assert.ok(await evaluate(`(() => {
    const task = document.querySelector(".admin-density-operations");
    const job = task?.querySelector('a[href="/jobs?overdue=true"]');
    const error = task?.querySelector('a[href="/jobs?status=NEEDS_REVIEW"]');
    return job?.getBoundingClientRect().height >= 44 && error?.getBoundingClientRect().height >= 44 &&
      Boolean(task.querySelector(".mz-semantic-status[data-tone=attention] svg")) &&
      Boolean(task.querySelector(".mz-semantic-status[data-tone=danger] svg")) &&
      Boolean(task.querySelector('a[href="/payments/attempts?stuck=true"]')) &&
      Boolean(document.querySelector('.admin-density-support a[href="/support"]'));
  })()`), "Attention groups retain links and semantic severity");
  await until('Boolean(document.querySelector(".admin-density-customer-status .mz-semantic-status[data-tone=success] svg"))');
  assert.ok(await evaluate(`(() => {
    const links = [...document.querySelectorAll(".admin-density-conversion .admin-conversion a")];
    return links.length === 2 && new URL(links[1].href).searchParams.get("paidInWindow") === "true" &&
      Math.abs(Number(links[1].querySelector("svg rect:last-child").getAttribute("width")) - 100/6) < .001;
  })()`), "Cohort chart uses real fixture values and keeps filtered navigation");

  // Exercise the actual QueryClient reconnect read, without remounting the dashboard.
  const kpi = ".admin-balance-kpis .mz-metric:first-child";
  await until(`document.querySelector('${kpi} .mz-metric-actual')?.textContent==="18"`);
  // Claude original 900ms cubic ease-out. Compare resolved time, not spelling.
  const metricDuration = await evaluate(`getComputedStyle(document.querySelector('${kpi} .mz-metric-animated')).getPropertyValue("--mz-motion-metrics").trim()`);
  assert.match(metricDuration, /^(?:\d+(?:\.\d+)?|\.\d+)(?:ms|s)$/, "Living Metrics resolves a concrete CSS time");
  assert.equal(Number.parseFloat(metricDuration) * (metricDuration.endsWith("ms") ? 1 : 1000), 900, "Living Metrics resolves the original 900ms duration");
  await evaluate(`document.querySelector('${kpi}').scrollIntoView({block:"center",behavior:"instant"})`);
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"no-preference"}]});
  await evaluate(`window.__metricValues=[];window.__metricNode=document.querySelector('${kpi} .mz-metric-animated');window.__metricObserver=new MutationObserver(()=>window.__metricValues.push(Number(window.__metricNode.textContent)));window.__metricObserver.observe(window.__metricNode,{childList:true,characterData:true,subtree:true})`);
  const refreshDashboard = async () => {
    const before = dashboardRequests;
    await evaluate('window.dispatchEvent(new Event("offline"));window.dispatchEvent(new Event("online"))');
    for (let i=0;i<100&&dashboardRequests===before;i++) await delay(50);
    assert.ok(dashboardRequests>before,"Dashboard reconnect reached the real HTTP fixture");
  };
  dashboardNewCount=33;
  await refreshDashboard();
  await until(`document.querySelector('${kpi} .mz-metric-actual')?.textContent==="33"&&document.querySelector('${kpi} .mz-metric-animated')?.textContent==="33"`);
  assert.ok(await evaluate('window.__metricValues.some(n=>n>18&&n<33)&&window.__metricValues.every(n=>n>=18&&n<=33)&&window.__metricNode.isConnected'),"Living Metrics moves between real counts in the retained card");
  await evaluate('window.__metricValues=[]');
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  await until('matchMedia("(prefers-reduced-motion: reduce)").matches');
  // Even if rounding reached 33 before the previous cycle ended, stopping
  // that cycle must not replace an already correct DOM text node.
  assert.deepEqual(await evaluate('window.__metricValues'),[],"Stopping a settled count must not rewrite the same value");
  dashboardNewCount=12;
  await refreshDashboard();
  await until(`document.querySelector('${kpi} .mz-metric-actual')?.textContent==="12"&&document.querySelector('${kpi} .mz-metric-animated')?.textContent==="12"`);
  const reducedMetricValues = await evaluate('window.__metricValues');
  assert.ok(reducedMetricValues.length > 0 && reducedMetricValues.every(n=>n===12),"Reduced motion shows exact new count without interpolation: "+JSON.stringify(reducedMetricValues));
  dashboardUsersState="STALE";
  await refreshDashboard();
  await until(`document.querySelector('${kpi} .mz-metric-value')?.textContent==="—"&&!document.querySelector('${kpi} .mz-living-metric')`);
  dashboardUsersState="FRESH"; dashboardNewCount=18;
  await refreshDashboard();
  await until(`document.querySelector('${kpi} .mz-metric-actual')?.textContent==="18"&&document.querySelector('${kpi} .mz-metric-animated')?.textContent==="18"`);
  await evaluate('window.__metricObserver.disconnect();window.scrollTo(0,0)');
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"no-preference"}]});
  console.log("FE-03C Living Metrics: real reconnect reads, bounded count transition, reduced motion, stale and recovery");

  await evaluate("document.body.tabIndex = -1; document.body.focus()");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
  await until("document.activeElement.className === 'skip'");
  emptyObservations = true;
  holdAdminOpening = true;
  await send("Page.navigate", { url: origin + "/" });
  await until('Boolean(document.querySelector(".admin-workspace-opening[role=status] > .mz-opening-morph"))');
  assert.ok(await evaluate('(() => { const r=document.querySelector(".admin-workspace-opening .mz-opening-morph").getBoundingClientRect(); return Math.abs(r.left+r.width/2-innerWidth/2)<2 && Math.abs(r.top+r.height/2-innerHeight/2)<2 && !document.querySelector(".mz-skeleton.mz-state"); })()'), "Admin root opening is centered without legacy loading card");
  assert.ok(await evaluate('(()=>{const slot=document.querySelector(".admin-workspace-opening .mz-opening-morph"),s=slot.querySelector(".mz-opening-morph-shape"),r=slot.getBoundingClientRect(),style=getComputedStyle(s);return slot.getAttribute("aria-hidden")==="true"&&r.width===30&&r.height===30&&style.animationName==="mz-opening-morph"&&style.animationDuration==="1.8s"&&style.animationIterationCount==="2";})()'),"Admin uses the same approved shared opening silhouette");
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  await until('getComputedStyle(document.querySelector(".admin-workspace-opening .mz-opening-morph-shape")).animationName==="none"');
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"no-preference"}]});
  holdAdminOpening = false;
  await until('Boolean(document.querySelector(".admin-density-services [data-empty-kind=observation][data-empty-density=compact]"))');
  assert.ok(await evaluate('!document.querySelector(".admin-workspace-opening")'), "Workspace opening hands off to ready shell");
  for (const width of [320, 360, 390, 768, 1280]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 820 });
    await fit();
    assert.ok(await evaluate('(() => { const state = document.querySelector(".admin-density-services [data-empty-kind=observation]"); const icon = state.querySelector(".mz-state-icon"); const a = icon.getBoundingClientRect(), r = state.getBoundingClientRect(); return a.width === 36 && a.height === 36 && a.left >= r.left && a.right <= r.right && getComputedStyle(state).borderTopLeftRadius === "10px"; })()'), "Compact Empty geometry at " + width);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await send("Page.navigate", { url: origin + "/operations" });
  await until('Boolean(document.querySelector(".admin-service-section [data-empty-kind=observation] .mz-empty-art"))');
  assert.ok(await evaluate('document.querySelector(".admin-service-section [data-empty-kind=observation]").textContent.includes("Нет данных для оценки.")'));
  await fit();
  emptyObservations = false;
  diagnosticFixture = true;
  await send("Page.navigate", { url: origin + "/operations" });
  await until('Boolean(document.querySelector(".admin-service-grid [data-observation=STALE]") && document.querySelector(".admin-service-grid [data-observation=UNAVAILABLE]"))');
  await until('document.querySelectorAll(".admin-service-grid details.admin-source-diagnostic").length === 3');
  const beforeServiceRefresh = serviceReads;
  await until(`(() => { const rail=document.querySelector('[aria-label="Управление наблюдениями сервисов"]'); const b=rail?.querySelector("button"); if(!b||b.disabled)return false; b.click();return true; })()`);
  for (let i=0; i<100 && serviceReads===beforeServiceRefresh; i++) await delay(50);
  assert.ok(serviceReads>beforeServiceRefresh,"Service toolbar issues a real read");
  assert.ok(await evaluate('!document.documentElement.outerHTML.includes("MZT_DIAG_SECRET_FIXTURE")'), "Unreviewed diagnostic values are absent even from hidden DOM");
  assert.ok(await evaluate('[...document.querySelectorAll(".admin-service-grid h3")].some(h=>h.textContent==="Другой сервис")'),"Unknown service key has a neutral reviewed caption");
  await evaluate('[...document.querySelectorAll(".admin-service-grid details.admin-source-diagnostic, .admin-service-section details.admin-source-diagnostic")].forEach(node => { node.open = true; })');
  await until(text("2.7.4"));
  assert.ok(await evaluate('document.querySelector(".admin-service-grid").innerText.includes("Причина не распознана") && document.querySelector(".admin-service-grid").innerText.includes("PANEL_PROBE_FAILED") && document.querySelector(".admin-service-grid").innerText.includes("Готовность обработчика")'));
  assert.ok(await evaluate('!document.documentElement.outerHTML.includes("MZT_DIAG_SECRET_FIXTURE") && [...document.querySelectorAll(".admin-service-grid .mz-observation-time")].length === 1'), "Only real observations have timestamps; unknown codes never appear in DOM");
  for (const width of [320, 360, 390, 768, 1280]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 820 });
    await fit();
    assert.ok(await evaluate('(() => { const nodes = [...document.querySelectorAll(".admin-service-section details.admin-source-diagnostic[open]")]; return nodes.length >= 3 && nodes.every(node => { const r = node.getBoundingClientRect(); return r.width > 0 && r.left >= -1 && r.right <= innerWidth + 1; }); })()'), "Open diagnostic disclosures fit " + width);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await send("Page.navigate", {url:origin+"/"});
  await until('Boolean(document.querySelector(".admin-density-services .admin-density-source-data")?.textContent.includes("2.7.4"))');
  assert.ok(await evaluate('!document.documentElement.outerHTML.includes("MZT_DIAG_SECRET_FIXTURE")'),"Dashboard service diagnostics use the same allowlist");
  assert.ok(await evaluate('[...document.querySelectorAll(".admin-density-services h3")].some(h=>h.textContent==="Другой сервис")'),"Dashboard uses the same fallback for unreviewed service names");
  // Use in-app navigation to keep the cached observation in the query client.
  await evaluate('document.querySelector(".admin-density-services a[aria-label=\\\"Все сервисы\\\"]").click()');
  await until('location.pathname==="/operations"&&Boolean(document.querySelector(".admin-service-grid [data-observation=STALE]"))');
  serviceReadStatus=403;
  await evaluate('document.querySelector(".mz-deck-bar a[href=\\\"/\\\"]").click()');
  await until('location.pathname==="/"&&Boolean(document.querySelector(".admin-density-services .mz-error-state"))&&!document.querySelector(".admin-density-services .admin-dashboard-source")');
  assert.ok(await evaluate('!document.querySelector(".admin-density-services").textContent.includes("2.7.4")'),"Denied service read hides cached and fallback observations");
  serviceReadStatus=200;
  await until(`(() => {const b=document.querySelector(".admin-density-services .mz-error-state button");if(!b||b.disabled)return false;b.click();return true;})()`);
  await until('Boolean(document.querySelector(".admin-density-services .admin-density-source-data")?.textContent.includes("2.7.4"))');
  diagnosticFixture = false;
  console.log("MZT Diagnostics: reviewed codes, typed facts, hidden DOM redaction, observation time and five widths; dashboard denial/recovery");

  await send("Page.navigate", {url:origin+"/jobs/job-pending"});
  await until('Boolean(document.querySelector(".mz-record-card .mz-record-action .command > summary"))');
  assert.ok(await evaluate('document.querySelector(".mz-record-card").textContent.includes("job-pending")&&document.querySelector(".mz-record-card .mz-record-action .command > summary").textContent.trim()==="Запросить повторную проверку"'),"Job recheck belongs to exact current revision record");
  jobCurrentRevision=4;
  await send("Page.navigate", {url:origin+"/jobs/job-pending"});
  await until('Boolean(document.querySelector(".mz-record-card .mz-record-facts"))&&!document.querySelector(".mz-record-card .mz-record-action .command")');
  jobRevision=undefined;
  jobCurrentRevision=undefined;
  await send("Page.navigate", {url:origin+"/jobs/job-pending"});
  await until('Boolean(document.querySelector(".mz-record-card .mz-record-facts"))&&!document.querySelector(".mz-record-card .mz-record-action .command")');
  assert.ok(await evaluate('document.querySelector(".mz-record-card").textContent.includes("job-pending")'),"Missing revision evidence leaves the job record read-only");
  jobRevision=3;
  jobCurrentRevision=3;
  await send("Page.navigate", {url:origin+"/jobs/job-pending"});
  await until('Boolean(document.querySelector(".mz-record-card .mz-record-action .command > summary"))');
  await fit();

  customerPortalFixture=true;
  accessMixedFixture=true;
  await send("Page.navigate", {url:origin+"/users/id-customer#devices"});
  await until('Boolean(document.querySelector(".admin-panel-access .mz-record-card .mz-record-action .command > summary"))');
  assert.ok(await evaluate(`(() => {const card=document.querySelector(".admin-panel-access .mz-record-card");return card.textContent.includes("panel-action-fixture")&&!card.textContent.includes("panel-completed-fixture")&&card.querySelector(".mz-record-action .command > summary").textContent.trim()==="Повторить проверку результата";})()`),"Current panel operation is displayed rather than an unrelated latest result");
  await fit();
  accessMixedFixture=false;
  customerPortalFixture=false;
  // CX-03A reads only after expansion; reuse the real inventory/campaign endpoints.
  await send("Page.navigate",{url:origin+"/operations"});
  await until('Boolean(document.querySelector(".admin-operation-center summary")?.checkVisibility())');
  assert.equal(await evaluate('Boolean(document.querySelector(".admin-operation-center .mz-processing-progress"))'),false);
  const centerBefore={commands:commandCalls,stepUps,campaignFetches};
  await until('(()=>{const b=document.querySelector(".admin-operation-center summary");if(!b?.checkVisibility())return false;b.click();return true;})()');
  const centerScan='.admin-operation-center [aria-label="Сверка в центре операций"]';
  const centerCampaign='.admin-operation-center [aria-label="Рассылки в центре операций"]';
  await until(`(()=>{const p=document.querySelector(${JSON.stringify(centerScan+" progress")});return p?.value===50&&p.max===251;})()`);
  await until(`(()=>{const p=document.querySelector(${JSON.stringify(centerCampaign+" progress")});return p?.value===128&&p.max===150;})()`);
  assert.ok(campaignFetches>centerBefore.campaignFetches);
  inventoryExpectedTotal=null;
  await until(`(()=>{const p=document.querySelector(${JSON.stringify(centerScan+" .mz-processing-progress")});return p&&!p.querySelector("progress")&&p.textContent.includes("Доля обработки недоступна");})()`,240);
  inventoryReadStatus=403;
  await until(`!document.querySelector(${JSON.stringify(centerScan+" .mz-processing-progress")})&&Boolean(document.querySelector(${JSON.stringify(centerScan+" .mz-error-state")}) )`,240);
  assert.equal(await evaluate('Boolean(document.querySelector(".admin-operation-center a[href^=\\\"/operations/inventory\\\"]"))'),false);
  inventoryExpectedTotal=251;
  inventoryReadStatus=200;
  await until('(()=>{const b=document.querySelector(".admin-operation-center summary");if(!b?.checkVisibility())return false;b.click();return true;})()');
  await until('!document.querySelector(".admin-operation-center .mz-processing-progress")');
  assert.deepEqual({commands:commandCalls,stepUps},{commands:centerBefore.commands,stepUps:centerBefore.stepUps});
  console.log("CX-03A operation center real counters, unknown total, denied read and no implicit writes");
  // CX-03B: explicitly watch one exact operation across SPA navigation.
  assert.equal(await evaluate('Boolean(document.querySelector(".admin-operation-island"))'),false);
  await until('(()=>{const b=document.querySelector(".admin-operation-center summary");if(!b?.checkVisibility())return false;b.click();return true;})()');
  await until(`(()=>{const p=document.querySelector(${JSON.stringify(centerScan+" progress")});return p?.value===50&&p.max===251;})()`);
  await click("Наблюдать сверку");
  await until('document.querySelector(".admin-operation-island progress")?.value===50');
  await contextualShot("operation-center",".admin-operation-center");
  await evaluate('document.querySelector(".admin-operation-island a").click()');
  await until('location.pathname==="/operations/inventory"&&document.querySelector(".admin-operation-island progress")?.value===50');
  await fit();
  await evaluate('document.querySelector(".mz-deck-bar a[href=\\\"/\\\"]").click()');
  await until('location.pathname==="/"&&document.querySelector(".admin-operation-island progress")?.value===50');
  const beforeWatchRead=inventoryFetches;
  inventoryOffset=51;
  await until('document.querySelector(".admin-operation-island progress")?.value===51',240);
  assert.ok(inventoryFetches>beforeWatchRead,"Explicit observation reads actual inventory after leaving its source route");
  await contextualShot("operation-island",".admin-operation-island");
  const islandToggle='document.querySelector(".admin-operation-island-toggle")';
  await evaluate(islandToggle+'.click()');
  await until('document.querySelector(".admin-operation-island")?.dataset.expanded==="false"&&document.querySelector(".admin-operation-island-detail").hidden');
  await until('document.querySelector(".admin-operation-island").getBoundingClientRect().width<=211');
  await fit();
  await contextualShot("operation-island-compact",".admin-operation-island");
  await evaluate(islandToggle+'.click()');
  await until('document.querySelector(".admin-operation-island")?.dataset.expanded==="true"&&!document.querySelector(".admin-operation-island-detail").hidden');
  await until('document.querySelector(".admin-operation-island progress")?.checkVisibility()');
  await fit();
  inventoryOffset=50;
  await click("Закрыть наблюдение");
  await until('!document.querySelector(".admin-operation-island")');
  assert.deepEqual({commands:commandCalls,stepUps},{commands:centerBefore.commands,stepUps:centerBefore.stepUps});
  console.log("CX-03B opt-in operation island persists across route, shares exact progress, no writes");
  await send("Page.navigate", { url: origin + "/operations/inventory" });
  await until(`(() => { const p = document.querySelector('.admin-inventory-progress .mz-processing-progress progress'); return p?.value === 50 && p.max === 251; })()`);
  assert.ok(await evaluate(`document.querySelector('.admin-inventory-progress .mz-processing-progress').innerText.includes('Проверено 50 из 251')`));
  await fit();
  inventoryExpectedTotal = null;
  await until(`(() => { const b = document.querySelector('.admin-list-layout .admin-list-toolbar .admin-list-refresh'); if (!b || b.disabled) return false; b.click(); return true; })()`);
  await until(`(() => { const p = document.querySelector('.admin-inventory-progress .mz-processing-progress'); return p && !p.querySelector('progress') && p.innerText.includes('Проверено 50') && p.innerText.includes('Доля обработки недоступна'); })()`);
  inventoryExpectedTotal = 251;
  await until(`(() => { const b = document.querySelector('.admin-list-layout .admin-list-toolbar .admin-list-refresh'); if (!b || b.disabled) return false; b.click(); return true; })()`);
  await until(`(() => { const p = document.querySelector('.admin-inventory-progress .mz-processing-progress progress'); return p?.value === 50 && p.max === 251; })()`);
  console.log("MZT Inventory Progress: shared native progress and unknown total, real read and recovery passed");
  await until('document.querySelectorAll(\'[aria-label="История запусков сверки"] .mz-record-card\').length === 2');
  assert.ok(await evaluate(`(() => {
    const cards=[...document.querySelectorAll('[aria-label="История запусков сверки"] .mz-record-card')];
    return !cards[0].querySelector(".mz-record-action .command")&&cards[1].querySelectorAll(".mz-record-action .command > summary").length===2&&
      cards[1].innerText.includes("В очереди применения")&&!!cards[1].querySelector('a[href="/operations/inventory/inventory-completed"]')&&!!cards[0].querySelector('a[href="/operations/inventory/inventory-fixture"]');
  })()`),"Only the eligible run contains adoption commands and exact findings link");
  // FE-03A: supplementary facts expand independently of permission-bearing
  // action disclosures. The same primary link remains visible before and after.
  const runDetails='document.querySelector(\'[aria-label="История запусков сверки"] .mz-record-card .mz-record-expand\')';
  assert.ok(await evaluate(`(()=>{const d=${runDetails},s=d?.querySelector("summary"),c=d?.closest(".mz-record-card");return Boolean(d&&!d.open&&s?.checkVisibility()&&s.getBoundingClientRect().height>=44&&getComputedStyle(s).borderTopWidth==="0px"&&c.querySelector("a[href='/operations/inventory/inventory-fixture']")?.checkVisibility());})()`),"Closed inventory record keeps its direct link");
  assert.ok(await evaluate(`(()=>{const s=(${runDetails}).querySelector("summary");s.focus();return document.activeElement===s;})()`),"Native inventory summary receives keyboard focus");
  // CDP does not synthesize Enter's character event without text. Native
  // summary activation requires it; keyDown/keyUp alone are insufficient.
  await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Enter",code:"Enter",windowsVirtualKeyCode:13,text:"\r",unmodifiedText:"\r"});
  await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Enter",code:"Enter",windowsVirtualKeyCode:13});
  try {
    await until(`(()=>{const d=${runDetails},f=d?.querySelector(".mz-record-facts");return Boolean(d?.open&&f?.checkVisibility()&&f.getBoundingClientRect().height>0&&!d.getAnimations({subtree:true}).some(a=>a.playState==="running"||a.pending));})()`);
  } catch (error) {
    console.error("FE-03A native disclosure diagnostics",await evaluate(`(()=>{const d=${runDetails},s=d?.querySelector("summary"),f=d?.querySelector(".mz-record-facts");return {open:d?.open,focused:document.activeElement===s,visible:f?.checkVisibility(),height:f?.getBoundingClientRect().height,animations:d?.getAnimations({subtree:true}).map(a=>({state:a.playState,pending:a.pending}))};})()`));
    throw error;
  }
  assert.ok(await evaluate(`(()=>{const d=${runDetails};return d.innerText.includes("inventory-fixture")&&d.closest(".mz-record-card").querySelector("a[href='/operations/inventory/inventory-fixture']").checkVisibility();})()`),"Expanded facts preserve exact record identity and action");
  await evaluate(`(${runDetails}).querySelector("summary").click()`);
  await until(`(()=>{const d=${runDetails};return Boolean(d&&!d.open&&!d.querySelector(".mz-record-facts")?.checkVisibility());})()`);
  console.log("FE-03A inventory record: native keyboard expansion, exact facts, independent action, collapse");
  const refreshInventory=()=>until(`(() => {const b=document.querySelector('.admin-list-layout .admin-list-toolbar .admin-list-refresh');if(!b||b.disabled)return false;b.click();return true;})()`);
  const beforeInventory={commands:commandCalls,stepUps};
  inventoryReadStatus=503;
  await refreshInventory();
  await until(`!!document.querySelector(".admin-inventory-progress")&&!!document.querySelector(".admin-inventory-progress").closest("section").querySelector(".mz-load-stale-list")&&!!document.querySelector(".admin-list-results .mz-load-stale-list")&&document.querySelectorAll('[aria-label="История запусков сверки"] .mz-record-card').length===2&&!document.querySelector('[aria-label="История запусков сверки"] .mz-record-action .command')`);
  await click("Остановить сверку");
  assert.ok(await evaluate('document.querySelector("details.command[open] button[type=submit]")?.disabled'),"Stale scan cannot prepare a cancellation");
  inventoryReadStatus=200;
  await refreshInventory();
  await until(`document.querySelectorAll('[aria-label="История запусков сверки"] .mz-record-action .command').length===2`);
  inventoryReadStatus=403;
  await refreshInventory();
  await until(`!document.querySelector('[aria-label="История запусков сверки"]')&&!document.querySelector(".admin-inventory-progress")`);
  inventoryReadStatus=200;
  assert.deepEqual({commands:commandCalls,stepUps},beforeInventory,"Inventory read transitions do not execute commands or request proof");
  await send("Page.navigate", { url: origin + "/operations/inventory/inventory-completed" });
  await until('document.querySelectorAll(\'[aria-label="Записи расхождений"] .mz-record-card\').length === 5');
  assert.ok(await evaluate(`(() => {
    const cards=[...document.querySelectorAll('[aria-label="Записи расхождений"] .mz-record-card')];
    return cards.every((c,i)=>c.querySelector("h2")?.textContent==="Профиль · "+(771+i)&&c.querySelectorAll(".mz-record-action .command > summary").length===[1,0,2,1,1][i])&&
      cards[2].querySelector(".mz-impact-preview")?.textContent.includes("Предлагаемая версия")&&cards[2].textContent.includes("Конец оплаченных периодов")&&
      cards[3].textContent.includes("Принятие недоступно")&&cards[4].textContent.includes("Предварительные данные недоступны")&&!document.body.textContent.includes("a".repeat(64));
  })()`),"Findings retain exact identities, preview status, and server-authorized action association");
  const beforeFinding={commands:commandCalls,stepUps};
  await click("Подтвердить принятие с сохранением прав");
  await fill("reason","Проверка сохранения оплаченных прав");
  await click("Проверить изменения");
  await until('Boolean(document.querySelector("dialog[open] input[name=password]")?.checkVisibility())');
  assert.ok(await evaluate(`(() => {const d=document.querySelector("dialog[open]"),r=d?.querySelector('[aria-label="Проверка изменений"]');
    return !!r&&r.textContent.includes("finding-conflict-confirm")&&r.textContent.includes("Конец оплаченных периодов")&&!!r.querySelector(".mz-impact-preview")&&!r.textContent.includes("a".repeat(64))&&!!d.querySelector("input[name=password]")?.required&&!!d.querySelector("input[name=code]")?.required;
  })()`),"Protected adoption review shows exact finding, rights and mandatory proof, never the approval token");
  findingApproval="b".repeat(64);
  await until('!document.querySelector("dialog[open]")',240);
  await until('document.querySelectorAll(\'[aria-label="Записи расхождений"] .mz-record-action .command > summary\').length===5');
  findingReadStatus=503;
  await refreshInventory();
  await until(`!!document.querySelector(".admin-list-results .mz-load-stale-list")&&document.querySelectorAll('[aria-label="Записи расхождений"] .mz-record-card').length===5&&!document.querySelector('[aria-label="Записи расхождений"] .mz-record-action .command')`);
  findingReadStatus=200;
  await refreshInventory();
  await until('document.querySelectorAll(\'[aria-label="Записи расхождений"] .mz-record-action .command > summary\').length===5');
  findingReadStatus=403;
  await refreshInventory();
  await until('!document.querySelector(\'[aria-label="Записи расхождений"]\')');
  findingReadStatus=200;
  assert.deepEqual({commands:commandCalls,stepUps},beforeFinding,"Preview changes and read transitions do not execute or request proof");
  await click("Все запуски");
  await until('location.pathname === "/operations/inventory"');
  await send("Page.navigate", { url: origin + "/operations/panel-access" });
  await until('document.querySelector(".admin-compact-records td[data-column=status] .mz-semantic-status__label")?.textContent');
  assert.ok(await evaluate('document.querySelector(".admin-compact-records a[id^=row-]").getAttribute("href") === "/users/id-customer#devices"'));
  await fit();
  console.log("MZT Diagnostics Records: inventory actionable groups, finding full fields, return and panel access navigation passed");
  await send("Page.navigate", { url: origin + "/" });
  await until(text("Админ-панель MZT"));
  panelDisabled = true;
  await evaluate(`document.querySelector(".mz-deck-bar a[href='/operations']").click()`);
  await until(text("Состояние фоновых процессов"));
  await until('document.querySelector(".mz-deck-bar a[aria-current=page]")?.getAttribute("href")==="/operations"');
  await until('document.querySelector(".admin-service-grid [data-observation=disabled] .mz-semantic-status__label")?.textContent === "Отключено"');
  assert.ok(await evaluate('Boolean(document.querySelector(".admin-service-grid [data-observation=disabled] .mz-semantic-status[data-tone=neutral] svg"))'));
  assert.ok(await evaluate('[...document.querySelectorAll(".admin-service-item")].every(node => getComputedStyle(node).borderLeftWidth === "0px" && getComputedStyle(node).borderRightWidth === "0px")'), "Service observations have no nested card outline");
  assert.ok(await evaluate(text("Конфигурация интеграций")));
  assert.ok(await evaluate(text("Доступность магазина")));
  await until(text("Изменить правила регистрации"));
  assert.equal(await evaluate(text("Настроить активацию и разрешения")), false, "No command without registration:policy");
  assert.deepEqual(await evaluate(`(() => [...document.querySelectorAll("dl.mz-record-facts.admin-settings-facts > .mz-record-fact > dt")].map(n=>n.textContent))()`),
    ["Новые аккаунты","Email","Telegram","Google"],"Shared registration facts retain saved policy rows");
  const registrationSummary = await evaluate('document.querySelector(".admin-settings-facts").innerText');
  await click("Изменить правила регистрации");
  await until('Boolean(document.querySelector("input[name=registrationEnabled]")?.checkVisibility())');
  const registrationNames = ["registrationEnabled", "emailRegistrationEnabled", "telegramRegistrationEnabled", "googleRegistrationEnabled"];
  for (const width of [320, 375, 390, 768, 1280, 1440]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: width < 820 ? 844 : 920, deviceScaleFactor: 1, mobile: width < 820 });
    await until(`(() => {
      const controls = [...document.querySelectorAll(".admin-settings .mz-switch input[role=switch]")];
      return controls.length === 4 && controls.every(input => {
        const r = input.getBoundingClientRect(), label = input.closest("label"), text = label.querySelector(".mz-check-label").getBoundingClientRect();
        const track = label.querySelector(".mz-switch-track").getBoundingClientRect();
        return input.type === "checkbox" && input.labels.length === 1 && r.width >= 58 && r.height >= 44 &&
          track.width === 58 && track.height === 32 && label.getBoundingClientRect().height >= 44 &&
          text.right <= track.left && track.right <= innerWidth;
      });
    })()`);
    await fit();
    if ([390, 1440].includes(width) && process.env.MZT_VISUAL_DIR && process.env.MZT_CAPTURE_SCREENSHOTS !== "false") {
      const output = join(process.env.MZT_VISUAL_DIR, "registration");
      await mkdir(output, { recursive: true });
      await until("document.fonts.status === 'loaded'");
      await evaluate('document.querySelector(".admin-settings").scrollIntoView({block:"start",behavior:"instant"})');
      await delay(200);
      const screen = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(join(output, "registration-open-" + width + ".png"), Buffer.from(screen.data,"base64"));
      await evaluate('document.querySelector("input[name=registrationEnabled]").closest("form").scrollIntoView({block:"start",behavior:"instant"})');
      await delay(200);
      const form = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(join(output, "registration-controls-" + width + ".png"), Buffer.from(form.data,"base64"));
    }
  }
  const registrationState = name => evaluate(`(() => {
    const input = document.querySelector("input[name=" + ${JSON.stringify(name)} + "]");
    return [input.checked, new FormData(input.form).has(input.name)];
  })()`);
  for (const [index, name] of registrationNames.entries()) {
    const initial = index < 2;
    assert.deepEqual(await registrationState(name), [initial, initial]);
    const toggle = () => evaluate(`document.querySelector("input[name=" + ${JSON.stringify(name)} + "]").closest("label").click()`);
    await toggle();
    assert.deepEqual(await registrationState(name), [!initial, !initial]);
    assert.equal(await evaluate('document.querySelector(".admin-settings-facts").innerText'), registrationSummary, "Saved summary does not imply an unsaved draft was applied");
    await toggle();
    assert.deepEqual(await registrationState(name), [initial, initial]);
  }
  // Real pointer press deforms the thumb without changing the native value.
  const switchPoint=await evaluate('(()=>{const e=document.querySelector("input[name=registrationEnabled]");e.scrollIntoView({block:"center",behavior:"instant"});const r=e.getBoundingClientRect();const x=Math.round(r.left+r.width/2),y=Math.round(r.top+r.height/2);return {x,y,hit:document.elementFromPoint(x,y)===e};})()');
  assert.ok(switchPoint.hit,"Switch pointer hits native checkbox");
  const thumb=()=>evaluate('(()=>{const e=document.querySelector("input[name=registrationEnabled]"),s=getComputedStyle(e.nextElementSibling,"::before");return {width:s.width,start:s.insetInlineStart,checked:e.checked};})()');
  for(const checked of [true,false]){
    assert.equal((await thumb()).checked,checked);
    await send("Input.dispatchMouseEvent",{type:"mousePressed",x:switchPoint.x,y:switchPoint.y,button:"left",clickCount:1});
    await until('(()=>{const s=getComputedStyle(document.querySelector("input[name=registrationEnabled]").nextElementSibling,"::before");return s.width==="32px"&&s.insetInlineStart==="'+(checked?"22px":"4px")+'";})()');
    assert.deepEqual(await thumb(),{width:"32px",start:checked?"22px":"4px",checked});
    await send("Input.dispatchMouseEvent",{type:"mouseReleased",x:switchPoint.x,y:switchPoint.y,button:"left",clickCount:1});
    await until('(()=>{const s=getComputedStyle(document.querySelector("input[name=registrationEnabled]").nextElementSibling,"::before");return s.width==="24px"&&s.insetInlineStart==="'+(checked?"4px":"30px")+'";})()');
    assert.deepEqual(await registrationState("registrationEnabled"),[!checked,!checked]);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  console.log("MZT registration switches: four native booleans, Claude 58x32 tracks, 44px targets, saved summary and six responsive widths passed");
  for (const width of [320, 360, 390, 768]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: true });
    await until('document.querySelector(".admin-settings .mz-section-capsule-rail").checkVisibility()');
    assert.ok(await evaluate('(() => { const rail = document.querySelector(".admin-settings .mz-section-capsule-rail"); return rail.querySelectorAll("button").length === 4 && !rail.querySelector("[aria-haspopup]") && rail.scrollWidth <= rail.clientWidth + 1 && [...rail.querySelectorAll("button")].every(b => b.getBoundingClientRect().width >= 44 && b.getBoundingClientRect().height >= 44); })()'));
    const capsule = await evaluate(`(() => {
      const rail = document.querySelector(".admin-settings .mz-section-capsule-rail");
      const indicator = rail.querySelector(".mz-section-capsule-indicator");
      const caption = rail.parentElement.querySelector(".mz-section-capsule-caption");
      const r = getComputedStyle(rail), i = getComputedStyle(indicator, "::before");
      return { radius: r.borderTopLeftRadius, shadow: r.boxShadow, railColor: r.backgroundColor,
        indicatorRadius: i.borderTopLeftRadius, indicatorColor: i.backgroundColor,
        indicatorHeight: indicator.getBoundingClientRect().height,
        railWidth: rail.getBoundingClientRect().width, contentWidth: rail.parentElement.getBoundingClientRect().width,
        captionColor: getComputedStyle(caption).backgroundColor,
        buttons: [...rail.querySelectorAll("button")].map(b => {
          const s = getComputedStyle(b);
          return { className: b.className, height: b.getBoundingClientRect().height, width: b.getBoundingClientRect().width,
            border: s.borderTopWidth, radius: s.borderTopLeftRadius, background: s.backgroundColor,
            color: s.color, selected: b.getAttribute("aria-pressed") === "true" };
        }) };
    })()`);
    const context = `Soft Geometry at ${width}px: ${JSON.stringify(capsule)}`;
    assert.equal(capsule.radius, "18px", context);
    assert.equal(capsule.shadow, "none", context);
    assert.equal(capsule.railColor, "rgb(33, 27, 43)", context);
    assert.equal(capsule.indicatorRadius, "14px", context);
    assert.equal(capsule.indicatorColor, "rgb(186, 160, 228)", context);
    assert.equal(capsule.indicatorHeight, 38, context);
    assert.ok(Math.abs(capsule.railWidth-capsule.contentWidth)<=1,context+" full content width");
    assert.equal(capsule.captionColor, "rgba(0, 0, 0, 0)", context);
    assert.ok(capsule.buttons.every(b => b.className === "mz-section-capsule-button" &&
      b.height >= 46 && b.width >= 44 && b.border === "0px" && b.radius === "14px" &&
      b.background === "rgba(0, 0, 0, 0)"), context);
    assert.equal(await evaluate('document.querySelector(".admin-settings .mz-tabs").checkVisibility()'), false);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await evaluate('document.querySelector(\'.admin-settings .mz-section-capsule-rail button[aria-label="Пороги предупреждений"]\').click()');
  await until('document.querySelector(".admin-settings .mz-section-capsule-caption").textContent === "Пороги предупреждений"');
  await until('Boolean(document.querySelector(".admin-settings [role=tabpanel][data-mz-section-enter]"))');
  assert.ok(await evaluate('getComputedStyle(document.querySelector(".admin-settings [role=tabpanel]")).animationName === "mz-content-reveal"'));
  // The display contract deliberately uses nonbreaking number/unit pairs.
  await until(text("15\u00a0мин · 900\u00a0сек"));
  assert.deepEqual(await evaluate(`(() => [...document.querySelectorAll("dl.mz-record-facts.admin-settings-facts > .mz-record-fact")].map(row=>[row.querySelector("dt").textContent,row.querySelector("dd").textContent]))()`),
    [["Выдача подписки","15\u00a0мин · 900\u00a0сек"],["Проверка платежа","15\u00a0мин · 900\u00a0сек"]],"Exact threshold facts retain original seconds and duration");
  await click("Изменить пороги");
  assert.ok(await evaluate('document.querySelector("input[name=fulfillmentLagWarnSeconds]").min === "30" && document.querySelector("input[name=paymentLagWarnSeconds]").max === "86400"'));
  assert.ok(await evaluate(`["fulfillmentLagWarnSeconds","paymentLagWarnSeconds"].every(name => { const input = document.querySelector("input[name=" + name + "]"); const unit = input?.closest(".mz-precision-input")?.querySelector(".mz-precision-unit"); return Boolean(unit && unit.textContent === "сек" && input.type === "number" && input.value === "900" && input.getAttribute("aria-describedby").split(/\\s+/).includes(unit.id) && getComputedStyle(input).borderTopLeftRadius === "14px"); })`), "Threshold precision fields keep exact seconds, native values, linked units and central geometry");
  const precisionWidths = [320, 360, 390, 768, 1280];
  for (const width of precisionWidths) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 820 });
    await fit();
    const result = await evaluate(`["fulfillmentLagWarnSeconds","paymentLagWarnSeconds"].map(name => {
      const input = document.querySelector("input[name=" + name + "]");
      const host = input.closest(".mz-precision-input");
      const unit = host.querySelector(".mz-precision-unit");
      const icon = host.querySelector(".mz-precision-icon");
      const a = input.getBoundingClientRect(), b = unit.getBoundingClientRect(), c = icon.getBoundingClientRect();
      const style = getComputedStyle(input);
      return { name, height: a.height, radius: style.borderTopLeftRadius,
        content: a.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
        contained: b.left >= a.left && b.right <= a.right + 1 && c.left >= a.left && c.right <= a.right + 1 &&
          b.top >= a.top - 1 && b.bottom <= a.bottom + 1 && c.right < b.left,
        centered: Math.abs((a.top+a.bottom-b.top-b.bottom)/2)<=1 && Math.abs((a.top+a.bottom-c.top-c.bottom)/2)<=1,
        visible: a.width > 0 && b.width > 0, value: input.value, type: input.type };
    })`);
    assert.ok(result.every(r => r.height >= 44 && r.radius === "14px" && r.content > 0 && r.contained && r.centered && r.visible && r.value === "900" && r.type === "number"), "Precision at " + width + "px: " + JSON.stringify(result));
  }
  console.log("MZT Precision Field: five responsive widths, native values and contained leading/trailing slots");
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await fit();
  await evaluate(`document.querySelector(".mz-deck-bar a[href='/users']").click()`);
  await until(text(customer.email));
  await fit();
  assert.ok(await evaluate("document.querySelector('.mz-table-scroll').tabIndex === 0"));
  assert.ok(await evaluate('Boolean(document.querySelector("#row-id-customer .mz-record-identity .mz-record-avatar")) && document.querySelectorAll("#row-id-customer > svg").length === 0'), "Shared identity without redundant glyph");
  for (const width of [320, 360, 390, 768]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: true });
    const geometry = `(() => {
      const list = document.querySelector(".admin-list-layout");
      const controls = [list.querySelector(".mz-page-header"), list.querySelector(".admin-customer-list-nav"), list.querySelector(".admin-list-toolbar")].filter(Boolean);
      return controls.slice(1).every((node, i) => node.getBoundingClientRect().top - controls[i].getBoundingClientRect().bottom >= 10);
    })()`;
    assert.ok(await evaluate(geometry), "List controls must not touch at " + width);
    assert.ok(await evaluate(`(() => {
      const rail = document.querySelector(".admin-list-toolbar .mz-action-rail");
      if (!rail || rail.dataset.appearance !== "unified") return false;
      const bounds = rail.getBoundingClientRect();
      const buttons = [...rail.querySelectorAll("button")].filter(button => button.checkVisibility());
      return buttons.length === 5 && buttons.every(button => {
        const r = button.getBoundingClientRect();
        return r.width >= 44 && r.height >= 44 && r.left >= bounds.left - 1 && r.right <= bounds.right + 1 && Boolean(button.getAttribute("aria-label"));
      }) && bounds.right <= innerWidth + 1;
    })()`), "Action capsule contains five accessible independent controls at " + width);
    await evaluate(`document.querySelector('.admin-list-toolbar button[aria-label="Все поля"]').click()`);
    await until('Boolean(document.querySelector(".admin-table-responsive[data-all-columns]"))');
    assert.ok(await evaluate(`(() => {
      const scroll = document.querySelector(".admin-table-responsive .mz-table-scroll");
      const row = scroll.querySelector("tbody tr");
      const id = row.querySelector('td[data-column="id"]');
      return getComputedStyle(row).display === "grid" && getComputedStyle(id).display !== "none" && scroll.scrollWidth <= scroll.clientWidth + 1;
    })()`), "Expanded list must keep mobile records at " + width);
    await fit();
    await evaluate(`document.querySelector('.admin-list-toolbar button[aria-label="Краткий вид"]').click()`);
    await until('!document.querySelector(".admin-table-responsive[data-all-columns]")');
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  assert.ok(await evaluate('document.querySelector(".admin-list-panel[hidden] .admin-record-search") && document.querySelector(".admin-users-filter[hidden]") && [...document.querySelectorAll(".admin-list-toolbar .mz-icon-button")].every(b=>{const r=b.getBoundingClientRect();return r.width>=44&&r.height>=44;})'), "Collapsed capsule saves space with 44px controls");
  await evaluate('document.querySelector(".admin-list-toolbar button[aria-label=Фильтры]").click()');
  await until('(()=>{const e=document.querySelector(".admin-users-filter select[name=status]");return Boolean(e?.checkVisibility()&&e.classList.contains("mz-select--menu"));})()');
  assert.ok(await evaluate('(()=>{const e=document.querySelector(".admin-users-filter select[name=status]");return e.tagName==="SELECT"&&e.labels.length===1&&getComputedStyle(e).borderTopLeftRadius==="14px"&&(!(CSS.supports("appearance","base-select")&&CSS.supports("selector(select::picker(select))"))||getComputedStyle(e).appearance==="base-select");})()'),"Forma filter picker preserves native label/value and central control geometry");
  assert.equal(await evaluate('document.querySelector(".admin-users-filter select[name=activation] option[value=PENDING]")?.value'), "PENDING");
  await fill("status", "ACTIVE");
  assert.equal(await evaluate('new FormData(document.querySelector(".admin-users-filter form")).get("status")'),"ACTIVE");
  await click("Применить фильтры");
  await until("new URLSearchParams(location.search).get('status') === 'ACTIVE'");
  // The router updates history before React commits the active filter indicator.
  await until('Boolean(document.querySelector(".admin-users-filter[hidden]") && document.querySelector(".admin-list-toolbar button[data-selected=true][aria-expanded=false]"))');
  assert.equal(await evaluate(`Boolean(document.querySelector(".admin-users-filter[hidden]") && document.querySelector(".admin-list-toolbar button[data-selected=true][aria-expanded=false]"))`), true, "Applied filters stay marked after collapse");
  await evaluate(`document.querySelector('.admin-list-toolbar button[aria-label="Поиск записи"]').click()`);
  await evaluate('document.querySelector(".admin-record-search input[name=term]").focus()');
  await until('getComputedStyle(document.querySelector(".admin-record-search input[name=term]")).backgroundColor === "rgb(40, 32, 51)"');
  assert.ok(await evaluate('(() => { const field = document.querySelector(".admin-record-search input[name=term]"); return field.classList.contains("mz-control") && getComputedStyle(field).outlineStyle === "none" && getComputedStyle(field).boxShadow !== "none" && field.labels.length === 1 && field.labels[0].htmlFor === field.id && getComputedStyle(field.labels[0]).color === "rgb(186, 160, 228)"; })()'), "Exact record search uses shared Quiet Focus");
  assert.ok(await evaluate('[...document.querySelectorAll(".admin-record-search .mz-control, .admin-users-filter .filters .mz-control")].every(field => Boolean(field.closest(".mz-field") && field.labels.length === 1 && field.labels[0].htmlFor === field.id))'), "Search and list filters use explicit shared labels");
  assert.equal(await evaluate("Boolean(document.querySelector('.mz-drawer[open]'))"), false);
  await fill("term", "missing-customer");
  await evaluate('document.querySelector(".admin-record-search").requestSubmit()');
  await until('Boolean(document.querySelector(".admin-list-results [data-empty-kind=search] .mz-empty-art"))');
  assert.ok(await evaluate('document.querySelector(".admin-list-results [data-empty-kind=search] h2")?.textContent === "Ничего не найдено"'));
  for (const width of [320, 360, 390, 768, 1280]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: width < 820 });
    await fit();
    assert.ok(await evaluate('(() => { const state = document.querySelector(".admin-list-results [data-empty-kind=search]"); const art = state.querySelector(".mz-empty-art"); const a = art.getBoundingClientRect(), r = state.getBoundingClientRect(); return a.width === 72 && a.height === 64 && a.left >= r.left && a.right <= r.right && getComputedStyle(state).borderTopLeftRadius === "18px"; })()'), "Search Empty geometry at " + width);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  failedExactSearch = true;
  await evaluate('document.querySelector(".admin-record-search").requestSubmit()');
  await until('Boolean(document.querySelector(".admin-record-search [role=alert]"))');
  assert.ok(await evaluate('!document.querySelector(".admin-list-results [data-empty-kind=search]")'), "Failed lookup must not appear as empty result");
  failedExactSearch = false;
  await click("Вернуться к списку");
  await until(text(customer.email));
  await until('Boolean(document.querySelector(".admin-list-toolbar [data-refresh-active=false]") && document.getElementById("row-id-customer"))');
  const readRefreshGeometry = () => evaluate(`(() => { const slot = document.querySelector(".admin-list-toolbar .mz-living-refresh").getBoundingClientRect(); const row = document.getElementById("row-id-customer").getBoundingClientRect(); return { slot: [slot.x,slot.y,slot.width,slot.height], row: [row.x,row.y,row.width,row.height] }; })()`);
  // Use the actual manual read control; synthetic visibility events do not reliably trigger focusManager in headless Chromium.
  const refreshList = () => until(`(() => { const button = document.querySelector('.admin-list-toolbar button[aria-label="Обновить список"]'); if (!button || button.disabled || !button.checkVisibility()) return false; button.click(); return true; })()`);
  const refreshRequestStart = usersRefreshRequests;
  const idleGeometry = await readRefreshGeometry();
  holdUsersRefresh = true;
  await refreshList();
  await until('Boolean(document.querySelector(".admin-list-toolbar [data-refresh-active=true]"))');
  assert.ok(await evaluate('document.querySelector(\' .admin-list-toolbar button[aria-label="Обновить список"]\'.trim()).disabled'), "Manual refresh prevents duplicate clicks while fetching");
  assert.ok(await evaluate('Boolean(document.getElementById("row-id-customer") && !document.querySelector("[data-load-layout=records]"))'), "Background read preserves rows instead of replacing with skeleton");
  assert.ok(await evaluate(`(()=>{const slot=document.querySelector(".admin-list-toolbar .mz-living-refresh"),dots=slot.querySelector(".mz-refresh-current .mz-local-dots"),reserve=slot.querySelector(".mz-refresh-reserve .mz-local-dots");return slot.getAttribute("role")==="status"&&dots?.getAttribute("aria-hidden")==="true"&&dots.querySelectorAll("circle").length===3&&[...dots.querySelectorAll("circle")].every(c=>getComputedStyle(c).animationName==="mz-local-wait"&&getComputedStyle(c).animationIterationCount==="3")&&reserve?.dataset.localActive==="false"&&[...reserve.querySelectorAll("circle")].every(c=>getComputedStyle(c).animationName==="none");})()`),"Local refresh has bounded motion and an inert reserve");
  const activeGeometry = await readRefreshGeometry();
  for (const key of ["slot", "row"]) assert.ok(idleGeometry[key].every((value, i) => Math.abs(value - activeGeometry[key][i]) < 1), "Refresh does not move " + key + ": " + JSON.stringify({idleGeometry, activeGeometry}));
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
  await until('[...document.querySelectorAll(".admin-list-toolbar .mz-refresh-current .mz-local-dots circle")].length===3&&[...document.querySelectorAll(".admin-list-toolbar .mz-refresh-current .mz-local-dots circle")].every(c=>getComputedStyle(c).animationName==="none")');
  await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"no-preference"}]});
  await until('[...document.querySelectorAll(".admin-list-toolbar .mz-refresh-current .mz-local-dots circle")].length===3&&[...document.querySelectorAll(".admin-list-toolbar .mz-refresh-current .mz-local-dots circle")].every(c=>getComputedStyle(c).animationName==="mz-local-wait")');
  holdUsersRefresh = false;
  await until('Boolean(document.querySelector(".admin-list-toolbar [data-refresh-active=false]"))');
  assert.ok(await evaluate('!document.querySelector(".admin-list-toolbar .mz-refresh-current .mz-local-dots")'),"Completed refresh removes active motion");
  assert.ok(usersRefreshRequests > refreshRequestStart, "Refresh reached the filtered users endpoint");
  usersRefreshStatus = 503;
  await refreshList();
  await until('Boolean(document.querySelector(".admin-list-results .mz-load-stale-list") && document.getElementById("row-id-customer"))');
  assert.ok(await evaluate('!document.querySelector(".admin-list-toolbar [data-refresh-active=true]")'), "Transient read failure labels retained data instead of announcing refresh");
  usersRefreshStatus = 403;
  await refreshList();
  await until('!document.querySelector(".admin-list-results")');
  assert.ok(await evaluate('!document.getElementById("row-id-customer")'), "Explicit permission denial hides cached list rows");
  usersRefreshStatus = 200;
  await click("Обновить");
  await until('Boolean(document.getElementById("row-id-customer") && document.querySelector(".admin-list-toolbar [data-refresh-active=false]"))');
  assert.ok(await evaluate('!document.querySelector(".admin-list-results .mz-load-stale-list")'), "Successful read restores fresh list");
  assert.ok(usersRefreshRequests >= refreshRequestStart + 4, "Each refresh lifecycle phase reached the HTTP fixture");
  console.log("MZT Living Refresh: actual manual read, stable row/slot, transient failure, denied read, recovery");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "k", code: "KeyK", modifiers: 2, windowsVirtualKeyCode: 75 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "k", code: "KeyK", modifiers: 2, windowsVirtualKeyCode: 75 });
  await until(text("Поиск клиентов"));
  await evaluate(`(() => {
    const field = document.querySelector("#admin-search-query");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "synthetic@example.invalid");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  await until("document.activeElement.id === 'admin-search-query'");
  await click("Найти");
  await until("Boolean(document.querySelector('.admin-search-results a'))");
  await evaluate('document.querySelector("#admin-search-query").focus()');
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 });
  await until("Boolean(document.activeElement.closest('.admin-search-results'))");
  customerPortalFixture = true;
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  await until("Boolean(document.querySelector('.admin-customer'))");
  assert.ok(await evaluate("!document.querySelector('.admin-compact-users').checkVisibility() && !location.href.includes('synthetic@example.invalid')"));
  assert.equal(await evaluate("document.querySelectorAll('.mz-section-capsule-rail > button').length"), 5);
  for (const width of [320, 360, 390, 768]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: true });
    await until('document.querySelector(".mz-section-capsule-rail").checkVisibility()');
    assert.ok(await evaluate('(() => { const rail = document.querySelector(".mz-section-capsule-rail"); return rail.scrollWidth <= rail.clientWidth + 1 && [...rail.querySelectorAll("button")].every(b => b.getBoundingClientRect().width >= 44 && b.getBoundingClientRect().height >= 44); })()'));
  }
  // Exercise the real touch path on the customer capsule. Preview never
  // changes route, caption or pressed state until release. Cancellation rolls back.
  await send("Emulation.setDeviceMetricsOverride",{width:390,height:800,deviceScaleFactor:1,mobile:true});
  await evaluate('document.querySelector(".mz-section-capsule-rail").scrollIntoView({block:"center",behavior:"instant"})');
  await until('(()=>{const r=document.querySelector(".mz-section-capsule-rail");return r?.checkVisibility()&&Math.abs(r.getBoundingClientRect().width-r.parentElement.getBoundingClientRect().width)<=1;})()');
  const points=await evaluate('(()=>{const rail=document.querySelector(".mz-section-capsule-rail");return [...rail.querySelectorAll("button")].map(b=>{const r=b.getBoundingClientRect(),x=Math.round(r.left+r.width/2),y=Math.round(r.top+r.height/2);return {x,y,hit:b.contains(document.elementFromPoint(x,y))};});})()');
  assert.ok(points.every(p=>p.hit),"All capsule touch targets are reachable");
  const capState=()=>evaluate('(()=>{const r=document.querySelector(".mz-section-capsule-rail"),i=r.querySelector(".mz-section-capsule-indicator");return {hash:location.hash,caption:r.parentElement.querySelector(".mz-section-capsule-caption").textContent,pressed:[...r.querySelectorAll("[aria-pressed=true]")].map(b=>b.getAttribute("aria-label")),drag:r.dataset.dragging==="true",preview:r.querySelector("[data-preview=true]")?.getAttribute("aria-label")??null,x:i.getBoundingClientRect().left};})()');
  const initialCap=await capState();
  assert.equal(initialCap.caption,"Обзор");
  await send("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:1});
  const touch=async(type,point)=>send("Input.dispatchTouchEvent",{type,touchPoints:point?[{x:point.x,y:point.y,id:0}]:[]});
  try {
    await touch("touchStart",points[0]);
    await touch("touchMove",{x:points[0].x+Math.round((points[1].x-points[0].x)/2),y:points[0].y});
    await until('document.querySelector(".mz-section-capsule-rail").dataset.dragging==="true"');
    const midway=await capState();
    assert.ok(midway.x>initialCap.x+5&&midway.x<initialCap.x+points[1].x-points[0].x,"Continuous intermediate indicator position");
    assert.deepEqual([midway.hash,midway.caption,midway.pressed],[initialCap.hash,initialCap.caption,initialCap.pressed]);
    await touch("touchMove",points[1]);
    await until('document.querySelector(".mz-section-capsule-rail [data-preview=true]")?.getAttribute("aria-label")==="Подписка"');
    await touch("touchCancel");
    await until('!document.querySelector(".mz-section-capsule-rail").dataset.dragging');
    assert.deepEqual((await capState()).pressed,initialCap.pressed);
    assert.equal((await capState()).hash,initialCap.hash);
    await until('!document.querySelector(".mz-section-capsule-indicator").getAnimations().some(a=>a.playState==="running"||a.pending)');
    await touch("touchStart",points[0]);
    await touch("touchMove",points[1]);
    await until('document.querySelector(".mz-section-capsule-rail [data-preview=true]")?.getAttribute("aria-label")==="Подписка"');
    assert.equal((await capState()).hash,initialCap.hash);
    await touch("touchEnd");
    // History can update before React Router commits the controlled tab/panel.
    // Wait for the complete user-visible commit, not merely the URL mutation.
    try {
      await until('(()=>{const r=document.querySelector(".mz-section-capsule-rail"),panel=document.querySelector(".admin-customer [role=tabpanel]");return Boolean(location.hash==="#subscription"&&r&&!r.dataset.dragging&&!r.querySelector("[data-preview=true]")&&r.parentElement.querySelector(".mz-section-capsule-caption").textContent==="Подписка"&&r.querySelectorAll("[aria-pressed=true]").length===1&&r.querySelector("[aria-pressed=true]")?.getAttribute("aria-label")==="Подписка"&&panel?.querySelector(".mz-action-portal-trigger")?.checkVisibility());})()');
    } catch (error) {
      throw new Error("FE-02 release commit did not converge: "+JSON.stringify(await capState()),{cause:error});
    }
    assert.deepEqual((await capState()).pressed,["Подписка"]);
    assert.equal(await evaluate('Boolean(document.querySelector("dialog[open]"))'),false);
  } finally { await send("Emulation.setTouchEmulationEnabled",{enabled:false}); }
  await evaluate('document.querySelector(\'.mz-section-capsule-rail button[aria-label="Обзор"]\').click()');
  await until('location.hash==="" && document.querySelector(".mz-section-capsule-caption").textContent==="Обзор"');
  console.log("FE-02 capsule: full width, continuous touch preview, cancel, release-only commit");
  await evaluate('document.querySelector(".mz-section-capsule-rail > button").focus()');
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
  assert.ok(await evaluate('(() => { const b = document.activeElement; return b.matches(".mz-section-capsule-rail > button:focus-visible") && getComputedStyle(b).outlineStyle === "none" && getComputedStyle(b, "::after").height === "2px"; })()'), "Capsule keyboard focus uses the internal marker");
  await click("Другие разделы");
  await until('(()=>{const d=document.querySelector(".mz-section-capsule-sheet.mz-bottom-sheet[open]");return Boolean(d&&!d.getAnimations().some(a=>a.playState==="running"||a.pending)&&Math.abs(d.getBoundingClientRect().bottom-innerHeight)<=1&&getComputedStyle(d).borderTopLeftRadius==="26px"&&getComputedStyle(d).borderBottomLeftRadius==="0px");})()');
  const journalGlyph = await evaluate('(()=>{const b=[...document.querySelectorAll(".mz-section-capsule-option")].find(b=>b.textContent.trim()==="Журнал"),s=b?.querySelector("svg");return s?{geometry:s.innerHTML,hidden:s.getAttribute("aria-hidden"),width:s.getAttribute("width"),height:s.getAttribute("height")}:null;})()');
  assert.ok(journalGlyph?.geometry&&journalGlyph.hidden==="true"&&journalGlyph.width==="20"&&journalGlyph.height==="20","Decorative journal option retains 20px slot");
  await click("Журнал");
  await until('location.hash === "#journal" && document.querySelector(".mz-section-capsule-caption").textContent === "Журнал"');
  const overflowGlyph=await evaluate('(()=>{const s=document.querySelector(".mz-section-capsule-rail > [data-current=true] svg");return s?{geometry:s.innerHTML,hidden:s.getAttribute("aria-hidden"),width:s.getAttribute("width"),height:s.getAttribute("height")}:null;})()');
  assert.deepEqual(overflowGlyph,{...journalGlyph,width:"21",height:"21"},"Selected overflow keeps the same contextual glyph in its 21px slot");
  assert.ok(await evaluate('Boolean(document.querySelector(".mz-section-capsule-rail > [data-current=true]"))'));
  await evaluate('document.querySelector(\'.mz-section-capsule-rail button[aria-label="Обзор"]\').click()');
  await until('location.hash === "" && document.querySelector(".mz-section-capsule-caption").textContent === "Обзор"');
  await evaluate('document.querySelector(\'.mz-section-capsule-rail button[aria-label="Подписка"]\').click()');
  await until('location.hash === "#subscription" && Boolean(document.querySelector(".mz-action-portal-trigger"))');
  assert.ok(await evaluate('document.querySelector(".mz-action-portal-body").hidden && [...document.querySelectorAll("summary")].some(e=>e.textContent.trim()==="Продлить подписку" && e.checkVisibility())'));
  await click("Дополнительные действия");
  await until('document.querySelectorAll(".mz-action-portal .mz-command-dock-trigger").length === 3 && !document.querySelector(".mz-action-portal-body").hidden');
  await evaluate('document.querySelector(".mz-action-portal .mz-command-dock-trigger[aria-label=\\"Изменить лимит устройств\\"]").click()');
  await until('Boolean(document.querySelector(".mz-action-portal .mz-command-dock-panel:not([hidden]) input[name=deviceLimit]"))');
  await evaluate('(() => {const form = document.querySelector(".mz-action-portal .mz-command-dock-panel:not([hidden]) form"); form.elements.deviceLimit.value="7"; form.elements.reason.value="Проверка интерфейса";})()');
  await click("Дополнительные действия");
  await until('document.querySelector(".mz-action-portal-body").hidden');
  await click("Дополнительные действия");
  await until('document.querySelector(".mz-action-portal .mz-command-dock-panel:not([hidden]) input[name=deviceLimit]").value === "7"');
  await click("Проверить изменения");
  await until('Boolean(document.querySelector(".mz-action-portal dialog[open]")) && document.querySelector(".mz-action-portal-trigger").disabled');
  await click("Отмена");
  await until('!document.querySelector(".mz-action-portal dialog[open]") && !document.querySelector(".mz-action-portal-trigger").disabled');
  await evaluate('document.querySelector(".mz-action-portal .mz-command-dock-panel:not([hidden]) button[aria-label=Свернуть]").click()');
  await until('document.activeElement.matches(".mz-action-portal .mz-command-dock-trigger[aria-label=\\"Изменить лимит устройств\\"]")');
  await click("Дополнительные действия");
  await evaluate('document.querySelector(\'.mz-section-capsule-rail button[aria-label="Обзор"]\').click()');
  await until('location.hash === "" && document.querySelector(".mz-section-capsule-caption").textContent === "Обзор"');
  customerPortalFixture = false;
  await send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 800, deviceScaleFactor: 1, mobile: false });
  await until('document.querySelector(".admin-customer .mz-tabs").checkVisibility()');
  assert.equal(await evaluate("document.querySelectorAll('[role=tablist] [role=tab]').length"), 7);
  assert.ok(await evaluate('(()=>{const rail=document.querySelector(".admin-customer .mz-tabs");return getComputedStyle(rail).borderTopLeftRadius==="18px"&&[...rail.querySelectorAll("[role=tab]")].every(b=>b.offsetHeight>=44&&b.offsetWidth>=44&&getComputedStyle(b).borderTopLeftRadius==="14px");})()'),"Forma desktop segments use 18/14 geometry without changing tab semantics");
  await evaluate('document.querySelector("[role=tab][aria-selected=true]").focus()');
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "End", code: "End", windowsVirtualKeyCode: 35 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "End", code: "End", windowsVirtualKeyCode: 35 });
  await until('location.hash === "#journal" && document.querySelector(".admin-customer .mz-tabs [aria-selected=true]")?.textContent === "Журнал"');
  await until(`(() => {
    const selected = document.activeElement;
    const tabs = document.querySelector(".admin-customer .mz-tabs");
    if (!selected || !tabs || selected.textContent !== "Журнал" || selected.getAttribute("aria-selected") !== "true") return false;
    const item = selected.getBoundingClientRect(), rail = tabs.getBoundingClientRect();
    return item.left >= rail.left - 1 && item.right <= rail.right + 1
      && item.top >= rail.top - 1 && item.bottom <= rail.bottom + 1
      && tabs.scrollWidth <= tabs.clientWidth + 1
      && Boolean(document.getElementById(selected.getAttribute("aria-controls")));
  })()`);
  // Hash-only navigation must not let the shell steal keyboard focus.
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Home", code: "Home", windowsVirtualKeyCode: 36 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Home", code: "Home", windowsVirtualKeyCode: 36 });
  await until('location.hash === "" && document.activeElement.matches(".admin-customer .mz-tabs [role=tab][aria-selected=true]") && document.activeElement.textContent === "Обзор"');
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "End", code: "End", windowsVirtualKeyCode: 35 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "End", code: "End", windowsVirtualKeyCode: 35 });
  await until('location.hash === "#journal" && document.activeElement.matches(".admin-customer .mz-tabs [role=tab][aria-selected=true]") && document.activeElement.textContent === "Журнал"');
  console.log("MZT desktop customer tabs: Home/End preserve active tab focus across hash navigation");
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await click("К списку");
  await until("location.pathname === '/users' && location.search.includes('status=ACTIVE')");
  await until('(() => { const link = document.getElementById("row-id-customer"); if (!link?.checkVisibility()) return false; link.click(); return true; })()');
  await until("Boolean(document.querySelector('.admin-customer'))");
  await click("К списку");
  await until("document.activeElement.id === 'row-id-customer'");
  await menu("Тарифы");
  await until(text(plan.name));
  assert.ok(await evaluate(`(() => {
    const host = document.querySelector('.admin-identity-records[data-record-kind="plan"]');
    const link = document.getElementById("row-fixture-plan");
    const row = link?.closest("tr");
    const cells = row ? [...row.querySelectorAll("td")].filter(cell => cell.checkVisibility()) : [];
    return Boolean(host && row && cells.length === 3 && cells.every(cell => getComputedStyle(cell).backgroundColor === "rgba(0, 0, 0, 0)") &&
      row.querySelector('td[data-column="isActive"] .mz-semantic-status') &&
      getComputedStyle(row.querySelector('td[data-column="isActive"]'), "::before").content === "none" &&
      row.querySelector('td[data-column="deviceLimit"]').textContent.includes("5") &&
      !document.querySelector(".admin-list-creation:not([hidden])"));
  })()`), "Compact tariff record retains actual device limit and sale status without duplicate label or tiled cells");
  await until('(() => { const b = document.querySelector(".admin-list-toolbar button[aria-label=\\\"Создание тарифа\\\"]"); if (!b?.checkVisibility()) return false; b.click(); return true; })()');
  assert.ok(await evaluate(`(() => { const input = document.querySelector(".admin-plan-draft input[name=deviceLimit]"); const wrapper = input?.closest(".mz-precision-input"); const unit = wrapper?.querySelector(".mz-precision-unit"); const hint = input?.getAttribute("aria-describedby")?.split(/\\s+/); return Boolean(unit && hint?.includes(unit.id) && input.labels.length === 1 && input.type === "number" && input.min === "1" && input.max === "100" && input.step === "1" && input.required && getComputedStyle(input).borderTopLeftRadius === "14px" && getComputedStyle(unit).position === "absolute"); })()`), "Plan creation uses native precision field and shared geometry");
  for (const width of [320,360,390,768,1280]) {
    await send("Emulation.setDeviceMetricsOverride", {width,height:800,deviceScaleFactor:1,mobile:width<820});
    await fit();
    assert.ok(await evaluate(`(() => {
      const input=document.querySelector('.admin-plan-draft input[name=deviceLimit]'), unit=input.closest('.mz-precision-input').querySelector('.mz-precision-unit'), icon=input.closest('.mz-precision-input').querySelector('.mz-precision-icon');
      const a=input.getBoundingClientRect(),b=unit.getBoundingClientRect(),c=icon.getBoundingClientRect();
      const rail=document.querySelector('.admin-plan-code > .mz-action-rail'),r=rail.getBoundingClientRect();
      const buttons=[...rail.querySelectorAll('button')];
      return unit.textContent==='шт.' && Math.abs((a.top+a.bottom-b.top-b.bottom)/2)<=1 && Math.abs((a.top+a.bottom-c.top-c.bottom)/2)<=1 &&
        rail.dataset.appearance==='unified' && getComputedStyle(rail).borderLeftWidth==='1px' && buttons.length===2 &&
        buttons.every(button=>{const t=button.getBoundingClientRect();return t.width>=44&&t.height>=44&&t.left>=r.left-1&&t.right<=r.right+1&&button.type==='button';});
    })()`),"Centered device unit and actual code capsule at "+width);
  }
  await send("Emulation.setDeviceMetricsOverride", {width:360,height:800,deviceScaleFactor:1,mobile:true});
  const originalCode=await evaluate('document.querySelector(".admin-plan-draft input[name=code]").value');
  await click("Сгенерировать новый код");
  await until('document.querySelector(".admin-plan-draft input[name=code]").value !== '+JSON.stringify(originalCode));
  const automatic = await evaluate('document.querySelector(".admin-plan-draft input[name=code]").value');
  assert.match(automatic, /^[a-z0-9][a-z0-9-]{1,30}$/);
  const fillPlan = (name, value) => evaluate(`(() => {
    const field = document.querySelector(".admin-plan-draft input[name=" + ${JSON.stringify(name)} + "]");
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, ${JSON.stringify(value)});
    field.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  await fillPlan("name", "Тариф 東京");
  await evaluate(`document.querySelector('.admin-list-toolbar button[aria-label="Создание тарифа"]').click()`);
  await until('Boolean(document.querySelector(".admin-list-creation[hidden]"))');
  await evaluate(`document.querySelector('.admin-list-toolbar button[aria-label="Создание тарифа"]').click()`);
  await until('Boolean(document.querySelector(".admin-list-creation:not([hidden])"))');
  assert.equal(await evaluate('document.querySelector(".admin-plan-draft input[name=name]").value'), "Тариф 東京");
  assert.equal(await evaluate('document.querySelector(".admin-plan-draft input[name=code]").value'), automatic);
  await click("Указать код вручную");
  assert.ok(await evaluate(`(() => {const rail=document.querySelector('.admin-plan-code > .mz-action-rail'),b=rail.querySelector('button');return rail.dataset.appearance==='individual'&&rail.querySelectorAll('button').length===1&&getComputedStyle(b).borderLeftWidth==='1px'&&b.offsetHeight>=44&&b.type==='button';})()`),"Manual code mode has a visible standalone secondary action");
  assert.equal(await evaluate('document.querySelector(".admin-plan-draft input[name=code]").value'),automatic);
  await fillPlan("code", "standard");
  const beforePlanCreate = stepUps;
  await submitRoutine("Создать тариф");
  await until(text("Этот код тарифа уже занят"));
  assert.ok(await evaluate('Boolean(document.querySelector(".mz-quiet-signal[data-tone=attention][role=alert] svg"))'), "Known plan rejection uses semantic attention feedback");
  assert.equal(await evaluate('document.querySelector(".admin-plan-draft input[name=name]").value'), "Тариф 東京");
  await click("Использовать автоматический код");
  assert.equal(await evaluate('document.querySelector(".admin-plan-draft input[name=code]").value'), automatic);
  await submitRoutine("Создать тариф");
  await until(text("Повторить тот же запрос"));
  await until(text("Результат не подтверждён"));
  await until('Boolean(document.querySelector(".admin-list-creation:not([hidden])") && document.querySelector(".admin-list-toolbar button[aria-controls$=create]").disabled && document.querySelector(".admin-list-toolbar button[aria-controls$=filters]").disabled)');
  assert.ok(await evaluate('Boolean(document.querySelector(".mz-quiet-signal[data-tone=waiting][role=alert] svg"))'), "Unconfirmed routine command uses waiting semantics");
  await click("Повторить тот же запрос");
  await verifyCommandResult("plan.create-saved");
  await until('document.querySelector(".admin-plan-draft input[name=name]")?.value === ""');
  assert.equal(planCreateCalls, 3);
  assert.equal(stepUps, beforePlanCreate);
  await fit();
  await click(plan.name);
  await until(text("История предложений"));
  await until('document.querySelectorAll(".mz-action-rail[data-layout=disclosures] details.command").length === 2');
  const beforeVersionRefresh = versionReads;
  await until(`(() => { const rail=document.querySelector('[aria-label="Управление историей предложений"]'); const b=rail?.querySelector("button"); if(!b||b.disabled)return false; b.click();return true; })()`);
  for (let i=0; i<100 && versionReads===beforeVersionRefresh; i++) await delay(50);
  assert.ok(versionReads>beforeVersionRefresh,"Offer history toolbar issues a real read");
  assert.ok(await evaluate(text("Нет запланированных публикаций.")));
  assert.equal(await evaluate(text("Архивная публикация")), false, "Completed publication does not appear in pending schedule");
  await click("История запланированных публикаций");
  await until(text("Архивная публикация"));
  assert.ok(await evaluate(`(() => { const table = [...document.querySelectorAll('.admin-compact-records')].find(node => node.textContent.includes('Архивная публикация')); return !!table && table.querySelector('td[data-column=status] .mz-semantic-status__label')?.textContent === 'Отменён' && ['name','status','dueAt','finishedAt','amountMinor','durationMonths'].every(key => table.querySelector('td[data-column="'+key+'"]')?.checkVisibility()); })()`), "Scheduled publication history uses shared records without losing actual fields or status");
  await fit();
  const historyAction = label => until(`(() => {const b=document.querySelector('button[aria-label="'+${JSON.stringify(label)}+'"]');if(!b||b.disabled)return false;b.click();return true;})()`);
  await historyAction("Следующая страница расписания");
  await until(text("Предыдущая публикация"));
  assert.equal(await evaluate(text("Архивная публикация")), false);
  await historyAction("Обновить историю расписания");
  await historyAction("К началу истории расписания");
  await until(text("Архивная публикация"));
  assert.equal(await evaluate(text("Предыдущая публикация")), false);
  assert.ok(await evaluate('document.querySelectorAll(".admin-plan-offer").length === 2'));
  assert.ok(await evaluate('(() => {const rail=document.querySelector(".mz-action-rail[data-layout=disclosures]"); return rail?.dataset.appearance==="hybrid" && rail.querySelectorAll("details.command").length===2 && rail.querySelector("[data-priority=primary]").querySelector("summary").textContent.trim()==="Изменить условия";})()'));
  const draftTrigger = '.mz-action-rail[data-layout=disclosures] details[data-icon-only=true] > summary';
  assert.ok(await evaluate(`(() => {const e=document.querySelector(${JSON.stringify(draftTrigger)});return e?.getAttribute("aria-label")==="Обновить черновик тарифа" && e.textContent.trim()==="" && e.getBoundingClientRect().width>=44 && e.getBoundingClientRect().height>=44;})()`));
  await evaluate(`document.querySelector(${JSON.stringify(draftTrigger)}).click()`);
  await until('Boolean(document.querySelector(".mz-action-rail details[data-icon-only=true][open] input[name=name]")?.checkVisibility())');
  assert.ok(await evaluate('(() => {const rail=document.querySelector(".mz-action-rail[data-layout=disclosures]"),draft=rail.querySelector("[data-icon-only=true]"); return draft.getBoundingClientRect().width >= rail.getBoundingClientRect().width-2;})()'));
  await evaluate(`document.querySelector(${JSON.stringify(draftTrigger)}).click()`);
  await click("Запланировать изменение");
  const scheduleForm = ".admin-plan-schedule details[data-form-phase]";
  const previewFacts = selector => evaluate(`(()=>{const wrapper=document.querySelector(${JSON.stringify(selector+" [data-offer-preview-valid]")});const card=wrapper?.querySelector('[data-offer-card="preview"]');if(!card)return null;const button=card.querySelector("button");return {
    name:card.querySelector("h2").textContent,price:card.querySelector(".mzt-price").textContent.replace(/\\s/g," "),
    terms:card.querySelector("p.mz-muted").textContent.replace(/\\s/g," "),valid:wrapper.dataset.offerPreviewValid==="true",
    button:button.type,disabled:button.disabled,grid:getComputedStyle(card).display
  };})()`);
  await until(`document.querySelector('${scheduleForm} input[name=dueAt]')?.checkVisibility()`);
  assert.deepEqual(await previewFacts(scheduleForm),{name:plan.name,price:"110,00 ₽",terms:"1 мес. · до 5 устройств",valid:true,button:"button",disabled:true,grid:"grid"});
  const beforeScheduleDraft={commandCalls,stepUps};
  const scheduleDate="2027-01-01T12:00";
  await fill("dueAt",scheduleDate);
  await fill("reason","Причина расписания");
  await until(`document.querySelector('${scheduleForm}')?.dataset.formDirty==="true"`);
  const scheduleSelect = id => evaluate(`(()=>{const e=document.querySelector('${scheduleForm} [data-offer-selection]');e.value=${JSON.stringify(id)};e.dispatchEvent(new Event("change",{bubbles:true}));})()`);
  await scheduleSelect("offer-usd");
  await until(text("Отменить изменения?"));
  await click("Продолжить редактирование");
  await until('!document.querySelector("dialog[open]")');
  assert.equal(await evaluate(`document.querySelector('${scheduleForm} input[name=dueAt]').value`),scheduleDate);
  assert.equal(await evaluate(`document.querySelector('${scheduleForm} textarea[name=reason]').value`),"Причина расписания");
  await scheduleSelect("offer-usd");
  await until(text("Отменить изменения?"));
  await click("Отменить изменения");
  await until(`!document.querySelector("dialog[open]")&&document.querySelector('${scheduleForm}')?.dataset.formDirty==="false"`);
  assert.equal(await evaluate(`document.querySelector('${scheduleForm} input[name=dueAt]').value`),"");
  assert.equal(await evaluate(`document.querySelector('${scheduleForm} textarea[name=reason]').value`),"");
  assert.equal((await previewFacts(scheduleForm)).terms,"3 мес. · до 5 устройств");
  assert.deepEqual({commandCalls,stepUps},beforeScheduleDraft,"Schedule draft replacement does not execute or confirm");
  await evaluate(`document.querySelector('${scheduleForm} > summary').click()`);
  await until(`!document.querySelector('${scheduleForm}').open`);
  await click("Изменить условия");
  await until(text("Изменений нет."));
  const offerForm = ".admin-plan-overview details[data-form-phase]";
  const offerPhase = (phase, dirty) => `(()=>{const e=document.querySelector('${offerForm}');return e?.dataset.formPhase===${JSON.stringify(phase)}&&e.dataset.formDirty===${JSON.stringify(String(dirty))};})()`;
  await until(offerPhase("pristine",false));
  const originalOfferPrice = await evaluate(`document.querySelector('${offerForm} input[name=amountMajor]').value`);
  const originalSelection = await evaluate(`document.querySelector('${offerForm} [data-offer-selection]').value`);
  const selectOffer = id => evaluate(`(()=>{const e=document.querySelector('${offerForm} [data-offer-selection]');e.value=${JSON.stringify(id)};e.dispatchEvent(new Event("change",{bubbles:true}));})()`);
  const beforeDraftEditCalls = commandCalls;
  const beforePreviewStepUps = stepUps;
  assert.deepEqual(await previewFacts(offerForm),{name:plan.name,price:"110,00 ₽",terms:"1 мес. · до 5 устройств",valid:true,button:"button",disabled:true,grid:"grid"});
  await fillOfferPrice("123,45");
  await until(offerPhase("dirty",true));
  await until(text("Есть неопубликованные изменения условий."));
  assert.equal((await previewFacts(offerForm)).price,"123,45 ₽");
  await fillOfferPrice("");
  await until(`document.querySelector('${offerForm} [data-offer-preview-valid]')?.dataset.offerPreviewValid==="false"`);
  assert.equal((await previewFacts(offerForm)).price,"—");
  await fillOfferPrice("123,45");
  await until(`document.querySelector('${offerForm} [data-offer-preview-valid]')?.dataset.offerPreviewValid==="true"`);
  await fill("reason","Не терять причину");
  await selectOffer("offer-usd");
  await until(text("Отменить изменения?"));
  await click("Продолжить редактирование");
  await until('!document.querySelector("dialog[open]")');
  assert.equal(await evaluate(`document.querySelector('${offerForm} [data-offer-selection]').value`),originalSelection);
  assert.equal(await evaluate(`document.querySelector('${offerForm} input[name=amountMajor]').value`),"123,45");
  assert.equal(await evaluate(`document.querySelector('${offerForm} textarea[name=reason]').value`),"Не терять причину");
  await selectOffer("offer-usd");
  await until(text("Отменить изменения?"));
  await click("Отменить изменения");
  await until(`!document.querySelector("dialog[open]")&&document.querySelector('${offerForm} [data-offer-selection]').value==="offer-usd"`);
  assert.equal(await evaluate(`document.querySelector('${offerForm} textarea[name=reason]').value`),"");
  await selectOffer(originalSelection);
  await until(offerPhase("pristine",false));
  await selectOffer("new");
  await until(`document.querySelector('${offerForm} [data-offer-selection]').value==="new"`);
  const editPreviewSelect = (attribute,value) => evaluate(`(()=>{const e=document.querySelector('${offerForm} ['+${JSON.stringify(attribute)}+']');e.value=${JSON.stringify(value)};e.dispatchEvent(new Event("change",{bubbles:true}));})()`);
  const editPreviewInput = (field,value) => evaluate(`(()=>{const e=document.querySelector('${offerForm} input[name='+${JSON.stringify(field)}+']');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event("input",{bubbles:true}));})()`);
  await editPreviewSelect("data-offer-currency","XTR");
  await until(`document.querySelector('${offerForm} input[name=currency]').value==="XTR"`);
  await editPreviewSelect("data-offer-period","6");
  await editPreviewInput("name","MZT Preview");
  await editPreviewInput("deviceLimit","1");
  await fillOfferPrice("250");
  await until(`document.querySelector('${offerForm} [data-offer-preview-valid]')?.dataset.offerPreviewValid==="true" && document.querySelector('${offerForm} [data-offer-card=preview] h2').textContent==="MZT Preview"`);
  const stars = await evaluate('new Intl.NumberFormat("ru-RU",{style:"currency",currency:"XTR",currencyDisplay:"symbol",minimumFractionDigits:0,maximumFractionDigits:0}).format(250).replace(/\\s/g," ")');
  assert.deepEqual(await previewFacts(offerForm),{name:"MZT Preview",price:stars,terms:"6 мес. · до 1 устройства",valid:true,button:"button",disabled:true,grid:"grid"});
  await fillOfferPrice("250,5");
  await until(`document.querySelector('${offerForm} [data-offer-preview-valid]')?.dataset.offerPreviewValid==="false"`);
  assert.equal((await previewFacts(offerForm)).price,"—");
  await selectOffer(originalSelection);
  await until(text("Отменить изменения?"));
  await click("Отменить изменения");
  await until(`!document.querySelector("dialog[open]")&&document.querySelector('${offerForm} [data-offer-selection]').value===${JSON.stringify(originalSelection)}`);
  await until(offerPhase("pristine",false));
  assert.equal((await previewFacts(offerForm)).price,"110,00 ₽");
  assert.deepEqual({commandCalls,stepUps},{commandCalls:beforeDraftEditCalls,stepUps:beforePreviewStepUps},"Live preview never submits or requests proof");
  console.log("CX-01C+D shared live offer card: real RUB/USD/XTR fields, invalid and reverted drafts, noninteractive preview");
  await fillOfferPrice("123,45");
  await until(offerPhase("dirty",true));
  await fillOfferPrice(originalOfferPrice);
  await until(offerPhase("pristine",false));
  assert.equal(commandCalls,beforeDraftEditCalls,"Editing and reverting terms does not send a command");
  assert.ok(await evaluate('document.querySelector(".admin-offer-editor").closest("form").querySelector("button[type=submit]").disabled'));
  const precisionCentered = (name, expectedUnit) => evaluate(`(() => {
    const input=[...document.querySelectorAll('input[name="'+${JSON.stringify(name)}+'"]')].find(e=>e.checkVisibility()), host=input?.closest('.mz-precision-input');
    const unit=host?.querySelector('.mz-precision-unit'), icon=host?.querySelector('.mz-precision-icon');
    if(!input||!unit||!icon)return false;
    const a=input.getBoundingClientRect(),b=unit.getBoundingClientRect(),c=icon.getBoundingClientRect();
    return input.type==='number' && a.height>=44 && unit.textContent===${JSON.stringify(expectedUnit)} &&
      Math.abs((a.top+a.bottom-b.top-b.bottom)/2)<=1 && Math.abs((a.top+a.bottom-c.top-c.bottom)/2)<=1 &&
      b.left>=a.left && b.right<=a.right+1 && c.right<b.left && input.getAttribute('aria-describedby').split(/\\s+/).includes(unit.id);
  })()`);
  for(const width of [320,390,768,1280]){
    await send("Emulation.setDeviceMetricsOverride",{width,height:800,deviceScaleFactor:1,mobile:width<820});
    await fit();
    assert.ok(await precisionCentered("deviceLimit","шт."),"Centered native device limit at "+width);
     assert.ok(await evaluate(`(() => {const s=document.querySelector(".admin-offer-editor [data-offer-period]");return s?.checkVisibility()&&s.offsetHeight>=44&&s.value==="1"&&s.disabled;})()`),"Existing offer period is prefilled and preserved at "+width);
  }
  await send("Emulation.setDeviceMetricsOverride",{width:360,height:800,deviceScaleFactor:1,mobile:true});
  await fillOfferPrice("100");
  await until(offerPhase("dirty",true));
  await fill("reason", "Проверка команды на стенде");
  assert.ok(await evaluate(`(() => { const control = [...document.querySelectorAll('input[name="amountMajor"]')].find(node => node.checkVisibility());
    const reason = control?.form?.querySelector('textarea[name="reason"]');
    return control?.labels?.length === 1 && reason?.labels?.length === 1 && reason.required
      && Boolean(document.getElementById(reason.getAttribute("aria-describedby")));
  })()`), "Shared field labels, reason hint and native validation are preserved");
  await evaluate('[...document.querySelectorAll("button")].find(button => button.checkVisibility() && button.textContent === "Проверить изменения").focus()');
  await click("Проверить изменения");
  await until(text("Свежий код TOTP"));
  await until(offerPhase("reviewing",true));
  await until('document.activeElement.matches("dialog[open] h2")');
  assert.ok(await evaluate(`(() => { const b=document.querySelector("dialog[open] button.mz-living-action"); return b?.dataset.executionPhase==="ready" && b.getAttribute("aria-label")==="Подтвердить и выполнить" && b.dataset.workingLabel==="Выполняем…" && b.getBoundingClientRect().height>=44 && !b.disabled; })()`), "Living Action retains native protected submit and reserved labels");
  assert.ok(await evaluate(`(() => {const d=document.querySelector("dialog[open].mz-secure-confirmation"); const panel=d?.querySelector(".mz-secure-panel"); const pass=panel?.querySelector("[name=password]"), code=panel?.querySelector("[name=code]"); return d?.classList.contains("mz-confirmation--ordinary") && d.dataset.mztGeometry==="cipher-duo" && Boolean(d.querySelector(".mz-secure-review .mz-impact-preview")) && pass?.form===code?.form && pass?.autocomplete==="current-password" && code?.autocomplete==="one-time-code" && code.pattern==="[0-9]{6}" && panel.querySelectorAll("[name=code]").length===1 && Boolean(d.querySelector("button[type=submit].mz-button--primary"));})()`), "Protected publication uses one proof form and ordinary impact");
  assert.ok(await evaluate('(() => {const d=document.querySelector("dialog[open] .mz-impact-preview[data-appearance=delta]");const row=d?.querySelector("[data-impact-field=amountMinor]");return row?.querySelector(".mz-impact-delta")?.textContent.replace(/\\s/g," ")==="-10,00 RUB" && d.querySelectorAll("[data-impact-field]").length===1;})()'));
  await evaluate('document.querySelector("dialog[open] .mz-impact-preview details > summary").click()');
  await until('document.querySelector("dialog[open] .mz-impact-preview details").open');
  assert.ok(await evaluate(`(() => {
    const dialog = document.querySelector("dialog[open]");
    const table = dialog?.querySelector(".command-comparison");
    const row = table?.querySelector('[data-comparison-field="amountMinor"]');
    const values = [...(row?.querySelectorAll("td") ?? [])].map(x => x.textContent.replace(/\\s/g, " "));
    return values[0] === "110,00 RUB" && values[1] === "100,00 RUB"
      && Boolean(dialog.querySelector('[name="password"]')?.required)
      && Boolean(dialog.querySelector('[name="code"]')?.required)
      && table.scrollWidth <= table.clientWidth + 1;
  })()`), "Comparison preserves both prices, required step-up and narrow layout");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await until("!document.querySelector('dialog[open]') && document.activeElement.textContent === 'Проверить изменения'");
  await until(offerPhase("dirty",true));
  await click("Проверить изменения");
  await until(text("Свежий код TOTP"));
  await fill("password", fixtureSignInPassword);
  await fill("code", "123456");
  const beforeProtectedSubmit = stepUps;
  await click("Подтвердить и выполнить");
  await until('Boolean(document.querySelector("dialog[open] .mz-quiet-signal[data-tone=waiting] svg")) && [...document.querySelectorAll("dialog[open] button")].some(b=>!b.disabled && b.textContent.trim()==="Повторить тот же запрос")');
  assert.ok(await evaluate('Boolean(document.querySelector("dialog[open] .mz-quiet-signal[data-tone=waiting] svg"))'), "Unconfirmed privileged command uses waiting semantics");
  await until(offerPhase("unknown",true));
  await click("Повторить тот же запрос");
  await until('Boolean(document.querySelector("dialog[open] .mz-quiet-signal[data-tone=waiting]")) && [...document.querySelectorAll("dialog[open] button")].some(b=>!b.disabled && b.textContent.trim()==="Повторить тот же запрос")');
  assert.equal(commandCalls, 2);
  assert.equal(await evaluate('Boolean(document.querySelector("dialog[open] [name=password]"))'),false);
  // Closing the review does not create a new command or discard its key.
  await send("Input.dispatchKeyEvent", {type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  await send("Input.dispatchKeyEvent", {type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  await until('!document.querySelector("dialog[open]")');
  await menu("Обзор");
  await until('location.pathname === "/" && Boolean(document.querySelector("section[aria-label=\\"Восстановление операций с тарифами\\"]"))');
  assert.ok(await evaluate(`(() => {const panel=document.querySelector('section[aria-label="Восстановление операций с тарифами"]'),a=panel.querySelector('a.mz-navigation-link');return a?.offsetHeight>=44&&a.getAttribute('href')==='/plans/fixture-plan'&&Boolean(panel.querySelector('button.mz-button--secondary'));})()`),"Recovery navigation and receipt action retain distinct visual roles");
  await click("Вернуться к публикации");
  await until(text("История предложений"));
  await click("Вернуться к попытке");
  await click("Повторить тот же запрос");
  await until('Boolean(document.querySelector("dialog[open] .mz-quiet-signal[data-tone=waiting]")) && [...document.querySelectorAll("dialog[open] button")].some(b=>!b.disabled && b.textContent.trim()==="Повторить тот же запрос")');
  assert.equal(commandCalls, 3);
  assert.equal(await evaluate('Boolean(document.querySelector("dialog[open] [name=password]"))'),false);
  await click("Повторить тот же запрос");
  await verifyCommandResult("persisted-command");
  await until(`document.querySelector('${offerForm}')?.dataset.formPhase==="acknowledged"`);
  console.log("CX-01A form lifecycle: pristine/edit/revert/review/cancel/unknown/acknowledged on existing protected publication");
  assert.equal(commandCalls, 4);
  assert.equal(stepUps,beforeProtectedSubmit+1);
  assert.equal(commandBody.command.amountMinor, 10000);
  assert.ok(await evaluate(`[...document.querySelectorAll('section[aria-label="Восстановление операций с тарифами"] button')].some(b=>b.textContent.trim()==='Скрыть подтверждение'&&b.classList.contains('mz-button--secondary')&&b.offsetHeight>=44&&getComputedStyle(b).borderLeftColor!=='rgba(0, 0, 0, 0)')`));
  await click("Скрыть подтверждение");
  const beforeDraft=stepUps;
  await evaluate(`(() => {const summary=document.querySelector(${JSON.stringify(draftTrigger)});if(!summary.parentElement.open) summary.click();})()`);
  await until('Boolean(document.querySelector("details[data-icon-only=true][open] input[name=name]")?.checkVisibility())');
  await evaluate('document.querySelector("details[data-icon-only=true][open] input[name=name]").value="MZT Draft";document.querySelector("details[data-icon-only=true][open] button[type=submit]").click()');
  await until('Boolean(document.querySelector("details[data-icon-only=true][open] .mz-quiet-signal[data-tone=waiting]"))');
  assert.equal(draftCalls,1);
  await menu("Обзор");
  await until('location.pathname === "/" && document.body.innerText.includes("Редактирование черновика")');
  await click("Вернуться к черновику");
  await until(text("История предложений"));
  await until('Boolean(document.querySelector("details[data-icon-only=true][open]")) && document.body.innerText.includes("MZT Draft")');
  await click("Проверить результат");
  await until(text("Подтверждение пока не найдено. Исходный запрос сохранён."));
  assert.equal(draftCalls,1);assert.equal(receiptChecks,1);
  await click("Проверить результат");
  await verifyCommandResult("draft-saved");
  assert.equal(draftCalls,1);assert.equal(receiptChecks,2);assert.equal(stepUps,beforeDraft);
  await click("Скрыть подтверждение");
  async function confirmIdentity(withReason = true) {
    if (withReason) await fill("reason", "Проверка команды на стенде");
    await click("Проверить изменения");
    await until(text("Свежий код TOTP"));
    assert.equal(await evaluate(text(fixtureTemporary)), false);
    await fill("password", fixtureSignInPassword);
    await fill("code", "123456");
    await click("Подтвердить и выполнить");
  }
  await menu("Сотрудники");
  await until('(() => { const state = document.querySelector("td[data-column=enrollmentState] .mz-semantic-status[data-known=true][data-tone=success]"); return state?.querySelector(".mz-semantic-status__label")?.textContent === "Подключён" && Boolean(state.querySelector("svg")); })()');
  await until('(() => { const b = document.querySelector(".admin-list-toolbar button[aria-label=\\\"Добавление сотрудника\\\"]"); if (!b?.checkVisibility()) return false; b.click(); return true; })()');
  await click("Создать сотрудника");
  await click("Сгенерировать временный пароль");
  assert.equal(await evaluate('document.querySelector("input[name=temporaryPassword]").value.length'),24);
  await fill("username", "new-employee");
  await fill("temporaryPassword", fixtureTemporary);
  await confirmIdentity(false);
  await verifyCommandResult("staff.create-saved");
  await until('(() => { const link = document.getElementById("row-staff-001"); if (!link?.checkVisibility()) return false; link.click(); return true; })()');
  await until('document.querySelectorAll(".mz-disclosure--group").length === 4');
  assert.ok(await evaluate(`(() => {const links=[...document.querySelectorAll('[aria-label="Связанные разделы сотрудника"] a')];return links.length===5&&links.every(a=>a.classList.contains('mz-navigation-link')&&a.offsetHeight>=44&&a.querySelectorAll("svg").length===2)&&links[0].getAttribute('href')==='/staff/staff-001/sessions'&&links[1].getAttribute('href')==='/audit?actorId=staff-001'&&links[2].getAttribute('href')==='/audit?entityId=staff-001'&&links[3].getAttribute('href')==='/staff/staff-001/passkeys'&&links[4].getAttribute('href')==='/staff/staff-001/resets';})()`),"Staff related sections use shared accessible navigation, not mutation controls");
  assert.ok(await evaluate('(() => { const groups=[...document.querySelectorAll(".mz-disclosure--group")]; return groups.every(g=>!g.open) && groups[3].querySelector(".mz-disclosure-label").textContent==="Техническая информация"; })()'));
  await evaluate('document.querySelectorAll(".mz-disclosure--group")[3].querySelector("summary").click()');
  await until('document.querySelectorAll(".mz-disclosure--group")[3].open');
  assert.ok(await evaluate('document.querySelectorAll(".mz-disclosure--group")[3].innerText.includes("staff-001")'));
  await evaluate('document.querySelectorAll(".mz-disclosure--group")[0].querySelector("summary").click()');
  await click("Изменить роль и завершить сессии");
  await fill("role", "SUPPORT");
  await fill("reason", "Проверка команды на стенде");
  await click("Проверить изменения");
  await until('Boolean(document.querySelector("dialog[open]")) && document.querySelector(".mz-disclosure--group").dataset.locked === "true"');
  await evaluate('document.querySelector(".mz-disclosure--group > summary").click()');
  assert.ok(await evaluate('document.querySelector(".mz-disclosure--group").open'), "Active group cannot collapse");
  await click("Отмена");
  await until('!document.querySelector("dialog[open]") && !document.querySelector(".mz-disclosure--group").hasAttribute("data-locked")');
  assert.ok(await evaluate('document.querySelector(".mz-disclosure--group").open'));
  await confirmIdentity();
  await verifyCommandResult("staff.role-saved");
  await fit();
  await menu("Пользователи");
  const beforeRoutine = stepUps;
  await until('Boolean(document.querySelector(".admin-list-toolbar button[aria-label=\\"Ручная регистрация\\"]"))');
  assert.ok(await evaluate('Boolean(document.querySelector(".admin-customer-list-nav a[aria-current=page][href=\\"/users\\"]"))'));
  assert.ok(await evaluate('Boolean(document.querySelector(".admin-list-creation[hidden] .admin-manual-registration"))'), "Registration is collapsed by default");
  await evaluate(`document.querySelector('.admin-list-toolbar button[aria-label="Ручная регистрация"]').click()`);
  await until('Boolean(document.querySelector(".admin-list-creation:not([hidden]) .mz-command-embedded"))');
  assert.ok(await evaluate(`(() => {
    const list = document.querySelector(".admin-list-layout"), toolbar = list.querySelector(".admin-list-toolbar"), creation = list.querySelector(".admin-list-creation"), results = list.querySelector(".admin-list-results");
    return Boolean(toolbar && creation && results && (toolbar.compareDocumentPosition(creation) & Node.DOCUMENT_POSITION_FOLLOWING) && (creation.compareDocumentPosition(results) & Node.DOCUMENT_POSITION_FOLLOWING) && !list.querySelector(".mz-data-list-header"));
  })()`), "Registration opens between toolbar and results without duplicate heading");
  await fill("email", "fixture-created@example.invalid");
  await submitRoutine("Создать заявку на регистрацию");
  await verifyCommandResult("user.create-saved");
  await until('(() => { const link = document.getElementById("row-id-customer"); if (!link?.checkVisibility()) return false; link.click(); return true; })()');
  await click("Активировать аккаунт вручную");
  await submitRoutine("Активировать аккаунт вручную");
  await verifyCommandResult("user.activate-saved");
  assert.equal(stepUps, beforeRoutine);
  await click("Безопасность");
  await until(text("Email и пароль, Telegram"));
  assert.equal(await evaluate('document.querySelectorAll(".admin-customer-security .mz-card").length'),0,"Customer credential actions no longer create a nested card");
  assert.ok(await evaluate(text("почтовая отправка отключена")));
  await click("Установить новый пароль");
  await fill("password", fixtureReplacement);
  await confirmIdentity(false);
  await verifyCommandResult("user.password.set-saved");
  await click("К списку");
  await until('location.pathname === "/users" && Boolean(document.getElementById("row-id-customer")) && document.querySelector(".mz-command-deck")?.dataset.open === "false" && !document.querySelector("main").closest("[inert]")');
  await menu("Сессии");
  await until(text("Safari · iOS"));
  assert.equal(await evaluate(text("192.0.2.0/24")), false, "Network details are collapsed initially");
  assert.ok(await evaluate(text("Текущий сеанс")));
  assert.ok(await evaluate(`(() => {const dock=document.querySelector(".mz-security-dock");return dock?.dataset.embedded==="true"&&getComputedStyle(dock).borderLeftWidth==="0px"&&!!document.querySelector(".admin-session-history:not([open])")&&!!document.querySelector(".mz-session-detail:not([open])");})()`),"Security dock uses one outer frame; history and details start collapsed");
  assert.ok(await evaluate('document.querySelector(".mz-session-record[data-current] .mz-record-avatar")?.getAttribute("aria-hidden")==="true" && !!document.querySelector(".mz-session-record[data-current] .mz-session-status")'),"Shared session header separates decorative glyph, current context and state");
  await evaluate('document.querySelector(".mz-session-record[data-current] summary").click()');
  await until(text("192.0.2.0/24"));
  assert.deepEqual(await evaluate(`(() => [...document.querySelectorAll(".mz-session-record")].map(card=>({
    labels:[...card.querySelectorAll("dl.mz-record-facts.mz-session-facts > .mz-record-fact > dt")].map(n=>n.textContent),
    current:card.querySelector(".mz-session-current .mz-semantic-status[data-tone=neutral] .mz-semantic-status__label")?.textContent??null,
    network:card.textContent.includes("192.0.2.0/24")
  })))()`),[
    {labels:["Последняя активность","Истекает","Сеть при входе"],current:"Текущий сеанс",network:true},
    {labels:["Последняя активность","Истекает"],current:null,network:false}
  ],"Shared session facts preserve current marker and active-only network disclosure");
  assert.equal(await evaluate(text("Raw fixture UA must not render")), false);
  await evaluate('document.querySelector(".mz-session-record[data-current] .mz-session-body details").open=true');
  await until(text("Срок бездействия до"));
  assert.ok(await evaluate(`(() => {const fact=[...document.querySelectorAll(".mz-session-record[data-current] .mz-session-body details .mz-record-fact")].find(e=>e.querySelector("dt")?.textContent==="Срок бездействия до");const value=fact?.querySelector("dd")?.textContent;return !!value&&value!=="—"&&value!==${JSON.stringify(now)};})()`),"Staff idle expiry uses the shared formatted record instant");
  await evaluate('document.querySelector(".mz-session-record[data-current] .mz-session-body details").open=false');
  assert.equal(await evaluate('document.querySelectorAll(".mz-session-record .mz-session-body > button").length'), 1);
  await fit();
  assert.equal(await evaluate('[...document.querySelectorAll(".mz-security-dock .mz-command-dock-panel:not([hidden]) h2")].filter(h => h.textContent === "Сеансы").length'),0, "No duplicate session heading inside dock");
  // Shared filter controls remain distinct from the action toolbar and use global counts.
  const switchSelector = '.mz-security-dock .mz-action-rail[data-layout="selection"]';
  for (const [index,section,rows] of [[1,"active",1],[2,"history",2],[0,"all",2]]) {
    await evaluate(`document.querySelectorAll(${JSON.stringify(switchSelector+" button")})[${index}].focus();document.querySelectorAll(${JSON.stringify(switchSelector+" button")})[${index}].click()`);
    await until(`new URLSearchParams(location.search).get("section")===${JSON.stringify(section)} && document.querySelectorAll(".mz-session-record").length===${rows}`);
    await until(`(() => {
      const rail=document.querySelector(${JSON.stringify(switchSelector)});
      const buttons=[...rail.querySelectorAll("button")],selected=buttons[${index}];
      return buttons.length===3 && buttons.filter(b=>b.getAttribute("aria-pressed")==="true").length===1 &&
        selected.getAttribute("aria-pressed")==="true" && selected===document.activeElement &&
        buttons.every(b=>{const r=b.getBoundingClientRect();return r.width>=44&&r.height>=44;}) &&
        getComputedStyle(selected).backgroundColor!==getComputedStyle(buttons.find(b=>b!==selected)).backgroundColor &&
        buttons[1].textContent.includes("1") && buttons[2].textContent.includes("1") &&
        document.querySelector(".mz-security-dock .admin-list-toolbar .mz-data-list-count strong")?.textContent===${JSON.stringify(String(rows))};
    })()`);
    await fit();
  }
  await click("Завершить остальные сессии");
  await openSignInMethods();
  const beforePassword = {commands:commandCalls,stepUps};
  assert.ok(await evaluate(`(() => {const d=document.querySelector(".admin-sign-in-methods .command");return d.classList.contains("mz-disclosure--group") && !d.open && !d.hasAttribute("data-danger") && d.querySelector("summary .mz-disclosure-description")?.textContent==="Управление учётными данными";})()`));
  await evaluate('document.querySelector(".admin-sign-in-methods .command > summary").click()');
  await until('document.querySelector(".admin-self-password [name=newPassword]")?.checkVisibility()');
  await fill("newPassword",fixtureReplacement); await fill("confirmation",fixtureReplacement);
  await click("Проверить изменения");
  await until('Boolean(document.querySelector("dialog[open].admin-self-password-confirm [name=password]"))');
  assert.ok(await evaluate(`(() => {
    const d=document.querySelector("dialog[open].admin-self-password-confirm"),b=d.querySelector("button[type=submit]");
    const style=getComputedStyle(b);
    const probe=document.createElement("span");probe.style.color="var(--mz-text)";probe.style.backgroundColor="var(--mz-surface)";d.append(probe);
    const neutral=getComputedStyle(probe), color=neutral.color, background=neutral.backgroundColor;probe.remove();
    return d.classList.contains("mz-confirmation--critical") && b.classList.contains("mz-button--danger") && b.classList.contains("mz-action-contour") &&
      style.color===color && style.backgroundColor===background &&
      b.getBoundingClientRect().height>=44 && d.innerText.includes("Потребуется повторный вход") &&
      !d.textContent.includes(${JSON.stringify(fixtureReplacement)}) && !!d.querySelector('[name=code]') &&
      [...document.querySelectorAll(".mz-security-dock .mz-command-dock-trigger")].every(x=>x.disabled);
  })()`));
  await click("Отмена");
  await until('!document.querySelector("dialog[open].admin-self-password-confirm") && !document.querySelector(".mz-security-dock .mz-command-dock-trigger").disabled');
  assert.deepEqual({commands:commandCalls,stepUps},beforePassword,"Opening and cancelling password review must not authorize or execute");
  await evaluate('document.querySelector(".admin-sign-in-methods .command > summary").click()');
  await until('!document.querySelector(".admin-sign-in-methods .command").open && !document.querySelector(".admin-self-password [name=newPassword]").value');
  await evaluate('document.querySelector(".mz-security-dock .mz-command-dock-trigger:has(svg[data-kind$=fa])").click()');
  await until(text("Политика: Обязательна"));
  await until('document.querySelector(".admin-security-state .mz-semantic-status[data-tone=success] .mz-semantic-status__label")?.textContent === "Подключён"');
  assert.equal(await evaluate('document.querySelectorAll(".mz-security-dock .mz-command-dock-panel:not([hidden])").length'),1);
  await openStaffKeys();
  await until(text("Ключ сотрудника"));
  assert.equal(await evaluate('document.querySelector(".admin-passkey-panel .mz-data-list-count").textContent'),"1 ключ");
  await until(`document.querySelector('.mz-security-dock .mz-command-dock-trigger[aria-label^="Способы входа"]').getAttribute("aria-label").includes("1 ключ") && document.querySelector(".admin-sign-in-keys .mz-disclosure-description").textContent.includes("1 ключ")`);
  await until(`(() => { const rail = document.querySelector('.admin-passkey-panel [aria-label="Управление ключами доступа"]'); const row = document.querySelector('.admin-passkey-record'); return rail?.dataset.appearance === 'unified' && rail.querySelectorAll('button').length === 2 && !!row?.querySelector('.mz-record-card[data-density=compact] svg[data-kind=passkey]') && row.querySelectorAll('.mz-record-fact').length === 2; })()`);
  assert.ok(await evaluate(`[...document.querySelectorAll('.admin-passkey-panel .mz-action-rail button')].every(b => { const r = b.getBoundingClientRect(); return r.width >= 44 && r.height >= 44; })`), "Passkey list and per-key capsules retain 44px targets");
  const beforeKeyRefresh = staffKeyReads;
  await until(`(() => { const b = document.querySelector('.admin-passkey-panel button[aria-label="Обновить ключи доступа"]'); if (!b || b.disabled) return false; b.click(); return true; })()`);
  for(let i=0;i<100 && staffKeyReads===beforeKeyRefresh;i++) await delay(50);
  assert.ok(staffKeyReads>beforeKeyRefresh,"Passkey toolbar issues a real read");
  await evaluate(`document.querySelector('.admin-passkey-record button[aria-label="Переименовать"]').click()`);
  await until('Boolean(document.querySelector("dialog[open] input[name=label]")?.value === "Ключ сотрудника" && !document.querySelector("dialog[open] input[name=password]"))');
  await evaluate('document.querySelector("dialog[open]").dispatchEvent(new Event("cancel", {cancelable:true}))');
  await until('!document.querySelector("dialog[open]")');
  await evaluate(`document.querySelector('.admin-passkey-record button[aria-label="Отозвать"]').click()`);
  await until('Boolean(document.querySelector("dialog[open] input[name=password]") && document.querySelector("dialog[open] input[name=code]"))');
  assert.ok(await evaluate(`(() => { const b=document.querySelector("dialog[open] button[type=submit].mz-button--danger"); return !!b?.classList.contains("mz-action-contour") && !!b.querySelector("svg") && b.getBoundingClientRect().height>=44; })()`),"Passkey revocation inherits semantic Contour");
  await evaluate('document.querySelector("dialog[open]").dispatchEvent(new Event("cancel", {cancelable:true}))');
  await until('!document.querySelector("dialog[open]")');
  await evaluate(`document.querySelector('.admin-passkey-panel button[aria-label="Добавить ключ"]').click()`);
  await until('Boolean(document.querySelector("dialog[open] input[name=password]") && document.querySelector("dialog[open] input[name=code]"))');
  await evaluate('document.querySelector("dialog[open]").dispatchEvent(new Event("cancel", {cancelable:true}))');
  await until('!document.querySelector("dialog[open]")');
  assert.deepEqual(visitedStaffOperations, ["staff.create", "staff.role", "user.create", "user.activate", "user.password.set", "revoke-others"]);
  await menu("Аудитории");
  await until(text("Сохранённые сегменты"));
  // Positive control: the earlier Portal fixture legitimately granted subscription adjustment.
  await until('Boolean(document.querySelector("select option[value=COMPENSATE]"))');
  await evaluate(`(() => {const s=[...document.querySelectorAll('select')].find(e=>[...e.options].some(o=>o.value==='COMPENSATE'));Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set.call(s,'COMPENSATE');s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await click("Предпросмотр начисления дней");
  await until('Boolean(document.querySelector("input[name=days]")?.checkVisibility())');
  for(const width of [320,390,768,1280]){
    await send("Emulation.setDeviceMetricsOverride",{width,height:800,deviceScaleFactor:1,mobile:width<820});
    await fit();
    assert.ok(await precisionCentered("days","дн."),"Centered native days at "+width);
  }
  await send("Emulation.setDeviceMetricsOverride",{width:360,height:800,deviceScaleFactor:1,mobile:true});
  assert.equal(await evaluate(text("Предпросмотр сообщения")), false);
  // Restore the original restricted audience principal and reload, so the cached /me
  // cannot accidentally carry the Portal permission into the negative authorization test.
  subscriptionAdjustmentGranted = false;
  await send("Page.navigate", { url: origin + "/segments" });
  await until(text("Сохранённые сегменты"));
  await until('Boolean(document.querySelector("select option[value=NOTICE]"))');
  assert.equal(await evaluate('Boolean(document.querySelector("select option[value=COMPENSATE]"))'), false);
  assert.equal(await evaluate(text("Начислить дни")), false);
  assert.equal(await evaluate(text("Предпросмотр сообщения")), false);
  // FE-01 real bundled form: native submit, actual receipt, stable outer geometry,
  // verified state only for the same draft, and a user edit re-arms the action.
  const segmentButton = 'document.querySelector(\'section[aria-label="Сохранить сегмент"] button[type="submit"]\')';
  const segmentToggle = 'document.querySelector(\'.admin-audience-selection button[aria-label="Сохранить сегмент"][aria-expanded]\')';
  await until(`(()=>{const b=${segmentToggle};if(!b?.checkVisibility())return false;if(b.getAttribute("aria-expanded")==="false")b.click();return true;})()`);
  await until(`Boolean((${segmentButton})?.checkVisibility())`);
  const editSegment = value => evaluate(`(()=>{const e=(${segmentButton}).form.elements.namedItem("name");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event("input",{bubbles:true}));return true;})()`);
  const segmentGeometry = () => evaluate(`(()=>{const b=${segmentButton},s=b.querySelector(".mz-living-action-surface"),r=b.getBoundingClientRect();return {width:r.width,height:r.height,surface:s.getBoundingClientRect().width,radius:getComputedStyle(s).borderTopLeftRadius,surfaceHeight:s.getBoundingClientRect().height,phase:b.dataset.executionPhase,busy:b.getAttribute("aria-busy"),disabled:b.disabled,label:b.getAttribute("aria-label")};})()`);
  await editSegment("FE-01 first");
  assert.equal(await evaluate(`(()=>{const b=${segmentButton};window.__fe01Button=b;window.__fe01Form=b.form;return b.form.checkValidity();})()`),true,"Pilot form is valid before submit");
  const segmentIdentity = () => evaluate(`(()=>{const b=${segmentButton};return Boolean(b&&b===window.__fe01Button&&b.form===window.__fe01Form);})()`);
  const readySegment = await segmentGeometry();
  assert.equal(readySegment.phase,"ready");
  assert.equal(readySegment.radius,"999px");
  assert.ok(readySegment.width>=44&&readySegment.height>=48&&Math.abs(readySegment.surface-readySegment.width)<=1);
  let releaseSegmentSave;
  segmentSaveGate = new Promise(resolve=>{releaseSegmentSave=resolve;});
  try {
    await submitRoutine("Сохранить сегмент");
    try {
      await until(`(()=>{const b=${segmentButton},s=b?.querySelector(".mz-living-action-surface");return Boolean(b?.dataset.executionPhase==="working"&&s&&!s.getAnimations().some(a=>a.playState==="running"||a.pending));})()`);
    } catch (error) {
      const evidence=await evaluate(`(()=>{const section=document.querySelector('section[aria-label="Сохранить сегмент"]');return {form:!!section?.querySelector("form"),buttons:[...section?.querySelectorAll("button")??[]].map(b=>({type:b.type,phase:b.dataset.executionPhase,disabled:b.disabled,label:b.getAttribute("aria-label")})),recovery:!!section?.querySelector(".mz-actions")};})()`);
      throw new Error("FE-01 pending form missing: "+JSON.stringify({calls:segmentCreateCalls,...evidence}),{cause:error});
    }
    assert.equal(await segmentIdentity(),true,"Initial pending request must preserve original form and button DOM identity");
    assert.equal(await evaluate(`(()=>{const b=${segmentButton};return b.form.elements.namedItem("name").value;})()`),"FE-01 first");
    assert.equal(await evaluate(`(()=>{(${segmentButton}).form.requestSubmit();return true;})()`),true);
    const pendingSegment = await segmentGeometry();
    assert.deepEqual([pendingSegment.width,pendingSegment.height],[readySegment.width,readySegment.height]);
    assert.ok(pendingSegment.disabled&&pendingSegment.busy==="true"&&Math.abs(pendingSegment.surface-54)<=1&&Math.abs(pendingSegment.surfaceHeight-54)<=1);
    await contextualShot("living-action-working","section[aria-label='Сохранить сегмент']");
  } finally { releaseSegmentSave(); }
  await until(`(${segmentButton})?.dataset.executionPhase==="verified"`);
  assert.equal(await segmentIdentity(),true,"Verified completion must preserve original form and button");
  await until(`Math.abs((${segmentButton}).querySelector(".mz-living-action-surface").getBoundingClientRect().width-54)<=1`);
  const savedSegment = await segmentGeometry();
  await contextualShot("living-action-verified","section[aria-label='Сохранить сегмент']");
  assert.deepEqual([savedSegment.width,savedSegment.height],[readySegment.width,readySegment.height]);
  assert.ok(savedSegment.disabled&&savedSegment.busy===null&&savedSegment.label==="Сохранено");
  assert.equal(segmentCreateCalls,1);
  await editSegment("FE-01 second");
  await until(`(${segmentButton})?.dataset.executionPhase==="ready"&&! (${segmentButton}).disabled`);
  segmentSaveGate = new Promise(resolve=>{releaseSegmentSave=resolve;});
  try {
    await submitRoutine("Сохранить сегмент");
    await until(`(${segmentButton})?.dataset.executionPhase==="working"`);
    assert.equal(await segmentIdentity(),true,"Second initial request retains editable draft");
    await editSegment("FE-01 edited in flight");
  } finally { releaseSegmentSave(); }
  await until(`(${segmentButton})?.dataset.executionPhase==="ready"&&! (${segmentButton}).disabled`);
  assert.equal(await segmentIdentity(),true);
  assert.equal(await evaluate(`(${segmentButton}).form.elements.namedItem("name").value`),"FE-01 edited in flight");
  assert.equal(segmentCreateCalls,2,"Edit during request must not paint the new draft as saved");
  await until(`(()=>{const b=${segmentToggle};if(!b||b.disabled)return false;if(b.getAttribute("aria-expanded")==="true")b.click();return true;})()`);
  await evaluate(`(() => {
    const select = [...document.querySelectorAll("select")].find(node => [...node.options].some(option => option.value === "NOTICE"));
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "NOTICE");
    select.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  await click("Предпросмотр сообщения");
  await fill("kind", "MARKETING");
  await fill("title", "Fixture notice");
  await fill("body", "Fixture message");
  const beforeAudience = stepUps;
  await submitRoutine("Предпросмотр сообщения");
  await until(text("Проверка получателей"));
  await until(text(customer.id));
  assert.equal(audiencePreviewCalls, 1);
  assert.equal(audienceApplyCalls, 0);
  assert.equal(stepUps, beforeAudience);
  assert.ok(await evaluate(text("Маркетинговое уведомление · только с согласием")));
  const exportRegion='[aria-label="Экспорт аудитории"]';
  await click("Подготовить CSV");
  await until(`Boolean(document.querySelector(${JSON.stringify(exportRegion+" [role=alert]")})?.textContent.includes("Действие недоступно"))`);
  assert.equal(audienceExportReads,1);
  assert.equal(await evaluate(`Boolean(document.querySelector(${JSON.stringify(exportRegion+" a[download]")}))`),false);
  audienceExportStatus=200;
  await click("Подготовить CSV");
  await until(`Boolean(document.querySelector(${JSON.stringify(exportRegion+" a[download]")}))`);
  assert.equal(audienceExportReads,2);
  const csvLink=await evaluate(`(()=>{const a=document.querySelector(${JSON.stringify(exportRegion+" a[download]")});return {href:a.href,name:a.download};})()`);
  assert.equal(csvLink.name,"audience.csv");
  assert.ok(csvLink.href.startsWith("blob:"));
  // Exercise the actual native download; fetching a blob URL is not equivalent
  // and can be rejected by the production document's connect-src policy.
  const csvDirectory=join(profile,"cx03a-download");
  await mkdir(csvDirectory,{recursive:true});
  const csvFile=join(csvDirectory,"audience.csv");
  await send("Browser.setDownloadBehavior",{behavior:"allow",downloadPath:csvDirectory});
  try {
    await click("Скачать CSV");
    let downloaded;
    for(let i=0;i<200;i++){
      downloaded=await readFile(csvFile).catch(error=>{if(error.code==="ENOENT")return undefined;throw error;});
      if(downloaded?.equals(Buffer.from(audienceExportFixture,"utf8")))break;
      await delay(50);
    }
    assert.ok(downloaded,"Chromium must create the actual audience.csv download");
    assert.deepEqual(downloaded,Buffer.from(audienceExportFixture,"utf8"),"Downloaded file contains the exact server CSV bytes");
  } finally {
    await send("Browser.setDownloadBehavior",{behavior:"default"});
    await rm(csvDirectory,{recursive:true,force:true});
  }
  assert.equal(audienceExportReads,2,"Native save does not reissue the audited export request");
  assert.equal(audienceApplyCalls,0);
  assert.equal(stepUps,beforeAudience);
  await fit();
  console.log("CX-03A audience export actual 403, verified CSV bytes and no implicit commands");
  await click("Отправить уведомление");
  await fill("reason", "Проверка рассылки на стенде");
  await click("Проверить изменения");
  await until(text("Свежий код TOTP"));
  await fill("password", fixtureSignInPassword);
  await fill("code", "123456");
  await click("Подтвердить и выполнить");
  await until('document.querySelector("td[data-column=status] .mz-semantic-status[data-tone=neutral] .mz-semantic-status__label")?.textContent === "Нет согласия"');
  assert.equal(audienceApplyCalls, 1);
  assert.equal(stepUps, beforeAudience + 1);
  await until('Boolean(document.querySelector("select option[value=campaign-fixture]"))');
  await evaluate(`(() => { const select = document.querySelector("select:has(option[value=campaign-fixture])"); select.value="campaign-fixture"; select.dispatchEvent(new Event("change",{bubbles:true})); })()`);
  await until(`(() => { const progress = document.querySelector(".mz-processing-progress progress"); return !!progress && progress.value === 128 && progress.max === 150; })()`);
  const beforeCampaignRefresh = campaignFetches;
  await evaluate('document.querySelector("button[aria-label=\\\"Обновить результаты рассылки\\\"]").click()');
  for(let i=0;i<100 && campaignFetches===beforeCampaignRefresh;i++) await delay(50);
  assert.ok(campaignFetches>beforeCampaignRefresh, "Campaign toolbar refresh uses the actual read endpoint");
  await until('Boolean(document.querySelector("button[aria-label=Далее]:not(:disabled)"))');
  const beforeCampaignNext = campaignCursorFetches;
  await evaluate('document.querySelector("button[aria-label=Далее]").click()');
  await until(`(() => { const rail = document.querySelector('[aria-label="Управление результатами рассылки"]'); return !!rail?.querySelector('button[aria-label="К началу списка"]:not(:disabled)') && !rail.querySelector('button[aria-label="Далее"]'); })()`);
  assert.ok(campaignCursorFetches > beforeCampaignNext, "Campaign next page loads the actual cursor endpoint");
  const beforeCampaignFirst = campaignFirstFetches;
  await evaluate(`document.querySelector('[aria-label="Управление результатами рассылки"] button[aria-label="К началу списка"]').click()`);
  await until(`(() => { const rail = document.querySelector('[aria-label="Управление результатами рассылки"]'); return !!rail?.querySelector('button[aria-label="Далее"]:not(:disabled)') && !rail.querySelector('button[aria-label="К началу списка"]'); })()`);
  for(let i=0;i<100 && campaignFirstFetches===beforeCampaignFirst;i++) await delay(50);
  assert.ok(campaignFirstFetches > beforeCampaignFirst, "Campaign first page performs a real read");
  await fit();
  await send("Emulation.setTimezoneOverride", { timezoneId: "Asia/Irkutsk" });
  await menu("Финансы");
  await until(text("Финансовые операции"));
  await until('document.querySelectorAll("td[data-column=amountMinor] .admin-money").length === 2');
  assert.ok(await evaluate(`(() => {
    const record=document.querySelector("td[data-column=providerTime]");
    const expected=new Intl.DateTimeFormat("ru-RU",{dateStyle:"medium",timeStyle:"medium",timeZone:"Asia/Irkutsk"}).format(new Date(${JSON.stringify(now)}));
    const contexts=[...document.querySelectorAll(".admin-time-context")];
    return record?.textContent===expected && contexts.length>0 && contexts.every(node=>node.textContent.includes("Asia/Irkutsk · UTC+08:00")) && Intl.DateTimeFormat().resolvedOptions().timeZone==="Asia/Irkutsk";
  })()`), "Finance records use clean local time and the shell identifies the effective timezone");
  await send("Emulation.setTimezoneOverride", { timezoneId: "" });
  assert.deepEqual(await evaluate('[...document.querySelectorAll("td[data-column=amountMinor] .admin-money")].map(node => node.textContent.replace(/\\s/g, " "))'), ["270,00 RUB", "270,00 USD"]);
  for (const width of [320,360,390,768]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: true });
    await fit();
    assert.ok(await evaluate(`(() => {const host=document.querySelector('.admin-list-results .admin-compact-records'), rows=[...host.querySelectorAll('tbody tr')]; return rows.length===2 && rows.every(row=>{const r=row.getBoundingClientRect();return r.width>0&&r.left>=-1&&r.right<=innerWidth+1&&getComputedStyle(row).borderLeftWidth==='1px'&&getComputedStyle(row).borderTopLeftRadius!=='0px';}) && rows[1].getBoundingClientRect().top>rows[0].getBoundingClientRect().bottom;})()`), "Finance movements have distinct shared record frames at "+width);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  assert.ok(await evaluate('[...document.querySelectorAll("td[data-column=amountMinor]")].every(td=>td.dataset.numeric==="true" && getComputedStyle(td).fontVariantNumeric.includes("tabular-nums"))'), "Financial values use consistent tabular figures");
  await until('Boolean(document.querySelector("td[data-column=allocation] details.admin-allocation-details"))');
  assert.ok(await evaluate(text("Нет распределения")));
  assert.equal(await evaluate('document.querySelector(".admin-allocation-details").open'), false);
  assert.equal(await evaluate('document.querySelector(".admin-allocation-details > summary").textContent.trim()'),"Распределение по заказу");
  await click("Распределение по заказу");
  await until('document.querySelector(".admin-allocation-details").open');
  assert.ok(await evaluate('document.querySelector(".admin-allocation-details").innerText.includes("allocation-001") && document.querySelector(".admin-allocation-details").innerText.includes("order-1")'));
  await fit();
  await click("Распределение по заказу");
  await click("Попытки оплаты");
  await until(text(paymentAttempt.id));
  assert.ok(await evaluate('Boolean(document.querySelector("td[data-column=amount] .admin-money"))'));
  await fit();
  await send("Page.navigate", { url: origin + "/orders/order-1/finance?kind=attempts" });
  await until(text(paymentAttempt.id));
  assert.ok(await evaluate('Boolean(document.querySelector("td[data-column=status]"))'));
  assert.equal(await evaluate('Boolean(document.querySelector("td[data-column=amountMinor]"))'), false);
  assert.ok(await evaluate('Boolean(document.querySelector(".admin-list-results .admin-compact-records td[data-column=status] .mz-semantic-status"))'));
  await evaluate(`document.querySelector('.admin-list-toolbar button[aria-label="Все поля"]').click()`);
  await until('document.querySelector(".admin-compact-records td[data-column=provider]").checkVisibility()');
  assert.ok(await evaluate('document.querySelector(".admin-compact-records td[data-column=currency]").checkVisibility()'));
  await fit();
  await evaluate(`document.querySelector('.admin-list-toolbar button[aria-label="Краткий вид"]').click()`);
  await until('!document.querySelector(".admin-compact-records td[data-column=provider]").checkVisibility()');
  console.log("MZT Finance Records: currency separation, compact geometry, allocation disclosure and nested attempt density passed");
  await menu("Поддержка");
  await until(text(ticket.subject));
  const compactTicket = ".admin-ticket-compact-list .admin-ticket-record-link";
  await until(`document.querySelector(${JSON.stringify(compactTicket)})?.checkVisibility()`);
  for (const width of [320, 360, 390, 768]) {
    await send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: true });
    await fit();
    assert.ok(await evaluate(`(() => {
      const link=document.querySelector(${JSON.stringify(compactTicket)}), card=link?.querySelector(".mz-record-card");
      const identity=card?.querySelector(".admin-ticket-customer"), name=identity?.querySelector("strong"), mail=identity?.querySelector(".mz-record-secondary");
      const ref=card?.querySelector(".mz-record-id"), status=card?.querySelector(".mz-record-status"), unread=card?.querySelector(".admin-ticket-unread");
      if(!card||!name||!mail||!ref||!status||!unread)return false;
      const r=card.getBoundingClientRect(), a=identity.querySelector(".mz-record-avatar").getBoundingClientRect(), n=name.getBoundingClientRect(), m=mail.getBoundingClientRect();
      return link.checkVisibility() && !document.querySelector(".admin-ticket-table > .mz-table-scroll").checkVisibility()
        && name.textContent==="Roman" && mail.textContent===${JSON.stringify(customer.email)}
        && m.top>=n.bottom-1 && a.width===32 && a.height===32 && m.right<=r.right+1
        && getComputedStyle(mail).textOverflow==="ellipsis" && getComputedStyle(mail).whiteSpace==="nowrap"
        && ref.getBoundingClientRect().left < status.getBoundingClientRect().left && unread.textContent==="2"
        && unread.getBoundingClientRect().width<=36 && r.height>=44 && r.height<=220
        && r.left>=-1 && r.right<=innerWidth+1
        && Math.abs(r.width-link.closest("li").getBoundingClientRect().width)<=1
        && Math.abs(r.width-link.closest(".mz-record-list").getBoundingClientRect().width)<=1;
    })()`), "Compact ticket fills record list and uses shared record, two-line identity and restrained geometry at "+width);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await evaluate('document.querySelector("button[aria-label=\\\"Все поля\\\"]").click()');
  await until('document.querySelector(".admin-ticket-table > .mz-table-scroll").checkVisibility()');
  assert.ok(await evaluate('document.querySelector(".admin-ticket-table td[data-column=assignee]").checkVisibility() && document.querySelector(".admin-ticket-table td[data-column=assignee]").textContent.includes("team-operator") && document.querySelector(".admin-ticket-table td[data-column=category]").checkVisibility() && !document.querySelector(".admin-ticket-compact-list").checkVisibility()'), "Full mode retains actual assignee, category and desktop columns");
  await evaluate('document.querySelector("button[aria-label=\\\"Краткий вид\\\"]").click()');
  await until(`document.querySelector(${JSON.stringify(compactTicket)})?.checkVisibility()`);
  await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await until('document.querySelector(".admin-ticket-table > .mz-table-scroll").checkVisibility()');
  assert.ok(await evaluate('document.querySelector(".admin-ticket-table td[data-column=customer] .mz-record-identity-body strong").textContent==="Roman" && !document.querySelector(".admin-ticket-compact-list").checkVisibility()'));
  await clickTicket();
  await until('document.querySelector(".admin-support-list .admin-ticket-record-link[aria-current=page]")?.checkVisibility()');
  assert.ok(await evaluate('document.querySelector(".admin-support-list .admin-ticket-record-link[aria-current=page] .mz-record-identity-body strong").textContent==="Roman" && Boolean(document.querySelector(".admin-support-list .mz-record-card[data-density=compact]"))'), "Nested support queue shares compact record and selected identity");
  await fit();
  await click("К обращениям");
  await until('location.pathname==="/support" && document.activeElement?.id==="row-case-1"');
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  await until(`document.querySelector(${JSON.stringify(compactTicket)})?.checkVisibility()`);
  await clickTicket();
  await until('Boolean(document.querySelector(".admin-support-composer textarea[name=publicReply]")?.checkVisibility())');
  await click("К обращениям");
  await until('location.pathname==="/support" && document.activeElement?.id==="compact-row-case-1"');
  await clickTicket();
  await until('Boolean(document.querySelector(".admin-support-composer textarea[name=publicReply]")?.checkVisibility())');
  console.log("MZT Ticket Records: shared compact queue, two-line authorized identity, 320/360/390/768 widths, full fields, desktop rail and both return-focus modes passed");
  assert.ok(await evaluate('(() => { const h = document.querySelector(".admin-support-summary"); return h.querySelector(".admin-support-client").innerText.includes("Клиент") && h.querySelector(".admin-support-client-identity strong").textContent === "p•••@example.invalid" && h.querySelector(".admin-support-avatar").textContent === "P" && h.querySelector(".admin-support-profile").getAttribute("href") === "/users/id-customer"; })()'), "Client identity, avatar and profile link remain available");
  assert.ok(await evaluate(`(() => {
    const chip = [...document.querySelectorAll(".admin-support-primary .admin-support-chip")].find(node => node.querySelector("dt")?.textContent === "Приоритет");
    const state = chip?.querySelector(".mz-semantic-status[data-tone=attention][data-known=true]");
    const svg = state?.querySelector("svg.mz-semantic-status__symbol");
    return state?.querySelector(".mz-semantic-status__label")?.textContent === "Высокий" &&
      svg?.checkVisibility() && svg.querySelector("path")?.getAttribute("d") === "M4 19v-4M9.3 19v-8M14.7 19V7M20 19v-.2";
  })()`), "HIGH priority retains its label, attention tone and exact semantic SVG");
  assert.ok(await evaluate('(() => { const h = document.querySelector(".admin-support-summary"); return !document.querySelector(".mz-support-header") && document.querySelector("main h1").textContent === "Уточнение по выдаче доступа" && h.querySelector(".admin-support-reference").textContent.includes("case-1") && h.querySelector(".admin-support-primary").innerText.includes("Выдача доступа") && h.querySelector(".admin-support-summary-top .mz-semantic-status[data-tone=waiting][data-known=true] .mz-semantic-status__label")?.textContent === "Ждёт поддержки" && Boolean(h.querySelector(".admin-support-summary-top .mz-semantic-status svg")) && getComputedStyle(h.querySelector(".admin-support-summary-top .mz-semantic-status")).color === "rgb(145, 199, 193)" && Boolean(h.querySelector("button[aria-label^=Копировать]")); })()'), "Admin PP-04 retains ticket subject, number, category, status and copy action");
  assert.equal(await evaluate('document.querySelector(".admin-support-details").open'), false);
  await click("Сведения и действия");
  await until('document.querySelector(".admin-support-details").open');
  assert.ok(await evaluate('document.querySelector(".admin-support-details").innerText.includes("Ответственный") && document.querySelector(".admin-support-details").innerText.includes("team-operator") && Boolean(document.querySelector(".admin-support-details a[href=\\"/orders/order-1\\"]"))'));
  await until('(() => { const d = document.querySelector(".admin-support-details"); const s = d.innerText; return ["Обновлено","Создано","ID обращения","ID пользователя","case-1","id-customer","Email · p•••@example.invalid","Google подключён"].every(v => s.includes(v)) && d.querySelectorAll("summary").length === 1; })()');
  await click("Сведения и действия");
  await until('document.querySelectorAll(".mz-command-dock-trigger").length === 4');
  assert.ok(await evaluate('Boolean(document.querySelector(".mz-command-dock[data-appearance=rail] .mz-command-dock-rail")) && !document.querySelector(".mz-command-portal-list")'));
  assert.equal(await evaluate('document.querySelectorAll(".mz-command-dock-panel:not([hidden])").length'), 0);
  await evaluate('document.querySelector(".mz-command-dock-trigger[aria-label^=Приоритет]").click()');
  await until('Boolean(document.querySelector(".mz-command-dock-panel:not([hidden]) input[name=priority][value=HIGH]:checked"))');
  await evaluate('document.querySelector(".mz-command-dock-trigger[aria-label^=Статус]").click()');
  await until('document.querySelectorAll(".mz-command-dock-panel:not([hidden])").length === 1 && Boolean(document.querySelector(".mz-command-dock-panel:not([hidden]) input[name=status]"))');
  await evaluate('document.querySelector(".mz-command-dock-panel:not([hidden]) input[name=status][value=IN_PROGRESS]").click()');
  await click("Изменить статус");
  await verifyCommandResult("support.action-saved");
  await until('document.querySelector(".mz-command-dock-trigger[aria-label^=Статус]").getAttribute("aria-label").includes("В работе")');
  await evaluate('document.querySelector(".mz-command-dock-trigger[aria-label=История]").click()');
  await until(text("Изменений статуса пока нет."));
  assert.equal(await evaluate(`document.querySelectorAll('.mz-action-rail[aria-label="Навигация по истории"],.mz-action-rail[aria-label="Навигация по переписке"]').length`),0,"No empty support pagination rails");
  await evaluate('document.querySelector(".mz-command-dock-panel:not([hidden]) button[aria-label=Свернуть]").click()');
  await until('document.querySelectorAll(".mz-command-dock-panel:not([hidden])").length === 0');
  assert.ok(await evaluate('document.activeElement.matches(".mz-command-dock-trigger[aria-label=История]")'));
  await fillReply("Ответ оператора с правом управления");
  await click("Ответить");
  await verifyCommandResult("support.reply-saved");
  await fit();
  await menu("Выйти");
  holdDashboard = true;
  await login("support@example.invalid");
  await until('Boolean(document.querySelector("[data-load-layout=metrics]"))');
  assert.ok(await evaluate('document.querySelectorAll("[data-load-layout=metrics] .mz-load-metric").length === 3 && !document.querySelector("[data-load-layout=metrics]").textContent.includes("Движения по валюте")'), "Support metric skeleton does not expose finance label");
  holdDashboard = false;
  await until('!document.querySelector("[data-load-layout=metrics]")');
  await until(text("Открытые обращения"));
  assert.equal(await evaluate(text("Движения по валюте")), false);
  assert.equal(await evaluate('Boolean(document.querySelector(".admin-density-conversion, .admin-density-operations a[href=\'/payments/attempts?stuck=true\']"))'), false);

  assert.equal(await evaluate("Boolean(document.querySelector('nav a[href=\"/staff\"]'))"), false);
  await menu("Пользователи");
  await until(text(customer.email));
  assert.equal(await evaluate(text("Создать заявку на регистрацию")), false);
  assert.equal(await evaluate('Boolean(document.querySelector(".admin-list-toolbar button[aria-label=\\"Ручная регистрация\\"]"))'), false);
  await send("Page.navigate", { url: origin + "/payments" });
  await until(text("Раздел закрыт"));
  await until('Boolean(document.querySelector(".mz-empty[data-empty-kind=restricted] .mz-empty-art"))');
  assert.ok(await evaluate('Boolean(document.querySelector(".mz-empty[data-empty-kind=restricted] h2")?.textContent === "Недостаточно прав" && !document.querySelector(".mz-empty[data-empty-kind=restricted] svg [stroke-dasharray]") && document.querySelector(".mz-empty[data-empty-kind=restricted] a[href=\\\"/\\\"]"))'), "Restricted state preserves explicit denial, solid shield and existing return action");
  await menu("Поддержка");
  await until(text(ticket.subject));
  await clickTicket();
  await until(text(html));
  assert.equal(await evaluate("Boolean(window.adminUnsafe || document.querySelector('.mz-conversation img'))"), false);
  assert.ok(await evaluate('Boolean(document.querySelector(".mz-conversation > [data-direction=incoming] .mz-message-text"))'));
  assert.equal(await evaluate(text("Ответить или изменить статус")), false);
  assert.ok(await evaluate('Boolean(document.querySelector(".admin-support-composer .mz-composer-send"))'));
  assert.equal(await evaluate(text("Назначить ответственного")), false);
  assert.equal(await evaluate('document.querySelectorAll(".mz-command-dock-trigger").length'), 1);
  const beforeReply = stepUps;
  await until('Boolean(document.querySelector(".admin-support-composer textarea[name=publicReply]")?.checkVisibility())');
  assert.equal(await evaluate(text("Изменить статус")), false);
  assert.ok(await evaluate('document.querySelector(".admin-support-composer .mz-composer-send").disabled'));
  assert.ok(await evaluate('getComputedStyle(document.querySelector(".mz-conversation[data-scroll]")).overflowY === "auto"'));
  await evaluate('document.querySelector(".mz-composer-input").focus()');
  await until('getComputedStyle(document.querySelector(".mz-message-composer")).backgroundColor === "rgb(42, 33, 56)"');
  assert.ok(await evaluate('(() => { const field = document.querySelector(".mz-composer-input"), wrapper = field.closest(".mz-message-composer"); return getComputedStyle(field).outlineStyle === "none" && getComputedStyle(field).boxShadow === "none" && getComputedStyle(wrapper).boxShadow !== "none"; })()'), "Quiet Focus belongs to the composer surface, not its textarea");
  await verifyComposerMotion({ evaluate, until });
  const beforeTemplateCommands=commandCalls;
  await fillReply("Черновик");
  await click("Приветствие");
  await until('document.querySelector(".admin-support-composer textarea[name=publicReply]")?.value==="Черновик Здравствуйте! Спасибо, что написали."');
  assert.equal(commandCalls,beforeTemplateCommands,"Template insertion is not a support command");
  await contextualShot("quick-replies",".admin-support-composer");
  await fillReply("Проверка ответа через рабочую форму");
  await until('Boolean(document.querySelector(".mz-message-composer[data-expanded]"))');
  await click("Ответить");
  await verifyCommandResult("support.reply-saved");
  await until('document.querySelector(".admin-support-composer textarea[name=publicReply]")?.value === ""');
  assert.equal(stepUps, beforeReply);
  await fit();
  assert.ok(requests.every(value => value.startsWith(origin) || value.startsWith("data:")));
  await menu("Выйти");
  await until(text("Вход"));
  await fill("username", "initial-owner");
  await fill("password", fixtureSignInPassword);
  await click("Продолжить");
  await until(text("Задайте новый пароль"));
  assert.equal(await evaluate(text("Админ-панель MZT")), false);
  await fill("password", fixtureReplacement);
  await fill("confirm", fixtureReplacement);
  await click("Сменить пароль");
  await until(text("Админ-панель MZT"));
  await send("Emulation.setDeviceMetricsOverride", { width: 320, height: 780, deviceScaleFactor: 1, mobile: true });
  const bell = `document.querySelector('button[aria-label^="Уведомления"]')`;
  await until(`Boolean(${bell}?.getAttribute("aria-label").endsWith("105"))`);
  await evaluate(bell + ".focus()");
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: " ", code: "Space", text: " ", windowsVirtualKeyCode: 32 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: " ", code: "Space", windowsVirtualKeyCode: 32 });
  await until(text("Новое обращение"));
  assert.ok(await evaluate('document.querySelector(".admin-notification-badge").textContent === "99+" && getComputedStyle(document.querySelector(".admin-notification-badge")).animationName === "mz-count-enter"'));
  assert.ok(await evaluate('getComputedStyle(document.querySelector(".admin-notification-panel")).animationName === "mz-notification-panel-in" && getComputedStyle(document.querySelector(".mz-notification-row")).animationName === "mz-content-reveal"'));
  assert.ok(await evaluate(`(() => {
    const node = document.querySelector(".admin-notification-panel");
    // Inspect the actual stylesheet, not a potentially already-finished animation.
    const frames = [...document.styleSheets].flatMap(sheet => [...sheet.cssRules])
      .find(rule => rule instanceof CSSKeyframesRule && rule.name === "mz-notification-panel-in");
    return !!frames && [...frames.cssRules].every(frame =>
      ["transform", "translate", "scale"].every(property => !frame.style.getPropertyValue(property))) &&
      getComputedStyle(node).transform === "none";
  })()`), "Notification entrance keeps the modal hit area and placement stable");
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  assert.ok(await evaluate('getComputedStyle(document.querySelector(".admin-notification-panel")).animationName === "none" && getComputedStyle(document.querySelector(".mz-notification-count")).animationName === "none"'));
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  assert.equal(noticeReads, 0);
  await until('Boolean(document.querySelector(".admin-notification-panel .admin-read-toolbar button:not(:disabled)"))');
  const beforeNotificationRefresh = notificationFetches;
  await evaluate('document.querySelector(".admin-notification-panel .admin-read-toolbar button").click()');
  for(let i=0;i<100 && notificationFetches===beforeNotificationRefresh;i++) await delay(50);
  assert.ok(notificationFetches>beforeNotificationRefresh, "Notification toolbar refresh is a real GET, not an acknowledgement");
  assert.equal(noticeReads, 0);
  // CX-03B: filter and compact stack are projections of the received page.
  contextNoticeFixture=true;
  mixedNoticeFixture=true;
  await until('Boolean(document.querySelector(".admin-notification-panel .admin-read-toolbar button:not(:disabled)"))');
  await evaluate('document.querySelector(".admin-notification-panel .admin-read-toolbar button").click()');
  await until('document.querySelectorAll(".admin-notification-select input").length===3');
  const chooseNoticeFilter = value => evaluate(`(()=>{const e=document.querySelector(".admin-notification-feed-controls select");e.value=${JSON.stringify(value)};e.dispatchEvent(new Event("change",{bubbles:true}));})()`);
  await chooseNoticeFilter("finance");
  await until('document.querySelectorAll(".mz-notification-row").length===1&&document.querySelector(".mz-notification-row a")?.getAttribute("href")==="/payments/cases/payment-fixture"');
  await click("Свернуть события");
  await until('Boolean(document.querySelector(".admin-notification-stack-preview"))&&!document.querySelector(".mz-notification-row")');
  assert.ok(await evaluate('document.querySelector(".admin-notification-stack-preview").textContent.includes("payment-fixture")'));
  await chooseNoticeFilter("all");
  await until('document.querySelector(".admin-notification-stack-preview")?.dataset.depth==="3"');
  await fit();
  await contextualShot("notification-stack");
  assert.equal(await evaluate('document.querySelectorAll(".admin-notification-stack-layer").length'),2);
  await until('(()=>{const b=document.querySelector(".admin-notification-stack-open");if(!b?.checkVisibility()||b.disabled)return false;b.click();return true;})()');
  await until('document.querySelectorAll(".mz-notification-row").length===3');
  assert.equal(await evaluate('document.querySelectorAll(".admin-notification-stack-layer").length'),0);
  assert.equal(noticeReads,0,"Filtering and stacking never acknowledge events");
  mixedNoticeFixture=false;
  // CX-02A: selection reveals context without issuing a write.
  contextNoticeFixture=true;
  await until('Boolean(document.querySelector(".admin-notification-panel .admin-read-toolbar button:not(:disabled)"))');
  await evaluate('document.querySelector(".admin-notification-panel .admin-read-toolbar button").click()');
  await until('document.querySelectorAll(".admin-notification-select input").length===2');
  assert.equal(await evaluate('Boolean(document.querySelector(".mz-context-pocket"))'),false);
  await evaluate('document.querySelectorAll(".admin-notification-select input")[0].click()');
  await until('document.querySelector(".mz-context-pocket [role=status]")?.textContent==="Выбрано: 1"');
  assert.ok(await evaluate('Boolean(document.querySelector(".mz-context-pocket a[href=\\\"/support/case-1\\\"]"))'));
  await evaluate('document.querySelectorAll(".admin-notification-select input")[1].click()');
  await until('document.querySelector(".mz-context-pocket [role=status]")?.textContent==="Выбрано: 2"');
  assert.equal(await evaluate('Boolean(document.querySelector(".mz-context-pocket a"))'),false);
  await until(text("Копировать номера"));
  await fit();
  await click("Снять выбор");
  await until('!document.querySelector(".mz-context-pocket")&&![...document.querySelectorAll(".admin-notification-select input")].some(e=>e.checked)');
  await evaluate('document.querySelectorAll(".admin-notification-select input")[1].click()');
  await until('Boolean(document.querySelector(".mz-context-pocket"))');
  contextNoticeFixture=false;
  await until('Boolean(document.querySelector(".admin-notification-panel .admin-read-toolbar button:not(:disabled)"))');
  await evaluate('document.querySelector(".admin-notification-panel .admin-read-toolbar button").click()');
  await until('document.querySelectorAll(".admin-notification-select input").length===1&&!document.querySelector(".mz-context-pocket")');
  assert.equal(noticeReads,0,"Context selection and list changes never acknowledge notifications");
  console.log("CX-02A context selection, available actions, clear and page membership");
  await fit();
  await send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await until("document.activeElement === " + bell);
  await evaluate(bell + ".click()");
  await until('Boolean(document.querySelector(".mz-swipe-toggle")?.checkVisibility())');
  const swipeRoot=".mz-notification-row .mz-swipe-actions";
  const swipeState=expanded=>`document.querySelector('${swipeRoot}')?.dataset.expanded===${JSON.stringify(String(expanded))}`;
  await until(swipeState(false));
  for(const width of [390,1440,320]){
    await send("Emulation.setDeviceMetricsOverride",{width,height:780,deviceScaleFactor:1,mobile:width<820});
    await until(`(()=>{const b=document.querySelector(".mz-swipe-toggle"),a=document.querySelector(".mz-swipe-action button");return b?.checkVisibility()===${width<820}&&a?.checkVisibility({visibilityProperty:true})===${width>=820};})()`);
    await fit();
    assert.ok(await evaluate('(()=>{const e=document.querySelector(".mz-swipe-actions"),r=e.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1&&e.scrollWidth<=e.clientWidth+1;})()'),"Swipe row fits at "+width);
  }
  await until('!document.querySelector(".mz-swipe-action button")?.checkVisibility({visibilityProperty:true})');
  // Real touch: cancel restores the row, release reveals but never acknowledges.
  await send("Emulation.setTouchEmulationEnabled",{enabled:true,maxTouchPoints:1});
  try {
    const point=await evaluate('(()=>{const e=document.querySelector(".mz-swipe-foreground .admin-meta");e.scrollIntoView({block:"center",behavior:"instant"});const r=e.getBoundingClientRect();const x=Math.round(r.right-12),y=Math.round(r.top+r.height/2);return {x,y,hit:e.contains(document.elementFromPoint(x,y))};})()');
    assert.ok(point.hit,"Swipe starts on informational row content");
    const touch=async(type,dx=0)=>send("Input.dispatchTouchEvent",{type,touchPoints:type==="touchEnd"||type==="touchCancel"?[]:[{x:point.x+dx,y:point.y,id:0}]});
    await touch("touchStart");
    await touch("touchMove",-20);
    await touch("touchMove",-72);
    await until('document.querySelector(".mz-swipe-foreground")?.dataset.dragging==="true"&&parseFloat(document.querySelector(".mz-swipe-foreground").style.getPropertyValue("--mz-swipe-offset"))<0');
    assert.equal(await evaluate(swipeState(false)),true,"Drag preview is not a commit");
    await touch("touchCancel");
    await until(swipeState(false)+'&&!document.querySelector(".mz-swipe-foreground[data-dragging]")');
    await until('Math.abs(new DOMMatrix(getComputedStyle(document.querySelector(".mz-swipe-foreground")).transform).m41)<1');
    await touch("touchStart");
    await touch("touchMove",-24);
    await touch("touchMove",-100);
    await touch("touchEnd");
    await until(swipeState(true));
    assert.equal(noticeReads,0,"Swipe is never a write");
  } finally { await send("Emulation.setTouchEmulationEnabled",{enabled:false}); }
  await until('Boolean(document.querySelector(".mz-swipe-action button")?.checkVisibility({visibilityProperty:true}))');
  assert.ok(await evaluate(`(() => {const b=document.querySelector('.mz-swipe-action button');return b?.classList.contains('mz-button--secondary')&&b.offsetHeight>=44&&getComputedStyle(b).borderLeftColor!=='rgba(0, 0, 0, 0)';})()`),"Notification acknowledgment is a visible secondary action");
  // Keyboard/non-gesture path: Escape only closes the pocket, Space reopens it.
  await evaluate('document.querySelector(".mz-swipe-toggle").focus()');
  await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
  await until(swipeState(false)+'&&Boolean(document.querySelector("dialog.admin-notification-panel[open]"))');
  await send("Input.dispatchKeyEvent",{type:"keyDown",key:" ",code:"Space",text:" ",windowsVirtualKeyCode:32});
  await send("Input.dispatchKeyEvent",{type:"keyUp",key:" ",code:"Space",windowsVirtualKeyCode:32});
  await until(swipeState(true));
  await fit();
  assert.equal(noticeReads,0,"Opening the action via keyboard is never a write");
  console.log("CX-02B touch reveal, cancellation, keyboard alternative and zero implicit writes");
  await click("Прочитать до этого события");
  await until(text("Непрочитанных событий нет"));
  await until('!document.querySelector(".admin-notification-badge") && !document.querySelector(".mz-notification-row")');
  assert.equal(noticeReads, 1);
  await evaluate(`document.querySelector('.admin-notification-panel button[aria-label="Закрыть"]').click()`);
  await send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 1, mobile: true });
  console.log("Chromium 360 px: rejected TOTP, mobile filters, dialog Escape/focus, freshness, command retry, OWNER operations, initial password stage and SUPPORT isolation passed");
  if (process.env.MZT_VISUAL_DIR) {
    unreadNotices = 105;
    capturingScreens = true;
    // A read-only list has zero actions until its first successful response.
    // The response unlocks exactly one real refresh action, not an empty capsule.
    signedIn = true;
    role = "OWNER";
    holdRegistrationRead = true;
    const beforeRegistration = registrationReads;
    await send("Page.navigate", { url: origin + "/users/registrations" });
    await until('Boolean(document.querySelector(".admin-list-layout [data-load-layout=records]"))');
    assert.equal(await evaluate('document.querySelectorAll(".admin-list-layout > .admin-list-toolbar").length'),0,"Pending read-only list has no empty action rail");
    holdRegistrationRead = false;
    await until(text("pending@example.invalid"));
    assert.ok(await evaluate(`(() => {const rail=document.querySelector('.admin-list-layout > .admin-list-toolbar > .mz-action-rail');return rail?.dataset.appearance==='individual' && rail.querySelectorAll('button').length===1 && rail.querySelector('button').getAttribute('aria-label')==='Обновить список';})()`),"Loaded registration list has one actual read action");
    const beforeRegistrationRefresh=registrationReads;
    assert.ok(beforeRegistrationRefresh>beforeRegistration);
    await until(`(() => {const b=document.querySelector('.admin-list-layout > .admin-list-toolbar button[aria-label="Обновить список"]');if(!b||b.disabled)return false;b.click();return true;})()`);
    for(let i=0;i<100&&registrationReads===beforeRegistrationRefresh;i++)await delay(50);
    assert.ok(registrationReads>beforeRegistrationRefresh,"Singleton registration action performs a real read");
    console.log("MZT Admin Action Matrix: zero pending and real singleton read passed");
    await visualQa({ site: "admin", dist, send, evaluate, until, origin,
      prepare: async screen => {
        if (await evaluate('Boolean(document.querySelector(".admin-plan-overview details[data-form-dirty=true] dialog[open].command-confirm"))')) {
          await click("Отмена");
          await until('!document.querySelector("dialog[open]")');
          await fillOfferPrice("110");
          await fill("reason","");
          await until(offerPhase("pristine",false));
        }
        pendingSchedule = screen.id === "offer-history";
        signedIn=!screen.guest; role=screen.role??"OWNER";
        diagnosticFixture=["operations-diagnostics","dashboard-diagnostics"].includes(screen.id);
        accessMixedFixture=screen.id==="user-connection-review";
        jobCurrentRevision=screen.id==="fulfillment-obsolete"?4:3;
        panelDisabled=!["dashboard","operations-unavailable","user-connection-review"].includes(screen.id)&&!diagnosticFixture;
        customerRight=screen.id==="user-subscription-empty"?"EMPTY":"ACTIVE";
        panelDevicesReady=["user-devices-ready","user-devices-stale","user-devices-denied"].includes(screen.id);
        registryCustomer=screen.id==="registry-customer";
        customerPortalFixture=["user-subscription","user-connection-review"].includes(screen.id);
        supportPaginationFixture=screen.id.startsWith("support-page-");
        refundVisualFixture=["refund-form","refund-records","refund-approval-confirm"].includes(screen.id);
        panelDeviceReadStatus=200;
      },
      afterLoad: async screen => {
        if(screen.id==="login"){
          await until('Boolean(document.querySelector("button.mz-passkey-login")?.checkVisibility())');
          return;
        }
        const visibleControl=selector=>until("Boolean(document.querySelector("+JSON.stringify(selector)+")?.checkVisibility())");
        if(screen.id==="operations-diagnostics"){
          await until('document.querySelectorAll(".admin-service-grid details.admin-source-diagnostic").length>=2');
          await evaluate('[...document.querySelectorAll(".admin-service-grid details.admin-source-diagnostic, .admin-service-section details.admin-source-diagnostic")].forEach(node=>{node.open=true;})');
          await until(text("2.7.4"));
          assert.ok(await evaluate('document.querySelector(".admin-service-grid").innerText.includes("PANEL_PROBE_FAILED")&&document.querySelector(".admin-service-grid").innerText.includes("Причина не распознана")&&!document.documentElement.outerHTML.includes("MZT_DIAG_SECRET_FIXTURE")'));
          return;
        }
        if(screen.id==="dashboard-diagnostics"){
          await until('Boolean(document.querySelector(".admin-density-services .admin-density-source-data")?.textContent.includes("2.7.4"))');
          assert.ok(await evaluate('!document.documentElement.outerHTML.includes("MZT_DIAG_SECRET_FIXTURE")'));
          return;
        }
        if(screen.id==="user-connection-review"){
          await visibleControl(".admin-panel-access .mz-record-card .mz-record-action .command > summary");
          assert.ok(await evaluate(`(() => {const card=document.querySelector(".admin-panel-access .mz-record-card");return card.textContent.includes("panel-action-fixture")&&!card.textContent.includes("panel-completed-fixture")&&card.querySelector(".mz-record-action .command > summary").textContent.trim()==="Повторить проверку результата";})()`),"Visual connection review retains exact active operation");
          return;
        }
        if(screen.id==="fulfillment-obsolete"){
          await until('Boolean(document.querySelector(".mz-record-card .mz-record-facts"))&&!document.querySelector(".mz-record-card .mz-record-action .command")');
          assert.ok(await evaluate('document.querySelector(".mz-record-card").textContent.includes("job-pending")'));
          return;
        }
        if(screen.id==="panel-adoption-confirm"){
          await until('document.querySelectorAll(\'[aria-label="Записи расхождений"] .mz-record-card\').length===5');
          const before={commands:commandCalls,stepUps};
          await click("Подтвердить принятие с сохранением прав");
          await fill("reason","Проверка сохранения оплаченных прав");
          await click("Проверить изменения");
          await visibleControl("dialog[open] input[name=password]");
          assert.ok(await evaluate(`(() => {const d=document.querySelector("dialog[open]"),r=d?.querySelector('[aria-label="Проверка изменений"]');return !!r&&r.textContent.includes("finding-conflict-confirm")&&r.textContent.includes("Конец оплаченных периодов")&&!!r.querySelector(".mz-impact-preview")&&!document.documentElement.outerHTML.includes("b".repeat(64))&&!!d.querySelector("input[name=password]")?.required&&!!d.querySelector("input[name=code]")?.required;})()`),"Adoption evidence preserves exact finding, paid rights, mandatory proof and token redaction");
          assert.deepEqual({commands:commandCalls,stepUps},before,"Adoption preview does not execute or request proof");
          return;
        }
        if(screen.settingsTab){
          const label=JSON.stringify(screen.settingsTab);
          await until("(() => {const b=[...document.querySelectorAll('.admin-settings button')].find(e=>e.checkVisibility()&&(e.getAttribute('aria-label')==="+label+"||e.getAttribute('role')==='tab'&&e.textContent.trim()==="+label+"));if(!b)return false;b.click();return true;})()");
          await until(text(screen.settingsReady));
          if(screen.openAction)await click(screen.openAction);
          if(screen.control)await visibleControl(screen.control);
          return;
        }
        if(screen.creationLabel){
          await until("(() => {const b=[...document.querySelectorAll('.admin-list-toolbar button')].find(e=>e.getAttribute('aria-label')==="+JSON.stringify(screen.creationLabel)+"&&e.checkVisibility());if(!b)return false;b.click();return true;})()");
          await visibleControl(".admin-list-creation:not([hidden])");
          if(screen.openAction)await click(screen.openAction);
          await visibleControl(screen.control);
          return;
        }
        if(screen.id==="staff-password"){
          await openSignInMethods();
          await evaluate('document.querySelector(".admin-sign-in-methods .command > summary").click()');
          await visibleControl("input[name=confirmation]");
          return;
        }
        if(screen.id==="staff-restore"){
          await click("Восстановить сотрудника");
          await visibleControl("input[name=temporaryPassword]");
          return;
        }
        if(screen.id==="customer-password"){
          await click("Установить новый пароль");
          await visibleControl("input[name=password]");
          assert.equal(await evaluate('document.querySelector(".admin-customer-credentials input[name=password]").minLength'),12);
          return;
        }
        if(screen.id==="customer-key-confirm" || screen.id==="customer-keys-confirm" || screen.id==="customer-session-confirm"){
          if(screen.id==="customer-session-confirm") await evaluate('document.querySelector(".mz-session-detail > summary").click()');
          await click(screen.id==="customer-session-confirm" ? "Завершить сеанс · session-" :
            screen.id==="customer-key-confirm" ? "Отозвать ключ" : "Отозвать все ключи клиента");
          await click("Проверить изменения");
          await visibleControl("dialog[open] input[name=password]");
          return;
        }
        if(["staff-archive-confirm","staff-restore-confirm","staff-unarchive-confirm"].includes(screen.id)){
          const archived=screen.id==="staff-unarchive-confirm", restoring=screen.id==="staff-restore-confirm";
          const before={commands:commandCalls,stepUps};
          if(archived) assert.ok(await evaluate(`!document.querySelector('section[aria-label="Управление деактивированной учётной записью"]') && !document.querySelector("input[name=temporaryPassword]")`),"Archived account cannot restore access directly");
          await click(archived?"Вернуть из архива без доступа":restoring?"Восстановить сотрудника":"Переместить в архив");
          if(restoring) await fill("temporaryPassword",fixtureTemporary);
          await fill("reason","Проверка жизненного цикла сотрудника");
          await click("Проверить изменения");
          await visibleControl("dialog[open] input[name=password]");
          const next=archived?"Деактивирован":restoring?"Активен":"В архиве";
          assert.ok(await evaluate(`(() => {const d=document.querySelector("dialog[open]"),r=d.querySelector('[aria-label="Результат операции"]');return r?.innerText.includes(${JSON.stringify(next)})&&!r.innerText.includes(${JSON.stringify(fixtureTemporary)})&&!!d.querySelector("input[name=code]")&&!!d.querySelector(".mz-secure-panel");})()`),"Lifecycle confirmation previews outcome and never exposes the temporary password");
          assert.deepEqual({commands:commandCalls,stepUps},before,"Preview does not execute or request proof");
          return;
        }
        if(["refund-form","refund-records","refund-approval-confirm"].includes(screen.id)){
          assert.ok(fullRolePermissions[role].includes("finance:refund"),"Refund visual fixture requires a server-authorized role");
          await until('document.querySelectorAll(\'[aria-label="Намерения возврата"] .mz-record-card\').length===4');
          assert.ok(await evaluate(`(() => {
            const cards=[...document.querySelectorAll('[aria-label="Намерения возврата"] .mz-record-card')];
            return cards.every((card,i)=>card.querySelector(".mz-record-facts")?.textContent.includes("refund-00"+(i+1))&&
              card.querySelectorAll(".mz-record-action .command > summary").length===(i===0?1:0)) &&
              cards[2].querySelector(".mz-record-status")?.textContent.includes("Истекло") &&
              cards[3].querySelector(".mz-record-status")?.textContent.includes("Ждёт провайдера");
          })()`),"Refund actions belong to the eligible intent, not the initiator, expired or approved records");
          if(screen.id==="refund-records") return;
          if(screen.id==="refund-approval-confirm"){
            const before={commands:commandCalls,stepUps};
            await click("Одобрить возврат");
            await fill("reason","Проверка одобрения возврата");
            await click("Проверить изменения");
            await visibleControl("dialog[open] input[name=password]");
            assert.ok(await evaluate(`(() => {
              const d=document.querySelector("dialog[open]"),r=d?.querySelector('[aria-label="Проверка изменений"]');
              return !!r&&r.innerText.includes("refund-001")&&r.innerText.includes("270,00")&&r.innerText.includes("не означает возврат средств клиенту")&&!!d.querySelector("input[name=password]")?.required&&!!d.querySelector("input[name=code]")?.required;
            })()`),"Refund approval preview preserves exact intent, amount, provider distinction and proof");
            assert.deepEqual({commands:commandCalls,stepUps},before,"Refund review does not execute or request proof");
            return;
          }
          await click("Зарезервировать возврат");
          await visibleControl("details[open] input[name=captureId]");
          return;
        }
        if(screen.id.startsWith("support-page-")){
          await evaluate('document.querySelector(".mz-command-dock-trigger[aria-label=История]").click()');
          await until(text("История страницы "+screen.pageNumber));
          const count=screen.pageNumber===2?2:1;
          assert.ok(await evaluate("(() => {return ['Навигация по переписке','Навигация по истории'].every(label=>{const r=[...document.querySelectorAll('.mz-action-rail')].find(e=>e.getAttribute('aria-label')===label&&e.checkVisibility());return r?.dataset.appearance==="+JSON.stringify(count===2?"unified":"individual")+"&&r.querySelectorAll('button').length==="+count+"&&[...r.querySelectorAll('button')].every(b=>b.offsetHeight>=44&&b.offsetWidth>=44);});})()"),"Support pagination uses actual 1/2-action rail");
          return;
        }
        if(screen.id==="user-devices-stale"||screen.id==="user-devices-denied"){
          await until(text("У клиента осталось перевыпусков"));
          await click("Показать устройства");
          await until('document.querySelectorAll(".admin-panel-devices .mz-device-record").length===2');
          panelDeviceReadStatus=screen.id==="user-devices-stale"?503:403;
          await until('(() => {const b=document.querySelector(\'.admin-panel-devices button[aria-label="Обновить устройства"]\');if(!b||b.disabled)return false;b.click();return true;})()');
          if(screen.id==="user-devices-stale")await visibleControl(".admin-panel-devices .mz-load-stale-list");
          else await until('!document.querySelector(".admin-panel-devices .mz-device-record")&&!document.querySelector(".admin-panel-devices .mz-action-rail")&&Boolean(document.querySelector(".admin-panel-devices button.mz-button--secondary"))');
          return;
        }
        if (screen.id === "support-details-open") {
          await click("Сведения и действия");
          await until('document.querySelector(".admin-support-details").open && document.querySelector(".admin-support-identifiers").checkVisibility()');
          return;
        }
        if (screen.id === "security-keys") {
          await openStaffKeys();
          await until(text("Ключ сотрудника"));
          return;
        }
        if (screen.id === "security-2fa") {
          await until('Boolean(document.querySelector(".mz-security-dock .mz-command-dock-trigger:has(svg[data-kind$=fa])"))');
          await evaluate('document.querySelector(".mz-security-dock .mz-command-dock-trigger:has(svg[data-kind$=fa])").click()');
          await until(text("Политика: Обязательна"));
          return;
        }
        if (screen.id === "notifications") {
          await until('Boolean(document.querySelector("button[aria-label^=Уведомления]"))');
          await evaluate('document.querySelector("button[aria-label^=Уведомления]").click()');
          await until(text("Новое обращение"));
          return;
        }
        if (screen.id === "panel-access-review") {
          await until('Boolean(document.getElementById("row-panel-action-fixture"))');
          return;
        }
        if (screen.id === "user-devices" || screen.id === "user-devices-ready") {
          await click("Устройства");
          if(screen.id === "user-devices") await until(text("Результат операции требует сверки."));
          await click("Показать устройства");
          await until('document.querySelectorAll(".mz-device-record").length===2');
          if(screen.id === "user-devices-ready"){
            const before={commands:commandCalls,stepUps};
            await until(`(() => {const trigger=document.querySelector(".mz-device-record-action > details > summary");if(!trigger?.checkVisibility())return false;const r=trigger.getBoundingClientRect();return trigger.getAttribute("aria-label")==="Отвязать устройство"&&!trigger.innerText.trim()&&r.width>=44&&r.height>=44;})()`);
            await evaluate('document.querySelector(".mz-device-record-action > details > summary").click()');
            await until('Boolean(document.querySelector(".mz-device-record-action > details[open] textarea[name=reason]"))');
            await fill("reason","Проверка защищённой отвязки");
            await click("Проверить изменения");
            await until('Boolean(document.querySelector("dialog[open].command-confirm input[name=password][required]") && document.querySelector("dialog[open].command-confirm input[name=code][required]"))');
            assert.ok(await evaluate('document.querySelector("dialog[open].command-confirm").innerText.includes("Synthetic Android")'),"Device command proof retains the correct target context");
            await click("Отмена");
            await until('!document.querySelector("dialog[open].command-confirm")');
            assert.deepEqual({commands:commandCalls,stepUps},before,"Opening and cancelling unlink review does not execute or request proof");
            await until(`(() => {const d=document.querySelector(".mz-device-record-action > details[open]");return !!d&&!d.getAnimations({subtree:true}).some(a=>a.playState==="running"||a.pending);})()`);
          }
          return;
        }
        if (screen.id === "registry-filters") {
          await until(`(() => {const b=document.querySelector('button[aria-label="Фильтры"]');if(!b)return false;b.click();return true;})()`);
          for(const [key,value] of [["right","ACTIVE"],["delivery","REVIEW"],["term","UNLIMITED"]]) await fill(key,value);
          return;
        }
        if (screen.id === "registry-customer") {
          await until(text("Периоды доступа"));
          await until(text("Бессрочно"));
          await until(text("Проверка"));
          return;
        }
        if (screen.id === "subscriptions") {
          assert.ok(await evaluate(`(() => {const table=document.querySelector(".admin-list-results");
            const cells=k=>[...table.querySelectorAll('td[data-column="'+k+'"]')].map(c=>c.innerText);
            return cells("right").every(s=>s.includes("Активна")) && cells("delivery")[0].includes("Проверка")
              && cells("delivery")[1].includes("Готово") && cells("termType")[0].includes("Бессрочно")
              && !table.innerText.includes("2101") && cells("deviceLimit")[0]==="7"
              && table.querySelector("a").hash==="#subscription";
          })()`),"Independent right, delivery, effective limit and term facts");
          return;
        }
        if (screen.id === "offer-history") {
          await until(text("Будущая публикация"));
          await click("История запланированных публикаций");
          await until(text("Архивная публикация"));
          return;
        }
        if (screen.id === "offer-editor") {
          await click("Изменить условия");
          await until(text("Изменений нет."));
          return;
        }
        if (screen.id === "offer-schedule") {
          await click("Запланировать изменение");
          await until("Boolean(document.querySelector('input[type=datetime-local]'))");
          return;
        }
        await click("Изменить условия");
        await fillOfferPrice("100");
        await fill("reason", "Локальная визуальная проверка");
        await click("Проверить изменения");
        await until(text("Свежий код TOTP"));
      },
      screens: [
        { id: "notifications", path: "/", ready: "Админ-панель MZT", afterLoad: true },
        { id: "login", path: "/login", ready: "Вход", guest: true, measure: true, afterLoad: true },
        { id: "invitation", path: "/invitation", ready: "Код приглашения", guest: true },
        { id: "dashboard", path: "/", ready: "Движения по валюте", measure: true },
        { id: "users", listActions: ["Поиск записи","Фильтры","Обновить список","Все поля","Ручная регистрация"], path: "/users", ready: customer.email },
        { id: "user-registrations", listActions: ["Обновить список"], path: "/users/registrations", ready: "pending@example.invalid" },
        { id: "user-details", path: "/users/id-customer", ready: "Профиль" },
        { id: "user-subscription-empty", path: "/users/id-customer", ready: "Нет подписки" },
        { id: "user-devices", path: "/users/id-customer", ready: "Профиль", afterLoad: true },
        { id: "user-devices-ready", path: "/users/id-customer", ready: "Профиль", afterLoad: true },
        { id: "user-periods", listActions: ["Обновить список"], path: "/users/id-customer/periods", ready: order.id },
        { id: "user-notices", listActions: ["Обновить список"], path: "/users/id-customer/notices", ready: "Сервисное сообщение" },
        { id: "customer-password", path: "/users/id-customer#security", ready: "Управление доступом", afterLoad:true, captureSelector:".admin-customer-credentials" },
        { id: "customer-session-confirm", path: "/users/id-customer/sessions", ready: "Safari · iOS", afterLoad:true, captureSelector:"dialog[open]" },
        { id: "customer-key-confirm", path: "/users/id-customer/passkeys", ready: "Ключ клиента", afterLoad:true, captureSelector:"dialog[open]" },
        { id: "customer-keys-confirm", path: "/users/id-customer/passkeys", ready: "Ключ клиента", afterLoad:true, captureSelector:"dialog[open]" },
        { id: "customer-keys", listActions: ["Обновить список"], path: "/users/id-customer/passkeys", ready: "Ключ клиента" },
        { id: "user-sessions", listActions: ["Обновить список"], path: "/users/id-customer/sessions", ready: "Safari · iOS" },
        { id: "subscriptions", listActions: ["Фильтры","Обновить список","Все поля"], path: "/subscriptions", ready: customer.email, afterLoad: true },
        { id: "registry-filters", path: "/subscriptions", ready: "Всего по фильтрам", afterLoad: true },
        { id: "registry-customer", path: "/users/id-customer#subscription", ready: "Периоды доступа", afterLoad: true },
        { id: "orders", listActions: ["Поиск записи","Фильтры","Обновить список","Все поля"], path: "/orders", ready: order.id },
        { id: "order-details", path: "/orders/order-1", ready: "От оплаты до подключения" },
        { id: "order-finance", listActions: ["Фильтры","Обновить список","Все поля"], path: "/orders/order-1/finance", ready: movement.id },
        { id: "order-finance-attempts", listActions: ["Фильтры · применены","Обновить список","Все поля"], path: "/orders/order-1/finance?kind=attempts", ready: paymentAttempt.id },
        { id: "payments", listActions: ["Фильтры","Обновить список","Все поля"], path: "/payments", ready: movement.id },
        { id: "payment-attempts", listActions: ["Фильтры","Обновить список","Все поля"], path: "/payments/attempts", ready: paymentAttempt.id },
        { id: "payment-cases", listActions: ["Фильтры","Обновить список","Все поля"], path: "/payments/cases", ready: paymentCase.id },
        { id: "payment-case-details", path: "/payments/cases/case-payment-001", ready: paymentCase.id },
        { id: "fulfillment", listActions: ["Фильтры","Обновить список","Все поля"], path: "/jobs", ready: job.id },
        { id: "fulfillment-details", path: "/jobs/job-pending", ready: job.id },
        { id: "plans", listActions: ["Фильтры","Обновить список","Все поля","Создание тарифа"], path: "/plans", ready: plan.name },
        { id: "offer-versions", path: "/plans/fixture-plan", ready: "offer-002" },
        { id: "offer-editor", path: "/plans/fixture-plan", ready: "offer-002", afterLoad: true, captureSelector: ".admin-offer-editor" },
        { id: "offer-history", path: "/plans/fixture-plan", ready: "Расписание публикаций", afterLoad: true, captureSelector: ".admin-plan-schedule" },
        { id: "offer-schedule", path: "/plans/fixture-plan", ready: "Расписание публикаций", afterLoad: true, captureSelector: ".admin-plan-schedule .admin-offer-editor" },
        { id: "offer-confirmation", path: "/plans/fixture-plan", ready: "offer-002", afterLoad: true },
        { id: "support", listActions: ["Фильтры","Обновить список","Все поля"], path: "/support", ready: ticket.subject },
        { id: "support-thread", path: "/support/case-1", ready: "Переписка" },
        { id: "support-details-open", path: "/support/case-1", ready: "Переписка", afterLoad: true },
        { id: "staff", listActions: ["Фильтры","Обновить список","Все поля","Добавление сотрудника"], path: "/staff", ready: staff.username },
        { id: "staff-archive", path: "/staff?status=ARCHIVED", ready: "В архиве" },
        { id: "staff-restore", path: "/staff/retired", ready: "Восстановить сотрудника", afterLoad:true },
        { id: "staff-archive-confirm", path: "/staff/retired", ready: "Переместить в архив", afterLoad:true, captureSelector:"dialog[open]", captureEnd:true },
        { id: "staff-restore-confirm", path: "/staff/retired", ready: "Восстановить сотрудника", afterLoad:true, captureSelector:"dialog[open]", captureEnd:true },
        { id: "staff-unarchive-confirm", path: "/staff/archived", ready: "Вернуть из архива без доступа", afterLoad:true, captureSelector:"dialog[open]", captureEnd:true },
        { id: "staff-password", path: "/security", ready: "Способы входа", afterLoad:true },
        { id: "staff-invites", listActions: ["Обновить список"], path: "/staff/invitations", ready: "new@example.invalid" },
        { id: "staff-keys", listActions: ["Обновить список"], path: "/staff/staff-001/passkeys", ready: "Ключ оператора" },
        { id: "staff-resets", listActions: ["Обновить список"], path: "/staff/staff-001/resets", ready: "CASE-04" },
        { id: "staff-details", path: "/staff/staff-001", ready: staff.email },
        { id: "staff-sessions", listActions: ["Обновить список"], path: "/staff/staff-001/sessions", ready: "Safari · iOS" },
        { id: "security", listActions: ["Обновить список"], path: "/security", ready: "Safari · iOS" },
        { id: "security-2fa", path: "/security", ready: "Безопасность и сессии", afterLoad: true },
        { id: "security-keys", path: "/security", ready: "Безопасность и сессии", afterLoad: true },
        { id: "audit", listActions: ["Фильтры","Обновить список"], path: "/audit", ready: "Публикация тарифа" },
        { id: "audit-details", path: "/audit/audit-fixture-001", ready: historical.action },
        { id: "segments", path: "/segments", ready: "Сохранённые сегменты" },
        { id: "operations", path: "/operations", ready: "Отключено" },
        { id: "operations-unavailable", path: "/operations", ready: "Недоступно" },
        { id: "adoption-queue", listActions: ["Обновить список"], path: "/operations/adoption", ready: "AdoptionFixture" },
        { id: "panel-inventory", listActions: ["Обновить список"], path: "/operations/inventory", ready: "Проверено 50" },
        { id: "panel-adoption", listActions: ["Обновить список"], path: "/operations/inventory/inventory-completed", ready: "Принять профиль" },
        { id: "panel-adoption-confirm", path: "/operations/inventory/inventory-completed", ready: "Принять профиль", afterLoad: true, captureSelector: "dialog[open]", captureEnd: true },
        { id: "operations-diagnostics", path: "/operations", ready: "Состояние фоновых процессов", afterLoad: true, captureSelector: ".admin-service-grid" },
        { id: "dashboard-diagnostics", path: "/", ready: "Админ-панель MZT", afterLoad: true, captureSelector: ".admin-density-services" },
        { id: "user-connection-review", path: "/users/id-customer#devices", ready: "Ссылка и устройства", afterLoad: true, captureSelector: ".admin-panel-access .mz-record-card" },
        { id: "fulfillment-obsolete", path: "/jobs/job-pending", ready: job.id, afterLoad: true, captureSelector: ".mz-record-card" },
        { id: "panel-access-review", listActions: ["Фильтры","Обновить список","Все поля"], path: "/operations/panel-access", ready: "Перевыпуск ссылки", afterLoad: true },
        { id: "not-found", path: "/page-not-found", ready: "Страница не найдена" },
        // RF-03D nested visual states
        {"id":"user-subscription","path":"/users/id-customer#subscription","ready":"Периоды доступа","captureSelector":".admin-customer [role=tabpanel]"},
        {"id":"user-finance","path":"/users/id-customer#finance","ready":"Заказы клиента","captureSelector":".admin-customer [role=tabpanel]"},
        {"id":"user-security","path":"/users/id-customer#security","ready":"Управление доступом","captureSelector":".admin-customer-security"},
        {"id":"user-security-restricted","role":"SUPPORT","path":"/users/id-customer#security","ready":"Управление доступом и сеансами недоступно для вашей роли","captureSelector":".admin-customer-security"},
        {"id":"user-contact","path":"/users/id-customer#contact","ready":"Обращения и сообщения","captureSelector":".admin-customer [role=tabpanel]"},
        {"id":"user-journal","path":"/users/id-customer#journal","ready":"История операций","captureSelector":".admin-customer [role=tabpanel]"},
        {"id":"settings-registration","path":"/operations","ready":"Настройки магазина","settingsTab":"Регистрация","settingsReady":"Регистрация и авторизация","openAction":"Изменить правила регистрации","control":"input[name=registrationEnabled]","afterLoad":true,"captureEnd":true,"captureSelector":".admin-settings"},
        {"id":"settings-identity","path":"/operations","ready":"Настройки магазина","settingsTab":"Имена MZT","settingsReady":"Идентификаторы пользователей","openAction":"Зарезервированные имена","control":null,"afterLoad":true,"captureSelector":".admin-settings"},
        {"id":"settings-subscription","path":"/operations","ready":"Настройки магазина","settingsTab":"Доступ","settingsReady":"Выдача ссылок по умолчанию","openAction":"Изменить политику доступа к ссылкам","control":"input[name=allowed]","afterLoad":true,"captureEnd":true,"captureSelector":".admin-settings"},
        {"id":"settings-thresholds","path":"/operations","ready":"Настройки магазина","settingsTab":"Пороги предупреждений","settingsReady":"Определяют, когда задержка","openAction":"Изменить пороги","control":"input[name=fulfillmentLagWarnSeconds]","afterLoad":true,"captureEnd":true,"captureSelector":".admin-settings"},
        {"id":"user-create-form","path":"/users","ready":"p•••@example.invalid","creationLabel":"Ручная регистрация","openAction":null,"control":".admin-list-creation input[name=email]","afterLoad":true,"captureEnd":true,"captureSelector":".admin-list-creation:not([hidden])"},
        {"id":"plan-create-form","path":"/plans","ready":"MZT Standard","creationLabel":"Создание тарифа","openAction":null,"control":".admin-plan-draft input[name=deviceLimit]","afterLoad":true,"captureEnd":true,"captureSelector":".admin-list-creation:not([hidden])"},
        {"id":"staff-create-form","path":"/staff","ready":staff.username,"creationLabel":"Добавление сотрудника","openAction":"Создать сотрудника","control":".admin-list-creation input[name=username]","afterLoad":true,"captureEnd":true,"captureSelector":".admin-list-creation:not([hidden])"},
        {"id":"refund-form","path":"/orders/order-1","ready":"Намерения возврата","afterLoad":true,"captureEnd":true,"captureSelector":"details[open].command"},
        {id:"refund-records",path:"/orders/order-1",ready:"Намерения возврата",afterLoad:true,captureSelector:'[aria-label="Намерения возврата"]'},
        {id:"refund-approval-confirm",path:"/orders/order-1",ready:"Намерения возврата",afterLoad:true,captureSelector:"dialog[open]",captureEnd:true},
        {"id":"support-page-first","path":"/support/case-1","ready":"Сообщение страницы 3","pageNumber":3,"afterLoad":true,"captureSelector":".admin-support-conversation"},
        {"id":"support-page-middle","path":"/support/case-1?cursor=middle&historyCursor=middle","ready":"Сообщение страницы 2","pageNumber":2,"afterLoad":true,"captureSelector":".mz-command-dock-panel:not([hidden])"},
        {"id":"support-page-last","path":"/support/case-1?cursor=oldest&historyCursor=oldest","ready":"Сообщение страницы 1","pageNumber":1,"afterLoad":true,"captureSelector":".mz-command-dock-panel:not([hidden])"},
        {"id":"user-devices-stale","path":"/users/id-customer#devices","ready":"Ссылка и устройства","afterLoad":true,"captureSelector":".admin-panel-devices"},
        {"id":"user-devices-denied","path":"/users/id-customer#devices","ready":"Ссылка и устройства","afterLoad":true,"captureSelector":".admin-panel-devices"},
      ] });
    panelDeviceReadStatus=200;
    supportPaginationFixture=false;
    customerPortalFixture=false;
    refundVisualFixture=false;
    diagnosticFixture=false;
    accessMixedFixture=false;
    jobCurrentRevision=3;
    await send("Page.navigate", { url: origin + "/audit" });
    await until('Boolean(document.querySelector(".mz-event-log .mz-event-title a"))');
    assert.ok(await evaluate('document.querySelector(".mz-event-actor strong").textContent.includes("team-operator")'));
    assert.ok(await evaluate('parseFloat(getComputedStyle(document.querySelector(".mz-event-actor")).fontSize) > parseFloat(getComputedStyle(document.querySelector(".mz-event-time")).fontSize)'));
    assert.ok(await evaluate('parseInt(getComputedStyle(document.querySelector(".mz-event-actor strong")).fontWeight, 10) >= 600'));
    assert.ok(await evaluate('getComputedStyle(document.querySelector(".mz-event-actor")).color !== getComputedStyle(document.querySelector(".mz-event-time")).color'));
    assert.equal(await evaluate('document.querySelector(".mz-event-log").innerText.includes("plan.publish")'), false);
    assert.ok(await evaluate('Boolean(document.querySelector(".admin-audit-day"))'));
    assert.ok(await evaluate('Boolean(document.querySelector(".mz-event-heading .mz-event-time") && document.querySelector(".mz-event-context .mz-event-actor") && document.querySelector(".mz-event-icon svg"))'));

    await click("Публикация тарифа");
    await until(text(historical.action));
    assert.ok(await evaluate('document.querySelector(".admin-audit-comparison").textContent.includes("не зафиксированы")&&!document.querySelector(".admin-audit-comparison .mz-impact-preview")'));
    auditComparisonFixture=true;
    await send("Page.navigate",{url:origin+"/audit/audit-fixture-001"});
    await until('Boolean(document.querySelector(".admin-audit-comparison .mz-impact-row[data-comparison-state=changed]"))');
    assert.ok(await evaluate('(()=>{const e=document.querySelector(".admin-audit-comparison .mz-impact-values");return e.textContent.includes("До")&&e.textContent.includes("После")&&e.textContent.includes("Поддержка")&&e.textContent.includes("Администратор")&&!e.textContent.includes("Предлагаемое");})()'));
    await fit();
    await contextualShot("audit-diff",".admin-audit-comparison .mz-impact-preview");
    auditComparisonFixture=false;
    console.log("CX-05 historical audit comparison from recorded result, unavailable fallback");
    await send("Page.navigate", { url: origin + "/users?status=ACTIVE&cursor=1000" });
    await until(text("10 на странице"));
    assert.equal(await evaluate("document.querySelectorAll('.mz-table-scroll tbody tr').length"), 10);
    await click("К началу");
    await until(text("25 на странице"));
    assert.ok(await evaluate("location.search.includes('status=ACTIVE') && !location.search.includes('cursor=')"));
    await until('(() => { const link = document.getElementById("row-id-customer"); if (!link?.checkVisibility()) return false; link.click(); return true; })()');
    await until(text("К списку"));
    await click("К списку");
    await until("document.activeElement.id === 'row-id-customer'");

    assert.ok(await evaluate("location.search.includes('status=ACTIVE')"));

    // RF-02D2: role permissions are taken from the server registry above.
    // Every permitted/denied List route is checked with the real bundled UI.
    roleMatrix = true;
    const F = "Фильтры", R = "Обновить список", D = "Все поля", S = "Поиск записи";
    const roleScreens = [
      { path:"/users", api:"/api/users", permission:"users:read", actions:[S,F,R,D] },
      { path:"/users/registrations", api:"/api/users/registrations", permission:"users:write", actions:[R] },
      { path:"/users/id-customer/periods", api:"/api/users/id-customer/periods", permission:"users:read", actions:[R] },
      { path:"/users/id-customer/notices", api:"/api/users/id-customer/notices", permission:"users:write", actions:[R] },
      { path:"/users/id-customer/passkeys", api:"/api/users/id-customer/passkeys", permission:"users:write", actions:[R] },
      { path:"/users/id-customer/sessions", api:"/api/users/id-customer/sessions", permission:"users:write", actions:[R] },
      { path:"/orders", api:"/api/orders", permission:"orders:read", actions:[S,F,R,D] },
      { path:"/orders/order-1/finance", api:"/api/orders/order-1/finance", permission:"finance:read", actions:[F,R,D] },
      { path:"/orders/order-1/finance?kind=attempts", api:"/api/orders/order-1/finance", permission:"finance:read", actions:["Фильтры · применены",R,D] },
      { path:"/payments", api:"/api/payments/transactions", permission:"finance:read", actions:[F,R,D] },
      { path:"/payments/attempts", api:"/api/payments/attempts", permission:"finance:read", actions:[F,R,D] },
      { path:"/payments/cases", api:"/api/payments/cases", permission:"finance:read", actions:[F,R,D] },
      { path:"/subscriptions", api:"/api/subscriptions", permission:"users:read", actions:[F,R,D] },
      { path:"/jobs", api:"/api/jobs", permission:"jobs:read", actions:[F,R,D] },
      { path:"/plans", api:"/api/plans", permission:"plans:read", actions:[F,R,D], creation:{permission:"plans:write",label:"Создание тарифа"} },
      { path:"/support", api:"/api/support/cases", permission:"support:read", actions:[F,R,D] },
      { path:"/audit", api:"/api/audit", permission:"audit:read", actions:[F,R] },
      { path:"/staff", api:"/api/staff", permission:"staff:read", actions:[F,R,D], creation:{permission:"staff:write",label:"Добавление сотрудника"} },
      { path:"/staff/invitations", api:"/api/staff/invitations", permission:"staff:read", actions:[R] },
      { path:"/staff/staff-001/passkeys", api:"/api/staff/staff-001/passkeys", permission:"staff:read", actions:[R] },
      { path:"/staff/staff-001/resets", api:"/api/staff/staff-001/resets", permission:"staff:read", actions:[R] },
      { path:"/staff/staff-001/sessions", api:"/api/staff/staff-001/sessions", permission:"staff:read", actions:[R] },
      { path:"/security", api:"/api/auth/sessions", permission:"security:self", actions:[R] },
      { path:"/operations/adoption", api:"/api/operations/adoption/pending", permission:"jobs:write", actions:[R] },
      { path:"/operations/inventory", api:"/api/operations/inventory", permission:"jobs:write", actions:[R] },
      { path:"/operations/inventory/inventory-completed", api:"/api/operations/inventory/inventory-completed/findings", permission:"jobs:write", actions:[R] },
      { path:"/operations/panel-access", api:"/api/operations/panel-access", permission:"access:write", actions:[F,R,D] },
    ];
    assert.equal(roleScreens.length,27);
    const roleEvidence = [];
    const roleViewport = width => send("Emulation.setDeviceMetricsOverride", {width,height:900,deviceScaleFactor:1,mobile:width<820});
    async function roleVisit(path) {
      await evaluate("window.__rfPreviousDocument = true");
      await send("Page.navigate", {url:origin+path});
      await until("!window.__rfPreviousDocument && location.pathname === "+JSON.stringify(new URL(path,origin).pathname));
    }
    async function assertRail(label, names) {
      const selector = '.mz-action-rail[aria-label="'+label+'"]';
      await until("Boolean([...document.querySelectorAll("+JSON.stringify(selector)+")].find(e=>e.checkVisibility()))");
      const result=await evaluate("(() => {const rail=[...document.querySelectorAll("+JSON.stringify(selector)+")].find(e=>e.checkVisibility());const buttons=[...rail.querySelectorAll(':scope > button')].filter(e=>e.checkVisibility());return {names:buttons.map(e=>e.getAttribute('aria-label')),border:getComputedStyle(rail).borderLeftWidth,singleton:buttons.length!==1||getComputedStyle(buttons[0]).borderLeftWidth==='1px',targets:buttons.every(e=>e.offsetHeight>=44&&e.offsetWidth>=44),panels:buttons.every(e=>!e.hasAttribute('aria-controls')||Boolean(document.getElementById(e.getAttribute('aria-controls'))))};})()");
      assert.deepEqual(result.names,names,role+" "+label);
      assert.ok(result.targets&&result.panels&&(names.length>1?result.border==="1px":result.border==="0px"&&result.singleton),role+" "+label+" "+JSON.stringify(result));
    }
    for (const currentRole of ["ADMIN","SUPPORT"]) {
      role=currentRole;
      const allowed=permission=>fullRolePermissions[currentRole].includes(permission);
      await roleViewport(390);
      await roleVisit("/");
      await until('Boolean(document.querySelector(".mz-deck-more"))');
      const destinations=await evaluate('[...document.querySelectorAll(".mz-deck-groups a")].map(a=>a.getAttribute("href"))');
      const expectedNav=["/","/users","/orders",...(allowed("finance:read")?["/payments"]:[]),"/subscriptions","/plans","/support",...(allowed("users:write")?["/segments"]:[]),"/operations","/jobs",...(allowed("audit:read")?["/audit"]:[]),...(allowed("staff:read")?["/staff"]:[]),"/security"];
      assert.deepEqual(destinations,expectedNav,currentRole+" CommandDeck matches permission-filtered routes");
      for (const screen of roleScreens) {
        await roleViewport(360);
        const before=roleMatrixReads.length;
        await roleVisit(screen.path);
        const permitted=allowed(screen.permission);
        if (!permitted) {
          await until(text("Недостаточно прав"));
          assert.equal(await evaluate('document.querySelectorAll(".admin-list-layout,.admin-list-results").length'),0,currentRole+" denied "+screen.path+" has no list or cached rows");
          assert.ok(!roleMatrixReads.slice(before).includes(screen.api),currentRole+" denied "+screen.path+" issued a protected read");
          roleEvidence.push({role:currentRole,path:screen.path,permitted:false,blockedRead:true});
          continue;
        }
        await until('Boolean(document.querySelector(".admin-list-layout > .admin-list-results"))');
        assert.ok(roleMatrixReads.slice(before).includes(screen.api),currentRole+" permitted "+screen.path+" reached actual fixture");
        for (const width of [320,390,1280]) {
          await roleViewport(width);
          await fit();
          const expected=screen.actions.filter(label=>width<820||label!==D);
          if(screen.creation&&allowed(screen.creation.permission))expected.push(screen.creation.label);
          await assertRail("Управление списком",expected);
          roleEvidence.push({role:currentRole,path:screen.path,permitted:true,width,actions:expected});
        }
        if(screen.path==="/users"){
          assert.equal(await evaluate('Boolean(document.querySelector(".admin-list-creation"))'),false,currentRole+" cannot create users");
          assert.equal(await evaluate('Boolean(document.querySelector(".admin-list-panel input[name=paidInWindow],.admin-list-panel select[name=paidInWindow]"))'),allowed("finance:read"));
          // Real keyboard activation, not mouse-only click; collapsed form remains associated.
          await roleViewport(390);
          await evaluate('document.querySelector(".admin-list-toolbar button[aria-label=Фильтры]").focus()');
          await send("Input.dispatchKeyEvent",{type:"keyDown",key:" ",code:"Space",windowsVirtualKeyCode:32});
          await send("Input.dispatchKeyEvent",{type:"keyUp",key:" ",code:"Space",windowsVirtualKeyCode:32});
          await until('document.querySelector(".admin-list-toolbar button[aria-label=Фильтры]").getAttribute("aria-expanded")==="true" && !document.querySelector(".admin-users-filter").hidden');
          await send("Input.dispatchKeyEvent",{type:"keyDown",key:" ",code:"Space",windowsVirtualKeyCode:32});
          await send("Input.dispatchKeyEvent",{type:"keyUp",key:" ",code:"Space",windowsVirtualKeyCode:32});
          await until('document.querySelector(".admin-users-filter").hidden');
        }
        if(screen.path==="/operations/adoption"){
          await until(text("AdoptionFixture"));
          const before={commands:commandCalls,stepUps};
          assert.equal(await evaluate('document.querySelectorAll(\'[aria-label="Записи расхождений"] .mz-record-action .command\').length'),allowed("bindings:write")?2:0,currentRole+" pending commands respect bindings permission");
          for(const [label,fixtureName,count] of [["Конфликты","ConflictFixture",0],["Принятые","AdoptedFixture",0],["Отклонённые","RejectedFixture",1],["Ожидают","AdoptionFixture",2]]){
            await click(label);
            await until(text(fixtureName));
            await fit();
            assert.equal(await evaluate('document.querySelectorAll(\'[aria-label="Записи расхождений"] .mz-record-action .command\').length'),allowed("bindings:write")?count:0,currentRole+" "+label+" command permissions");
          }
          assert.deepEqual({commands:commandCalls,stepUps},before,"Adoption queue read and tab changes do not execute commands");
        }
        if(screen.path==="/operations/inventory/inventory-completed"){
          assert.equal(await evaluate('document.querySelectorAll(\'[aria-label="Записи расхождений"] .mz-record-action .command\').length'),allowed("bindings:write")?5:0,currentRole+" finding commands respect bindings permission");
        }
        if(screen.path==="/orders"){
          const kinds=await evaluate('[...document.querySelectorAll(".admin-record-search select[name=kind] option")].map(e=>e.value)');
          assert.deepEqual(kinds,allowed("finance:read")?["ORDER","MERCHANT_REFERENCE","TRANSACTION"]:["ORDER"],currentRole+" exact lookup capability");
        }
      }
      // Independent read surfaces retain their actual scope and permission boundary.
      await roleViewport(390);
      await roleVisit("/plans/fixture-plan");
      await until(text("offer-002"));
      await assertRail("Управление историей предложений",["Обновить данные"]);
      assert.equal(await evaluate('document.querySelectorAll(".admin-plan-offers > li > details.command").length'),allowed("plans:write")?2:0,"Offer retirement respects role");
      assert.equal(await evaluate('Boolean(document.querySelector(\'[aria-label="Управление всеми предложениями"]\'))'),allowed("plans:write"),"Bulk retirement respects role");
      assert.equal(await evaluate('Boolean(document.querySelector(".mz-action-rail[aria-label=\\"Основные действия тарифа\\"]"))'),allowed("plans:write"));
      await roleVisit("/operations");
      await until(text("Состояние сервисов"));
      await assertRail("Управление наблюдениями сервисов",["Обновить данные"]);
      assert.equal(await evaluate('Boolean(document.querySelector(".admin-service-section a[href=\\"/operations/inventory\\"]"))'),allowed("jobs:write"));
      assert.equal(await evaluate('Boolean(document.querySelector(".admin-service-section a[href=\\"/operations/panel-access\\"]"))'),allowed("access:write"));
      await roleVisit("/orders/order-1");
      await until(text("От оплаты до подключения"));
      if(allowed("finance:read"))await assertRail("Управление намерениями возврата",["Обновить намерения возврата"]);
      else assert.equal(await evaluate('Boolean(document.querySelector("[aria-label=\\"Управление намерениями возврата\\"]"))'),false);
      await roleVisit("/segments");
      if(allowed("users:write")){
        await until(text("Сохранённые сегменты"));
        await assertRail("Управление сегментами",["Обновить сегменты","Сохранить сегмент"]);
        await assertRail("Управление списком рассылок",["Обновить рассылки"]);
      } else {
        await until(text("Недостаточно прав"));
        assert.equal(await evaluate('Boolean(document.querySelector(".admin-audience-selection"))'),false);
      }
      await roleViewport(1280);
      await roleVisit("/support/case-1");
      await until(text(ticket.subject));
      await assertRail("Управление очередью обращений",["Обновить данные"]);
      assert.equal(await evaluate('document.querySelectorAll(".mz-command-dock-trigger").length'),allowed("support:write")?4:1);
      await roleViewport(390);
      await roleVisit("/security");
      await openStaffKeys();
      await until(text("Ключ сотрудника"));
      await assertRail("Управление ключами доступа",["Обновить ключи доступа","Добавить ключ"]);
      roleEvidence.push({role:currentRole,independentSurfaces:true,keyboard:true});
    }
    roleMatrix=false;
    role="OWNER";
    await roleViewport(390);
    await roleVisit("/plans?active=true");
    await until('Boolean(document.getElementById("row-fixture-plan"))');
    await evaluate('document.getElementById("row-fixture-plan").click()');
    await until(text("История предложений"));
    await click("Изменить условия");
    await fillOfferPrice("123,45");
    const clickRead=label=>until("(() => {const b=document.querySelector('button[aria-label="+JSON.stringify(label)+"]');if(!b||b.disabled||!b.checkVisibility())return false;b.click();return true;})()");
    planVersionReadStatus=503;
    await clickRead("Обновить данные");
    await until('Boolean(document.querySelector(".mz-load-stale-list")&&document.querySelector(".mz-action-rail[data-layout=disclosures] details[open] button[type=submit]:disabled"))');
    assert.equal(await evaluate('document.querySelector(".mz-action-rail[data-layout=disclosures] details[open] input[name=amountMajor]").value'),"123,45");
    assert.equal(await evaluate('[...document.querySelectorAll("main button")].filter(b=>b.checkVisibility()&&b.textContent.trim()==="Обновить").length'),0,"Existing toolbar owns retry when data is retained");
    planVersionReadStatus=200;
    await clickRead("Обновить данные");
    await until('!document.querySelector(".mz-load-stale-list")&&Boolean(document.querySelector(".mz-action-rail[data-layout=disclosures] details[open] button[type=submit]:not(:disabled)"))');
    assert.equal(await evaluate('document.querySelector(".mz-action-rail[data-layout=disclosures] details[open] input[name=amountMajor]").value'),"123,45");
    const oldRevision=plan.revision;
    plan.revision=oldRevision+1;
    await clickRead("Обновить данные");
    await until(offerPhase("conflict",true));
    assert.equal(await evaluate(`document.querySelector('${offerForm} input[name=amountMajor]').value`),"123,45");
    assert.ok(await evaluate(`document.querySelector('${offerForm} form button[type=submit]').disabled`));
    const beforeRevisionGuard={commandCalls,stepUps};
    await click("Загрузить актуальные условия");
    await until(text("Отменить изменения?"));
    await click("Продолжить редактирование");
    await until(offerPhase("conflict",true));
    await click("Загрузить актуальные условия");
    await until(text("Отменить изменения?"));
    await click("Отменить изменения");
    await until(offerPhase("pristine",false));
    assert.equal(await evaluate(`document.querySelector('${offerForm} input[name=amountMajor]').value`),originalOfferPrice);
    assert.deepEqual({commandCalls,stepUps},beforeRevisionGuard,"Discard and explicit reload never send a command");
    plan.revision=oldRevision;
    console.log("CX-01B.1 offer selection, reason preservation, revision drift and explicit reload");
    // Real SPA link and history POP use the same blocker; cancellation keeps
    // both forms and their input, confirmation sends no command.
    const unloadPrevented = '(()=>{const e=new Event("beforeunload",{cancelable:true});window.dispatchEvent(e);return e.defaultPrevented;})()';
    assert.equal(await evaluate(unloadPrevented),false);
    const beforeNavigation={commandCalls,stepUps};
    await fillOfferPrice("123,45");
    await fill("reason","Не потерять при переходе");
    await until(offerPhase("dirty",true));
    assert.equal(await evaluate(unloadPrevented),true,"Dirty draft registers beforeunload");
    await click("К тарифам");
    await until(text("Покинуть страницу?"));
    await click("Продолжить редактирование");
    await until('!document.querySelector("dialog[open]")&&location.pathname==="/plans/fixture-plan"');
    assert.equal(await evaluate(`document.querySelector('${offerForm} input[name=amountMajor]').value`),"123,45");
    assert.equal(await evaluate(`document.querySelector('${offerForm} textarea[name=reason]').value`),"Не потерять при переходе");
    await evaluate("history.back()");
    await until(text("Покинуть страницу?"));
    await click("Продолжить редактирование");
    await until('!document.querySelector("dialog[open]")&&location.pathname==="/plans/fixture-plan"');
    await fillOfferPrice(originalOfferPrice);
    await fill("reason","");
    await until(offerPhase("pristine",false));
    assert.equal(await evaluate(unloadPrevented),false,"Reverted draft removes beforeunload");
    await click("Запланировать изменение");
    await fill("dueAt","2027-01-01T12:00");
    await until(`document.querySelector('${scheduleForm}')?.dataset.formDirty==="true"`);
    await evaluate(`document.querySelector('${scheduleForm} > summary').click()`);
    await until(`!document.querySelector('${scheduleForm}').open`);
    assert.equal(await evaluate(unloadPrevented),true,"Closed schedule draft still protects navigation");
    await fillOfferPrice("123,45");
    await until(offerPhase("dirty",true));
    await click("К тарифам");
    await until(text("Покинуть страницу?"));
    await click("Продолжить редактирование");
    await until('!document.querySelector("dialog[open]")&&location.pathname==="/plans/fixture-plan"');
    assert.equal(await evaluate(`document.querySelector('${scheduleForm} input[name=dueAt]').value`),"2027-01-01T12:00");
    assert.equal(await evaluate(`document.querySelector('${offerForm} input[name=amountMajor]').value`),"123,45");
    await click("К тарифам");
    await until(text("Покинуть страницу?"));
    await click("Уйти без сохранения");
    await until('location.pathname==="/plans"&&location.search.includes("active=true")&&document.activeElement.id==="row-fixture-plan"');
    assert.equal(await evaluate(unloadPrevented),false,"Leaving disposes both draft registrations");
    assert.deepEqual({commandCalls,stepUps},beforeNavigation,"Navigation guard never submits commands");
    console.log("CX-01B.2 link/POP cancellation, dirty-only beforeunload and multi-draft discard");

    // CX-01E: genuine history pagination goes through React Router, not a
    // synthetic pushState. A cancelled transition must never fetch its page.
    planHistoryPagination=true;
    await roleVisit("/plans/fixture-plan");
    await until(text("История предложений"));
    await click("Изменить условия");
    await fillOfferPrice("123,45");
    await fill("reason","Черновик перед пагинацией");
    await until(offerPhase("dirty",true));
    const beforeIntegration={commandCalls,stepUps};
    const beforeCursorReads=planHistoryCursorReads;
    const nextOfferHistory='[aria-label="Управление историей предложений"] button[aria-label="Следующая страница"]';
    const nextHistoryControl=`document.querySelector(${JSON.stringify(nextOfferHistory)})`;
    const nextHistoryReady=`(()=>{const b=${nextHistoryControl};return Boolean(b?.checkVisibility()&&!b.disabled&&!b.closest("[inert]")&&!document.querySelector("dialog[open]"));})()`;
    const historyDialog='Boolean(document.querySelector("dialog.admin-draft-navigation--blocked[open] h2")?.textContent.trim()==="Покинуть страницу?")';
    const historyGuardIdle='Boolean(document.querySelector("dialog.admin-draft-navigation--unblocked:not([open])")&&!document.querySelector("dialog.admin-draft-navigation .mz-dialog-body"))';
    async function openHistoryGuard(label) {
      try {
        // Toolbar pagination is disabled while a read is in flight. Do not
        // issue a no-op click after focus restoration or retry a navigation.
        await send("Page.bringToFront");
        await until(nextHistoryReady);
        await evaluate(`(()=>{const b=${nextHistoryControl};b.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});})()`);
        const pointExpression=`(()=>{const b=${nextHistoryControl};if(!(${nextHistoryReady}))return null;const r=b.getBoundingClientRect(),x=Math.round(r.left+r.width/2),y=Math.round(r.top+r.height/2);return b.contains(document.elementFromPoint(x,y))?{x,y}:null;})()`;
        await until(`Boolean(${pointExpression})`);
        assert.ok(await evaluate(pointExpression),"History pagination must be physically actionable");
        // CI 50064608820: the coordinate hit check passed but the later mouse
        // dispatch did not focus/activate the button. Use native keyboard
        // activation on the exact enabled control, not click(), pushState or
        // a retry of a potentially committed transition.
        await send("Emulation.setFocusEmulationEnabled",{enabled:true});
        try {
          await until(`(()=>{if(!(${nextHistoryReady}))return false;const b=${nextHistoryControl};if(document.activeElement!==b)b.focus({preventScroll:true});return document.hasFocus()&&document.activeElement===b&&b.matches(":focus");})()`);
          await evaluate(`(()=>{window.__cxHistoryActivation=null;const b=${nextHistoryControl};b.addEventListener("click",event=>{window.__cxHistoryActivation={trusted:event.isTrusted,detail:event.detail};},{once:true});})()`);
          await send("Input.dispatchKeyEvent",{type:"keyDown",key:" ",code:"Space",text:" ",windowsVirtualKeyCode:32});
          await send("Input.dispatchKeyEvent",{type:"keyUp",key:" ",code:"Space",windowsVirtualKeyCode:32});
          await until(historyDialog);
          assert.deepEqual(await evaluate("window.__cxHistoryActivation"),{trusted:true,detail:0},"History navigation requires a real native keyboard activation");
        } finally {
          await send("Emulation.setFocusEmulationEnabled",{enabled:false});
        }
      } catch (error) {
        const state=await evaluate(`(()=>{const b=${nextHistoryControl},form=document.querySelector('${offerForm}');return {search:location.search,button:!!b,visible:b?.checkVisibility(),disabled:b?.disabled,focused:document.activeElement===b,dirty:form?.dataset.formDirty,phase:form?.dataset.formPhase,dialogs:[...document.querySelectorAll("dialog[open] h2")].map(h=>h.textContent),guard:document.querySelector("dialog.admin-draft-navigation")?.className,guardBody:!!document.querySelector("dialog.admin-draft-navigation .mz-dialog-body"),registered:${unloadPrevented}};})()`);
        throw new Error("CX-01E "+label+" pagination: "+JSON.stringify({state,cursorReads:planHistoryCursorReads,beforeCursorReads}),{cause:error});
      }
    }
    assert.equal(await evaluate(unloadPrevented),true,"Dirty history draft registers before navigation");
    await openHistoryGuard("initial");
    await send("Input.dispatchKeyEvent",{type:"keyDown",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    await send("Input.dispatchKeyEvent",{type:"keyUp",key:"Escape",code:"Escape",windowsVirtualKeyCode:27});
    await until(`(${historyGuardIdle})&&!document.querySelector("dialog[open]")&&location.search===""&&document.activeElement.matches(${JSON.stringify(nextOfferHistory)})`);
    assert.equal(planHistoryCursorReads,beforeCursorReads,"Cancelled query navigation must not fetch its destination");
    assert.equal((await previewFacts(offerForm)).price,"123,45 ₽");
    assert.equal(await evaluate(`document.querySelector('${offerForm} textarea[name=reason]').value`),"Черновик перед пагинацией");
    assert.equal(await evaluate(unloadPrevented),true,"Escape retains dirty navigation registration");
    await until(offerPhase("dirty",true));
    await openHistoryGuard("after Escape");
    assert.equal(planHistoryCursorReads,beforeCursorReads,"Repeated blocked navigation must not fetch its destination");
    await click("Уйти без сохранения");
    await until('location.search==="?cursor=offer-history-older"&&Boolean(document.querySelector(".admin-plan-overview"))&&!document.querySelector("dialog[open]")');
    assert.ok(planHistoryCursorReads>beforeCursorReads,"Confirmed query navigation fetches the requested page");
    await until(`document.querySelector('${offerForm} input[name=amountMajor]')?.value===${JSON.stringify(originalOfferPrice)}`);
    assert.equal(await evaluate(unloadPrevented),false,"Confirmed query navigation discards local draft");
    await evaluate(`(()=>{const e=document.querySelector('${offerForm}');if(!e.open)e.querySelector("summary").click();})()`);
    await until(`document.querySelector('${offerForm} [data-offer-card=preview]')?.checkVisibility()`);
    for(const width of [320,390,1440]){
      await roleViewport(width);
      await fit();
      assert.ok(await evaluate(`(()=>{const card=document.querySelector('${offerForm} [data-offer-card=preview]');const button=card.querySelector("button"),r=card.getBoundingClientRect();return card.checkVisibility()&&r.left>=-1&&r.right<=innerWidth+1&&card.scrollWidth<=card.clientWidth+1&&button.disabled&&button.type==="button"&&button.offsetHeight>=44;})()`),"Preview card fits and stays noninteractive at "+width);
    }
    await roleViewport(390);
    await fillOfferPrice("123,45");
    await until(offerPhase("dirty",true));
    assert.equal(await evaluate(unloadPrevented),true);
    console.log("CX-01E query navigation Escape/focus, confirmed discard and exact preview reflow");
    const beforeDeniedReads=planHistoryDeniedReads;
    planVersionReadStatus=403;
    const historyRefresh='[aria-label="Управление историей предложений"] button[aria-label="Обновить данные"]';
    await until(`(()=>{const b=document.querySelector(${JSON.stringify(historyRefresh)});if(!b?.checkVisibility()||b.disabled)return false;b.click();return true;})()`);
    // API read denial uses the shared ErrorSignal/FORBIDDEN registry, not
    // the route-level Permit empty state ("Недостаточно прав").
    await until('Boolean(document.querySelector("main .mz-error-state[role=alert][data-tone=neutral] .mz-quiet-signal-copy strong")?.textContent==="Действие недоступно"&&document.querySelector("main .mz-error-state[role=alert]").textContent.includes("У вашей роли нет разрешения на это действие."))');
    assert.ok(planHistoryDeniedReads>beforeDeniedReads,"History refresh actually returned 403");
    await until('!document.querySelector(".admin-plan-overview, [data-offer-card=preview]")');
    assert.equal(await evaluate(unloadPrevented),false,"Denied read removes protected draft and registration");
    assert.equal(await evaluate('Boolean(document.querySelector("dialog[open]"))'),false);
    console.log("CX-01E actual history 403, protected draft and registry removed");
    planVersionReadStatus=200;
    planHistoryPagination=false;
    await roleVisit("/plans/fixture-plan");
    await until(text("История предложений"));
    await click("Изменить условия");
    await until(offerPhase("pristine",false));
    assert.equal((await previewFacts(offerForm)).price,"110,00 ₽","Restored permission cannot restore discarded local edits");
    await fillOfferPrice("123,45");
    await until(offerPhase("dirty",true));
    await menu("Выйти");
    await until('location.pathname==="/login"&&document.body.innerText.includes("Вход")&&!document.querySelector("[data-offer-card=preview],dialog[open]")');
    assert.equal(signedIn,false,"Actual logout reaches server");
    assert.equal(await evaluate(unloadPrevented),false,"Logout removes draft registry");
    assert.deepEqual({commandCalls,stepUps},beforeIntegration,"Pagination, discarded draft, denied read and logout do not dispatch publication commands");
    console.log("CX-01E query navigation Escape/focus, exact preview reflow, denied read disposal and actual logout");
    // Subsequent independent role fixtures begin with a fresh signed-in document.
    signedIn=true;
    customerPortalFixture=true;
    panelDevicesReady=true;
    holdPanelAccessRead=true;
    await roleVisit("/users/id-customer#devices");
    await until('Boolean(document.querySelector(".admin-panel-access [data-load-layout=compact-records]"))');
    holdPanelAccessRead=false;
    await until(text("У клиента осталось перевыпусков"));
    await click("Показать устройства");
    await until('document.querySelectorAll(".admin-panel-devices .mz-device-record").length===2');
    await evaluate('document.querySelector(".mz-device-record-action > details > summary").click()');
    await until('Boolean(document.querySelector(".mz-device-record-action details[open] textarea[name=reason]"))');
    await fill("reason","Сохранённый черновик проверки");
    panelDeviceReadStatus=503;
    await clickRead("Обновить устройства");
    await until('Boolean(document.querySelector(".admin-panel-devices .mz-load-stale-list")&&document.querySelector(".mz-device-record-action details[open] button[type=submit]:disabled"))');
    assert.equal(await evaluate('document.querySelector(".mz-device-record-action details[open] textarea[name=reason]").value'),"Сохранённый черновик проверки");
    panelDeviceReadStatus=200;
    await clickRead("Обновить устройства");
    await until('!document.querySelector(".admin-panel-devices .mz-load-stale-list")&&Boolean(document.querySelector(".mz-device-record-action details[open] button[type=submit]:not(:disabled)"))');
    panelDeviceReadStatus=403;
    await clickRead("Обновить устройства");
    await until('document.querySelectorAll(".admin-panel-devices .mz-device-record").length===0&&!document.querySelector(".admin-panel-devices .mz-action-rail")');
    panelDeviceReadStatus=200;
    await click("Обновить");
    await until('document.querySelectorAll(".admin-panel-devices .mz-device-record").length===2');
    for(const [total,caption] of [[2,"В полученном списке нет записей."],[0,"Зарегистрированных устройств пока нет."]]){
      emptyDeviceTotal=total;
      await clickRead("Обновить устройства");
      await until(text(caption));
      assert.ok(await evaluate(`(() => {const p=document.querySelector(".admin-panel-devices");return !!p.querySelector(".mz-empty[data-empty-kind=quiet]")&&!p.querySelector(".mz-device-record")&&p.querySelector(".mz-data-list-count").textContent.trim()===${JSON.stringify("Зарегистрировано устройств: ")}+${total};})()`),"Empty device results preserve the authoritative total");
      await fit();
    }
    emptyDeviceTotal=null;
    await clickRead("Обновить устройства");
    await until('document.querySelectorAll(".admin-panel-devices .mz-device-record").length===2');
    panelAccessReadStatus=403;
    await clickRead("Обновить данные подключения");
    await until('!document.querySelector(".admin-panel-devices")&&!document.querySelector(".admin-panel-access .mz-action-rail")');
    panelAccessReadStatus=200;
    await click("Обновить");
    await until(text("У клиента осталось перевыпусков"));
    customerPortalFixture=false;
    panelDevicesReady=false;
    console.log("MZT RF-03C: plan return/focus, stale command draft, device loading/error/denial/recovery passed");
    // W03-03B: preserve cross-domain bulk revocation and prohibit stale item mutations.
    const securityBefore={commands:commandCalls,stepUps};
    await roleVisit("/users/id-customer/passkeys");
    await until('document.querySelectorAll(".mz-record-list .mz-record-card").length===2');
    assert.equal(await evaluate('document.querySelectorAll(".mz-record-action .command > summary").length'),2);
    customerKeyMode="stale";
    await clickRead("Обновить список");
    await until('!!document.querySelector(".mz-load-stale-list")&&document.querySelectorAll(".mz-record-list .mz-record-card").length===2&&!document.querySelector(".command")');
    customerKeyMode="denied";
    await clickRead("Обновить список");
    await until('!document.querySelector(".mz-record-list .mz-record-card")&&!document.querySelector(".command")');
    customerKeyMode="empty";
    await roleVisit("/users/id-customer/passkeys");
    await until(text("Отозвать все ключи клиента"));
    assert.equal(await evaluate('document.querySelectorAll(".mz-record-list .mz-record-card").length'),0);
    customerKeyMode="disabled";
    await clickRead("Обновить список");
    await until(text("Просмотр ключей текущего домена недоступен."));
    assert.ok(await evaluate('document.body.innerText.includes("Отозвать все ключи клиента")'));
    customerKeyMode="normal";
    await roleVisit("/users/id-customer/sessions");
    await until('!!document.querySelector(".mz-session-record .command")');
    managedSessionReadStatus=503;
    await clickRead("Обновить список");
    await until('!!document.querySelector(".mz-load-stale-list")&&!!document.querySelector(".mz-session-record")&&!document.querySelector(".mz-session-record .command")');
    managedSessionReadStatus=403;
    await clickRead("Обновить список");
    await until('!document.querySelector(".mz-session-record")');
    managedSessionReadStatus=200;
    assert.deepEqual({commands:commandCalls,stepUps},securityBefore,"Read transitions must not request proof or execute commands");
    console.log("W03-03B: managed key empty/disabled/stale/denied and session stale/denied checks passed");
    // Registry filters are server parameters. Returning from the subscription tab preserves them.
    registryCustomer=true;
    await send("Page.navigate",{url:origin+"/subscriptions"});
    await until(text("Всего по фильтрам · 2"));
    await until(`(() => {const b=document.querySelector('button[aria-label="Фильтры"]');if(!b)return false;b.click();return true;})()`);
    for (const [field,value] of [["right","ACTIVE"],["delivery","REVIEW"],["term","UNLIMITED"]]) await fill(field,value);
    await click("Применить фильтры");
    await until(text("Всего по фильтрам · 1"));
    await until('document.querySelectorAll(".admin-list-results tbody tr").length===1');
    if (await evaluate('innerWidth<820')) await evaluate(`document.querySelector('button[aria-label="Все поля"]').click()`);
    await until(`(() => {const b=document.querySelector('td[data-column=subscriptionFacts] summary');if(!b?.checkVisibility())return false;b.click();return true;})()`);
    await until(text("Техническая дата окончания"));
    await until(text("2101"));
    await fit();
    const registryLink = "row-cc936e84-5d6d-44a2-b783-257a666c10e1";
    await evaluate(`document.getElementById("${registryLink}").click()`);
    await until('location.hash==="#subscription" && document.querySelector(".customer-summary")?.innerText.includes("Бессрочно")');
    await click("К списку");
    await until(`location.pathname==="/subscriptions" && location.search.includes("term=UNLIMITED") && document.activeElement.id==="${registryLink}"`);
    registryCustomer=false;
    console.log("Registry: combined filters, row count, subscription navigation and return focus passed");
    supportPaginationFixture=true;
    await roleVisit("/support?forUserId=id-customer");
    await clickTicket();
    await until(text("Сообщение страницы 3"));
    const beforePagination={commands:commandCalls,stepUps};
    await click("Ранее");
    await until(text("Сообщение страницы 2"));
    await click("Ранее");
    await until(text("Сообщение страницы 1"));
    async function openHistory(){
      await until('Boolean(document.querySelector(".mz-command-dock-trigger[aria-label=История]"))');
      await evaluate('(() => {const b=document.querySelector(".mz-command-dock-trigger[aria-label=История]");if(b.getAttribute("aria-expanded")!=="true")b.click();})()');
    }
    await openHistory();
    await until(text("История страницы 3"));
    await click("Ранние статусы");
    await until('location.search.includes("cursor=oldest")&&location.search.includes("historyCursor=middle")');
    await until(text("Сообщение страницы 1"));
    await openHistory();
    await until(text("История страницы 2"));
    await click("Ранние статусы");
    await until('location.search.includes("historyCursor=oldest")');
    await until(text("Сообщение страницы 1"));
    await click("К новым сообщениям");
    await until(text("Сообщение страницы 3"));
    assert.ok(await evaluate('location.search.includes("historyCursor=oldest")&&!new URLSearchParams(location.search).has("cursor")'));
    await click("К обращениям");
    await until('location.pathname==="/support"&&location.search.includes("forUserId=id-customer")');
    assert.deepEqual({commands:commandCalls,stepUps},beforePagination,"Pagination must not issue mutations or proof requests");
    supportPaginationFixture=false;
    console.log("MZT RF-03D: independent message/history cursors and filtered queue return passed");
    const output=join(process.env.MZT_VISUAL_DIR,"admin");
    await writeFile(join(output,"role-actions.json"),JSON.stringify({permissions:fullRolePermissions,checks:roleEvidence},null,2)+"\n");
    console.log("MZT RF-02D2: "+roleEvidence.length+" role evidence entries; ADMIN/SUPPORT allowed and denied List routes, keyboard and independent surfaces passed");
  }
  // Initial grant: use the real permission matrix, even if an offer leaks into a non-owner response.
  signedIn = true;
  roleMatrix = true;
  const grantShot = async name => {
    if (!process.env.MZT_VISUAL_DIR || process.env.MZT_CAPTURE_SCREENSHOTS === "false") return;
    const dir = join(process.env.MZT_VISUAL_DIR, "initial");
    await mkdir(dir, { recursive: true });
    await delay(350);
    const image = await send("Page.captureScreenshot", { format: "png" });
    await writeFile(join(dir, name + ".png"), Buffer.from(image.data, "base64"));
  };
  // Real hit-testing, not just document width: sticky navigation and dialog headers must
  // not obscure focused controls. Resizing models reduced viewport space, not a real OS keyboard.
  const reachGrantControl = async (selector, focus = false) => {
    const expression = JSON.stringify(selector);
    await until(`(() => {
      const node = document.querySelector(${expression});
      if (!node?.checkVisibility()) return false;
      if (${focus}) node.focus({preventScroll:true});
      node.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});
      const r = node.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
      return r.width>0 && r.height>0 && r.left>=-1 && r.right<=innerWidth+1 &&
        r.top>=-1 && r.bottom<=innerHeight+1 && (hit===node || node.contains(hit)) &&
        (!${focus} || document.activeElement===node);
    })()`);
  };
  for (const [actor, width, manual] of [["ADMIN", 1440, false], ["SUPPORT", 360, true], ["OWNER", 1440, false], ["OWNER", 360, true]]) {
    role = actor;
    initialOffer = { version: "a".repeat(64), manual, preset: "2099-07-16T11:45:00.000Z" };
    await send("Emulation.setDeviceMetricsOverride", { width, height: width === 360 ? 880 : 1000, deviceScaleFactor: 1, mobile: width === 360 });
    await send("Page.navigate", { url: origin + "/users/id-customer?actor=" + actor + width + "#subscription" });
    await until(text("Периоды доступа"));
    if (actor !== "OWNER") {
      assert.equal(await evaluate(text("Выдать подписку")), false);
      continue;
    }
    if (width === 360) await until('getComputedStyle(document.querySelector(".admin-customer .mz-section-capsule")).position==="sticky"');
    await click("Выдать подписку");
    await until(text("Проверить параметры"));
    await until('Boolean(document.querySelector(".admin-initial-grant .admin-grant-customer"))');
    assert.ok(await evaluate('document.querySelector(".admin-initial-grant [name=grantTermChoice][value=FINITE]").checked'));
    if (manual) {
      await until(text("можно создать второй профиль"));
      assert.ok(await evaluate(`(() => {
        const box = document.querySelector('[name=manual]');
        if (!box || box.checked || box.validity.valid || !box.form.querySelector('button[type=submit]').disabled) return false;
        box.click();
        box.form.querySelector('[name=grantTermChoice][value=UNLIMITED]').click();
        return true;
      })()`));
      await until(text("Техническое окончание"));
      await until('!document.querySelector(".admin-initial-grant [name=manual]").checked && document.querySelector(".admin-initial-grant button[type=submit]").disabled');
    }
    await fill("deviceLimit", "4");
    await fill("reason", "Проверил клиента и доступные сведения в панели");
    if (manual) await evaluate('document.querySelector(".admin-initial-grant [name=manual]").click()');
    if (width === 360) {
      for (const [w,h] of [[320,480],[390,620],[768,650]]) {
        await send("Emulation.setDeviceMetricsOverride", {width:w,height:h,deviceScaleFactor:1,mobile:true});
        await until('getComputedStyle(document.querySelector(".admin-customer .mz-section-capsule")).position==="static"');
        await fit();
        await reachGrantControl(".admin-initial-grant [name=grantMode]",true);
        await reachGrantControl(".admin-initial-grant [name=deviceLimit]",true);
        await reachGrantControl(".admin-initial-grant [name=reason]",true);
        await reachGrantControl(".admin-initial-grant .mz-check");
        await reachGrantControl(".admin-initial-grant button[type=submit]",true);
      }
      await send("Emulation.setDeviceMetricsOverride", {width,height:880,deviceScaleFactor:1,mobile:true});
    }
    await evaluate('document.querySelector("[name=deviceLimit]").closest("details").scrollIntoView({block:"start",behavior:"instant"});window.scrollBy({top:-64,behavior:"instant"})');
    await fit();
    await grantShot("grant-" + width);
    await click("Проверить параметры");
    await until('Boolean(document.querySelector("dialog[open].admin-initial-grant-confirm [name=password]"))');
    await fit();
    assert.ok(await evaluate(`(() => {
      const dialog=document.querySelector("dialog[open].admin-initial-grant-confirm");
      const review=dialog.querySelector(".admin-grant-review-card");
      const detail=dialog.querySelector(".mz-secure-review details");
      return review?.innerText.includes("Бесплатно") && review.innerText.includes("Проверил клиента") &&
        review.innerText.includes(${JSON.stringify(manual?"Бессрочно":"1 мес.")}) &&
        detail && !detail.open && detail.textContent.includes(${JSON.stringify("a".repeat(64))}) &&
        !review.innerText.includes(${JSON.stringify("a".repeat(64))}) &&
        !!dialog.querySelector(".mz-secure-panel [name=code]") && dialog.querySelectorAll("form").length===1;
    })()`));
    if (manual) assert.ok(await evaluate('document.querySelector("dialog[open] .mz-secure-review").innerText.includes("Риск дублирования принимаю")'));
    if (width === 360) {
      const beforeProof = {commands:commandCalls,stepUps};
      const scope = "dialog[open].admin-initial-grant-confirm ";
      for (const [w,h] of [[320,480],[390,620],[360,400]]) {
        await send("Emulation.setDeviceMetricsOverride", {width:w,height:h,deviceScaleFactor:1,mobile:true});
        await until(`(() => {
          const d=document.querySelector("dialog[open].admin-initial-grant-confirm");
          const body=d.querySelector(".mz-dialog-body");
          const r=d.getBoundingClientRect();
          return r.top>=-1 && r.bottom<=innerHeight+1 && r.left>=-1 && r.right<=innerWidth+1 &&
            body.scrollWidth<=body.clientWidth+1 && body.scrollHeight>body.clientHeight;
        })()`);
        await reachGrantControl(scope+"[name=password]",true);
        await reachGrantControl(scope+"[name=code]",true);
        await reachGrantControl(scope+".mz-dialog-actions button[type=submit]",true);
        await reachGrantControl(scope+".mz-dialog-actions button[type=button]",true);
      }
      await click("Отмена");
      await until('!document.querySelector("dialog[open].admin-initial-grant-confirm")');
      assert.deepEqual({commands:commandCalls,stepUps},beforeProof,"Scrolling and cancellation must not authorize or submit a grant");
      await reachGrantControl(".admin-initial-grant button[type=submit]",true);
      await click("Проверить параметры");
      await until('Boolean(document.querySelector("dialog[open].admin-initial-grant-confirm [name=password]"))');
      assert.ok(await evaluate('!document.querySelector("dialog[open] [name=password]").value && !document.querySelector("dialog[open] [name=code]").value'));
      await send("Emulation.setDeviceMetricsOverride", {width,height:880,deviceScaleFactor:1,mobile:true});
    }
    assert.ok(await evaluate('Boolean(document.querySelector("dialog[open].admin-initial-grant-confirm button.mz-button--attention.mz-action-contour[type=submit] .mz-living-action-icon"))'),"Initial grant preserves attention impact with Contour");
    await grantShot("confirmation-" + width);
    await fill("password", fixtureSignInPassword);
    await fill("code", "123456");
    await click("Подтвердить выдачу");
    await until(text("Ожидаем подтверждения"));
  }
  console.log("OWNER Grant Workspace: role isolation, finite, unlimited, manual reset, readable frozen preview, secure proof and pending passed");
  console.log("Grant mobile: 320/390/768 layout and short viewport modal hit targets, focus, cancellation, no command before proof");
  // Verify the actual date controls and command envelope independently of the preset.
  // Browser fixture responses do not replace the real API/DB integration tests.
  for (const [name,term,localDate,outcome] of [
    ["finite-date","FINITE","2098-12-20T12:30","stale"],
    ["unlimited-date","UNLIMITED","2100-01-20T12:30","unknown"],
  ]) {
    role="OWNER";
    initialOffer={version:"b".repeat(64),manual:false,preset:null};
    grantAttempts=[]; grantProofs=[];
    const reason="Проверка точной даты и защищённой выдачи";
    await send("Emulation.setDeviceMetricsOverride",{width:390,height:760,deviceScaleFactor:1,mobile:true});
    await send("Page.navigate",{url:origin+"/users/id-customer?grant="+name+"#subscription"});
    await until(text("Периоды доступа"));
    await click("Выдать подписку");
    await until(text("Проверить параметры"));
    assert.equal(await evaluate('Boolean(document.querySelector(".admin-initial-grant [name=manual]"))'),false);
    if(term==="UNLIMITED") {
      await evaluate('document.querySelector(".admin-initial-grant [name=grantTermChoice][value=UNLIMITED]").click()');
      await until('document.querySelector(".admin-initial-grant [name=grantMode]")?.value==="unlimited"');
    } else {
      await evaluate(`(() => {
        const field=document.querySelector(".admin-initial-grant [name=grantMode]");
        field.value="date";field.dispatchEvent(new Event("change",{bubbles:true}));
      })()`);
    }
    await until('Boolean(document.querySelector(".admin-initial-grant [name=expiresAt]")) && !document.querySelector(".admin-initial-grant [name=durationMonths]")');
    const expiresAt=await evaluate(`new Date(${JSON.stringify(localDate)}).toISOString()`);
    grantCase={command:{term,manual:false,deviceLimit:4,expiresAt},reason,outcome};
    await fill("deviceLimit","4");await fill("reason",reason);
    assert.ok(await evaluate('!document.querySelector(".admin-initial-grant").checkValidity()'),"An explicit date is required");
    await fill("expiresAt",localDate);
    await click("Проверить параметры");
    await until('Boolean(document.querySelector("dialog[open].admin-initial-grant-confirm [name=password]"))');
    assert.equal(grantProofs.length,0);assert.equal(grantAttempts.length,0);
    assert.ok(await evaluate(`(() => {
      const dialog=document.querySelector("dialog[open].admin-initial-grant-confirm");
      return dialog.querySelector(".admin-grant-review-card").innerText.includes(${JSON.stringify(reason)}) &&
        dialog.querySelector(".mz-secure-review details").textContent.includes(${JSON.stringify("b".repeat(64))});
    })()`));
    if (outcome==="unknown") {
      await fill("password",fixtureSignInPassword);await fill("code","000000");
      await click("Подтвердить выдачу");
      await until(text("Требуется подтверждение"));
      assert.equal(grantProofs.length,1);assert.equal(grantAttempts.length,0,"Rejected proof must not execute a grant");
    }
    await fill("password",fixtureSignInPassword);await fill("code","123456");
    await click("Подтвердить выдачу");
    if (outcome==="stale") {
      await until(text("Обновить объект"));
      assert.equal(grantAttempts.length,1);
      assert.equal(grantProofs.length,1);
      await click("Обновить объект");
      await until('!document.querySelector("dialog[open].admin-initial-grant-confirm")');
      assert.equal(grantAttempts.length,1,"Refreshing stale facts must not resend");
    } else {
      await until(text("Повторить тот же запрос"));
      assert.equal(grantAttempts.length,1);assert.equal(grantProofs.length,2);
      await click("Повторить тот же запрос");
      await until(text("Ожидаем подтверждения"));
      assert.equal(grantAttempts.length,2);assert.equal(grantProofs.length,2,"Replay must not request a new proof");
    }
    for(const proof of grantProofs) assert.deepEqual(proof,{targetId:"id-customer",expectedVersion:initialOffer.version,command:grantCase.command,reason});
    grantCase=null;
  }
  console.log("Grant acceptance: exact finite/unlimited dates, required date, rejected proof, stale refresh, unknown outcome and immutable replay passed");
  // Registration activation: switch both ways and review a specific claim under ADMIN.
  activationFixture = true;
  const visitActivation = async (actor, path, ready, width) => {
    role = actor;
    await send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 600 });
    await send("Page.navigate", { url: origin + path });
    await until(text(ready));
    await fit();
  };
  const confirmActivation = async () => {
    await fill("reason", "Заявитель проверен по независимому каналу");
    await click("Проверить изменения");
    await until('Boolean(document.querySelector("dialog[open] [name=password]"))');
    await fit();
    await fill("password", fixtureSignInPassword);
    await fill("code", "123456");
    await click("Подтвердить и выполнить");
  };
  const relax = "Разрешить активацию без номера";
  const restore = "Вернуть обязательный номер";
  const without = "Без номера · pending@example.invalid";
  await visitActivation("ADMIN", "/users/registrations", "Подтвердить pending@example.invalid", 360);
  assert.equal(await evaluate(text(without)), false);
  assert.equal(await evaluate('document.querySelectorAll(".mz-record-action .command > summary").length'),2,"Strict registration commands occupy the action zone");
  await visitActivation("OWNER", "/operations", relax, 1440);
  await until(text("Настроить активацию и разрешения"));
  await click(relax);
  await confirmActivation();
  await until(text(restore));
  await visitActivation("ADMIN", "/operations?policy=admin", "Ручная активация по email", 360);
  assert.equal(await evaluate(text(restore)), false);
  assert.equal(await evaluate(text("Настроить активацию и разрешения")), false);
  registrationMultipleClaims=true;
  await visitActivation("ADMIN", "/users/registrations", "Есть несколько заявок на этот адрес", 360);
  assert.equal(await evaluate(text(without)),false);
  assert.ok(await evaluate('document.querySelector(".mz-record-body").textContent.includes("Есть несколько заявок")&&document.querySelectorAll(".mz-record-action .command > summary").length===2'),"Ambiguous registration retains warning and blocks reference-free activation");
  registrationMultipleClaims=false;
  await visitActivation("ADMIN", "/users/registrations", without, 360);
  assert.equal(await evaluate('document.querySelectorAll(".mz-record-action .command > summary").length'),3,"Allowed reference-free review stays with the same record");
  await click(without);
  await until(text("который задал её пароль"));
  assert.ok(await evaluate(`(() => {
    const check = document.querySelector("input[name=independentlyVerified]");
    if (!check || check.validity.valid) return false;
    check.click();
    check.closest("details").scrollIntoView({block:"center",behavior:"instant"});
    return check.validity.valid;
  })()`));
  await confirmActivation();
  await until(text("Ожидающих регистраций нет"));
  assert.equal(activationDone, true);
  await visitActivation("OWNER", "/operations?policy=owner", restore, 1440);
  await click(restore);
  await confirmActivation();
  await until(text(relax));
  assert.equal(allowActivationWithoutReference, false);
  console.log("Registration activation: strict default, OWNER toggle, ADMIN confirmation and strict restoration passed");
  }
  if (!process.argv.includes("--atelier-fast") && process.env.MZT_VISUAL_DIR && process.env.MZT_CAPTURE_SCREENSHOTS !== "false") {
    const files = await readdir(process.env.MZT_VISUAL_DIR, { recursive: true });
    const images = files.filter(file => file.endsWith(".png"));
    const securityScreens = ["security","staff-sessions","user-sessions","customer-password","customer-keys","customer-key-confirm","customer-keys-confirm","customer-session-confirm"];
    const securityImages = images.filter(file=>securityScreens.some(name=>file.startsWith("admin/"+name+"-") && /^\d+[.]png$/.test(file.slice(name.length+7))));
    console.log("04B admin PNG files:",securityImages.length,securityImages.sort().join(" "));
    for (const name of securityScreens) for (const width of [390,1440])
      assert.ok(securityImages.includes(join("admin",name+"-"+width+".png")));
    const staffImages = images.filter(file => file.startsWith("admin/staff-"));
    console.log("Staff PNG files:",staffImages.length,staffImages.sort().join(" "));
    for (const name of ["archive","restore","archive-confirm","restore-confirm","unarchive-confirm","password","invites","keys","resets","details","sessions","create-form"])
      for (const width of [390,1440]) assert.ok(staffImages.includes(join("admin","staff-"+name+"-"+width+".png")));
    for (const name of ["archive-confirm","restore-confirm","unarchive-confirm"])
      for (const width of [320,390,1440]) assert.ok(staffImages.includes(join("admin","staff-"+name+"-"+width+"-end.png")),"Staff lifecycle proof/footer evidence: "+name+" at "+width);
    for (const width of [390,1440]) assert.ok(images.includes(join("admin","user-registrations-"+width+".png")),"Registration record visual evidence at "+width);
    const registry = images.filter(file => /^admin\/(subscriptions|registry-filters|registry-customer|user-subscription)-[0-9]+[.]png$/.test(file));
    console.log("Registry PNG files:", registry.length, registry.sort().join(" "));
    for (const name of ["subscriptions","registry-filters","registry-customer","user-subscription"])
      for (const width of [390,1440]) assert.ok(registry.includes(join("admin",name+"-"+width+".png")));
    for(const name of ["refund-records","refund-form","refund-approval-confirm","order-finance","order-finance-attempts","payment-attempts"])
      for(const width of [320,390,1440]) assert.ok(images.includes(join("admin",name+"-"+width+".png")),"Commerce visual evidence: "+name+" at "+width);
    for(const name of ["refund-form","refund-approval-confirm"])
      for(const width of [320,390,1440]) assert.ok(images.includes(join("admin",name+"-"+width+"-end.png")),"Refund form footer evidence: "+name+" at "+width);
    for(const name of ["panel-inventory","panel-adoption","panel-adoption-confirm","operations-diagnostics","dashboard-diagnostics","user-connection-review","fulfillment-details","fulfillment-obsolete"])
      for(const width of [320,390,1440]) assert.ok(images.includes(join("admin",name+"-"+width+".png")),"Operational visual evidence: "+name+" at "+width);
    for(const width of [320,390,1440]) assert.ok(images.includes(join("admin","panel-adoption-confirm-"+width+"-end.png")),"Adoption proof/footer evidence at "+width);
    const tariffs = images.filter(file => file.startsWith(join("admin", "offer-"))).sort();
    console.log("Visual evidence PNG files:", images.length, "Tariff screenshots:", tariffs.length, tariffs.join(" "));
    for (const screen of ["versions", "editor", "history", "schedule", "confirmation"]) {
      for (const width of [390, 1440]) assert.ok(tariffs.includes(join("admin", "offer-" + screen + "-" + width + ".png")));
    }
  }
} finally {
  chromium?.ws.close();
  await chromium?.close();
  server.closeAllConnections();
  server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
}

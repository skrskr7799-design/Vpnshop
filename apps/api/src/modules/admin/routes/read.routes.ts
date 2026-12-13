import { activationPolicy } from "../../auth/registration-policy";
import { initialOffer } from "../initial-grant";
import { coverage, termType, unlimitedPreset, unlimitedSince } from "../../subscriptions/term";
import { sessionClient, sessionNetwork } from "../../auth/session-presentation";
import { sessionIps } from "../../auth/session.service";
import { periodEnd } from "../../subscriptions/store";
import { Prisma, type JobStatus } from "@prisma/client";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { emailAvailable, env } from "../../../config/env";
import { AppError } from "../../../lib/errors";
import { keysetBoundary, keysetPage, keysetQuery, keysetWhere, newestFirst } from "../../../lib/keyset";
import { prisma } from "../../../lib/prisma";
import { subscriptionOverview } from "../../account/projections";
import { dbNow } from "../../commerce/offers";
import { snapshot } from "../../commerce/orders";
import { panelAccessStatus } from "../../fulfillment/panel-access-actions";
import { subscriptionDevices } from "../../fulfillment/subscription-access";
import type { AssignmentPanel } from "../../remnawave/remnawave.assignment";
import { listCustomerNotices } from "../../notifications/customer-notices";
import { adminOf, requireAdmin } from "../admin.middleware";
import { overdueJobs, registrationCohort, stuckPayments } from "../operational-filters";
import { can } from "../admin.permissions";

const id = z.uuid();
const params = z.strictObject({ id });
const userStatus = z.enum(["ACTIVE", "BLOCKED"]);
const orderStatus = z.enum(["PENDING", "PAID", "FULFILLED", "EXPIRED", "CANCELED", "REFUNDED"]);
const jobStatus = z.enum(["PENDING", "RUNNING", "DONE", "FAILED", "CONFIRMED", "RETRY_WAIT", "VERIFY_PENDING", "NEEDS_REVIEW", "SUPERSEDED"]);
const pageScope = (name: string, filter: object) => JSON.stringify([name, filter]);
const missing = () => new AppError(404, "NOT_FOUND");
const mask = (email: string | null) => email ? email.slice(0, 1) + "•••@" + email.split("@").at(-1) : null;
const userSelect = { mztName: { select: { name: true } }, id: true, email: true, displayName: true, status: true, emailVerifiedAt: true,
  activationRequired: true, manualActivatedAt: true, createdAt: true, updatedAt: true } as const;
const publicUser = (row: Prisma.UserGetPayload<{ select: typeof userSelect }>, contact: boolean) => ({
  id: row.id, mztName: row.mztName?.name ?? null, email: contact ? row.email : mask(row.email), status: row.status, displayName: row.displayName, emailVerified: !!row.emailVerifiedAt,
  activation: row.activationRequired ? "PENDING" : row.manualActivatedAt ? "MANUAL" : "ACTIVE", createdAt: row.createdAt, version: row.updatedAt,
});
const globalLookup = z.strictObject({ query: z.string().trim().min(2).max(160).refine(value => !/[\p{Cc}\p{Cf}]/u.test(value)) });
const userLookup = z.union([globalLookup, z.strictObject({
  userId: id.optional(), verifiedEmail: z.email().transform(value => value.toLowerCase()).optional(),
}).refine(input => Boolean(input.userId) !== Boolean(input.verifiedEmail))]);

async function findCustomers(query: string, canReadOrders: boolean, canReadFinance: boolean) {
  const uuid = id.safeParse(query.toLowerCase());
  const email = z.email().safeParse(query.toLowerCase());
  const telegramId = /^\d{2,20}$/.test(query) ? query : undefined;
  const bound = 12;

  const paymentMatches = canReadFinance ? prisma.$queryRaw<{ userId: string }[]>`
    WITH matches AS (
      SELECT id, "orderId" FROM "Payment" WHERE id = ${uuid.success ? uuid.data : null}
      UNION
      SELECT id, "orderId" FROM "Payment" WHERE "externalId" = ${query}
      UNION
      SELECT id, "orderId" FROM "Payment" WHERE "merchantReference" = ${query}
    )
    SELECT o."userId" FROM matches m
    JOIN "Order" o ON o.id = m."orderId" JOIN "User" u ON u.id = o."userId"
    WHERE u.role = 'USER' ORDER BY m.id LIMIT ${bound + 1}` : [];
  const [orders, payments, subscriptions, telegram, bindings, displayNames, emailOwner, mzt] = await Promise.all([
    canReadOrders && uuid.success ? prisma.order.findMany({
      where: { id: uuid.data }, select: { userId: true }, take: 1,
    }) : [],
    paymentMatches,
    uuid.success ? prisma.subscription.findMany({ where: { id: uuid.data }, select: { userId: true }, take: 1 }) : [],
    telegramId ? prisma.authIdentity.findMany({
      where: { provider: "TELEGRAM", providerId: telegramId }, select: { userId: true }, take: 1,
    }) : [],
    canReadFinance ? prisma.panelBinding.findMany({ where: { username: query },
      select: { subscription: { select: { userId: true } } }, orderBy: { subscriptionId: "asc" }, take: bound + 1,
    }) : [],
    prisma.user.findMany({ where: { role: "USER", displayName: query },
      select: { id: true }, orderBy: newestFirst, take: bound + 1 }),
    email.success ? prisma.user.findUnique({ where: { email: email.data, role: "USER", emailVerifiedAt: { not: null } },
      select: { id: true } }) : null,
    /^[A-Za-z0-9_]{3,24}$/.test(query)
      ? prisma.mztName.findUnique({ where: { key: query.toLowerCase() }, select: { userId: true } }) : null,
  ]);
  const users = new Set([
    ...orders.map(row => row.userId), ...payments.map(row => row.userId),
    ...subscriptions.map(row => row.userId), ...telegram.map(row => row.userId),
    ...bindings.map(row => row.subscription.userId), ...displayNames.map(row => row.id),
    ...(emailOwner ? [emailOwner.id] : []), ...(mzt?.userId ? [mzt.userId] : []), ...(uuid.success ? [uuid.data] : []),
  ]);
  const rows = users.size ? await prisma.user.findMany({
    where: { role: "USER", id: { in: [...users] } }, select: userSelect, orderBy: newestFirst, take: bound + 1,
  }) : [];
  return { items: rows.slice(0, bound).map(row => publicUser(row, false)), nextCursor: null,
    truncated: rows.length > bound || payments.length > bound || bindings.length > bound };
}
const jobSelect = {
  id: true, orderId: true, status: true, attempts: true, verificationEpoch: true, writes: true,
  nextAttemptAt: true, createdAt: true, completedAt: true, lastError: true,
  lease: { select: { expiresAt: true } },
  order: { select: { userId: true } },
  assignment: { select: { id: true, revision: true, enabled: true, deviceLimit: true, expiresAt: true,
    nextBoundaryAt: true, subscription: { select: { userId: true, revision: true } },
    grant: { select: { orderId: true } },
  } },
} as const;
const knownCode = (value: string | null) => value?.match(/^[A-Z0-9_]{1,80}$/) ? value : value ? "DETAIL_REDACTED" : null;
type Job = Prisma.FulfillmentJobGetPayload<{ select: typeof jobSelect }>;
const jobDto = (row: Job) => ({
  id: row.id, orderId: row.orderId ?? row.assignment?.grant?.orderId ?? null,
  userId: row.assignment?.subscription.userId ?? row.order?.userId ?? null,
  status: row.status, attempts: row.attempts, writes: row.writes, nextAttemptAt: row.nextAttemptAt,
  createdAt: row.createdAt, completedAt: row.completedAt, reasonCode: knownCode(row.lastError), leaseUntil: row.lease?.expiresAt ?? null,
  revision: row.assignment?.revision ?? null, currentRevision: row.assignment?.subscription.revision ?? null,
  assignmentId: row.assignment?.id ?? null, desired: row.assignment
    ? { enabled: row.assignment.enabled, expiresAt: row.assignment.expiresAt, deviceLimit: row.assignment.deviceLimit,
        nextBoundaryAt: row.assignment.nextBoundaryAt } : null,
});
const attemptSelect = {
  id: true, status: true, provider: true, amount: true, currency: true, createdAt: true, updatedAt: true,
  expiresAt: true, nextCheckAt: true, reasonCode: true, channel: true, accountId: true,
} as const;
const movementSelect = {
  id: true, kind: true, amountMinor: true, currency: true, providerTime: true, receivedAt: true, evidence: true,
  paymentId: true, allocation: { select: { id: true, orderId: true } },
} as const;
function movementDto(row: Prisma.PaymentTransactionGetPayload<{ select: typeof movementSelect }>) {
  return { ...row, amountMinor: row.amountMinor.toString() };
}
const periodSelect = {
  adminEndAt: true, adminCommandId: true,
  id: true, orderId: true, serial: true, createdAt: true, startAt: true, endAt: true, deviceLimit: true,
  adjustment: { select: { id: true, effectiveAt: true, reason: true } },
} as const;
const observationSelect = {
  id: true, revision: true, panelInstance: true, remoteUserId: true, status: true, expiresAt: true,
  deviceLimit: true, observedAt: true, receivedAt: true, comparison: true,
} as const;
type Observation = Prisma.PanelObservationGetPayload<{ select: typeof observationSelect }>;
const observationDto = (row: Observation) => ({ ...row, remoteUserId: row.remoteUserId?.toString() ?? null });
const bindingSelect = {
  username: true,
  panelInstance: true, remoteUserId: true, confirmedAt: true, confirmedRevision: true, blockedReason: true, disabledByShop: true,
} as const;
const orderInclude = {
  offerVersion: true,
  allocation: { select: { id: true, captureId: true, createdAt: true } },
  period: { select: { ...periodSelect, subscriptionId: true, subscription: { select: { revision: true } },
    assignments: { orderBy: { revision: "desc" as const }, take: 1, select: { revision: true, job: { select: jobSelect } } },
  } },
} satisfies Prisma.OrderInclude;
type Order = Prisma.OrderGetPayload<{ include: typeof orderInclude }>;
const orderDto = (row: Order) => ({
  id: row.id, userId: row.userId, status: row.status, createdAt: row.createdAt, expiresAt: row.expiresAt, version: row.updatedAt,
  snapshot: snapshot(row), allocated: !!row.allocation, periodId: row.period?.id ?? null,
  entitlement: row.period && { startAt: row.period.startAt, endsAt: periodEnd(row.period) },
  revision: row.period?.subscription.revision ?? null, delivery: row.period?.assignments[0]?.job?.status ?? "NOT_REQUESTED",
});

export const adminReadRoutes: FastifyPluginAsync<{ panel?: AssignmentPanel }> = async (app, { panel }) => {
  app.get("/users", { preHandler: requireAdmin("users:read") }, async req => {
    const { cursor, limit, status, registeredFrom, registeredTo, paidInWindow } = keysetQuery.extend({
      status: userStatus.optional(), registeredFrom: z.iso.datetime().optional(), registeredTo: z.iso.datetime().optional(),
      paidInWindow: z.literal("true").optional(),
    }).parse(req.query);
    if (paidInWindow && !can(adminOf(req).role, "finance:read")) throw new AppError(403, "FORBIDDEN");
    const scope = pageScope("admin-users", { status, registeredFrom, registeredTo, paidInWindow });
    if (Boolean(registeredFrom) !== Boolean(registeredTo) || paidInWindow && !registeredFrom) throw new AppError(400, "INVALID_RANGE");
    let cohort: Prisma.UserWhereInput = { role: "USER" };
    if (registeredFrom && registeredTo) {
      const from = new Date(registeredFrom);
      const to = new Date(registeredTo);
      if (+from >= +to || +to - +from > 366 * 86_400_000 || to > await dbNow(prisma)) throw new AppError(400, "INVALID_RANGE");
      cohort = registrationCohort(from, to, paidInWindow === "true");
    }
    const rows = await prisma.user.findMany({ where: { ...cohort, status, ...keysetWhere(scope, cursor) },
      select: userSelect, orderBy: newestFirst, take: limit + 1 });
    return keysetPage(scope, rows, limit, row => publicUser(row, false));
  });
  app.get("/users/registrations", { preHandler: requireAdmin("users:write") }, async req => {
    const { cursor, limit } = keysetQuery.parse(req.query);
    const scope = "admin-pending-registration";
    const policy = await activationPolicy(prisma);
    const now = await dbNow(prisma);
    const rows = await prisma.pendingRegistration.findMany({ where: { expiresAt: { gt: now }, ...keysetWhere(scope, cursor) },
      orderBy: newestFirst, take: limit + 1, select: { id: true, email: true, createdAt: true, expiresAt: true, passwordHash: true, approvalHash: true } });
    // Count live password claims across pages for just the emails on this page.
    const claims = policy.allowActivationWithoutReference && rows.length ? await prisma.pendingRegistration.groupBy({
      by: ["email"], where: { email: { in: rows.map(row => row.email) }, expiresAt: { gt: now }, passwordHash: { not: null } },
      _count: { _all: true },
    }) : [];
    const counts = new Map(claims.map(group => [group.email, group._count._all]));
    return keysetPage(scope, rows, limit, row => ({
      ...(policy.allowActivationWithoutReference && row.passwordHash && row.approvalHash && {
        activationPolicyVersion: policy.version, multipleClaims: counts.get(row.email) !== 1,
      }),
      id: row.id, email: row.email, createdAt: row.createdAt, expiresAt: row.expiresAt, version: row.createdAt,
      state: !row.passwordHash ? "AWAITING_PASSWORD" : row.approvalHash ? "AWAITING_REVIEW" : "EMAIL_CONFIRMATION",
    }));
  });
  app.post("/users/search", { bodyLimit: 4096, preHandler: requireAdmin("users:read") }, async req => {
    const input = userLookup.parse(req.body);
    if ("query" in input) {
      const { role } = adminOf(req);
      return findCustomers(input.query, can(role, "orders:read"), can(role, "finance:read"));
    }
    const { userId, verifiedEmail } = input;
    const rows = await prisma.user.findMany({
      where: { role: "USER", id: userId, ...(verifiedEmail && { email: verifiedEmail, emailVerifiedAt: { not: null } }) },
      select: userSelect, take: 1,
    });
    return { items: rows.map(row => publicUser(row, false)), nextCursor: null };
  });
  app.get("/users/:id", { preHandler: requireAdmin("users:read") }, async req => {
    const userId = params.parse(req.params).id;
    const row = await prisma.user.findFirst({ where: { id: userId, role: "USER" },
      select: { ...userSelect, subscriptionLinkPolicy: true, emailLoginDisabled: true, identities: { select: { provider: true, providerId: true, verifiedAt: true, passwordHash: true, passwordRecoveryRequired: true } },
        subscription: { select: { id: true, revision: true, legacyUnverified: true, nextBoundaryAt: true,
          panelBinding: { select: bindingSelect },
          holds: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 50, select: {
            id: true, kind: true, createdAt: true, releasedAt: true, source: true, reason: true,
          } },
        } },
        _count: { select: { orders: true, supportCases: true } },
      },
    });
    if (!row) throw missing();
    const staff = can(adminOf(req).role, "users:write");
    const { subscription } = row;
    const summary = await subscriptionOverview(userId);
    const overview = summary.subscription;
    const currentPeriod = overview?.currentPeriod;
    const seen = staff ? await prisma.sessionFamily.findFirst({ where: { userId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { createdAt: true } }) : null;
    const password = row.identities.find(identity => identity.provider === "EMAIL" && (!!identity.passwordHash || identity.passwordRecoveryRequired));
    return { ...publicUser(row, staff),
      identities: row.identities.map(({ provider, verifiedAt }) => ({ provider, verifiedAt })), counts: row._count,
      ...(can(adminOf(req).role, "access:write") && { subscriptionLinkPolicy: row.subscriptionLinkPolicy }),
      ...(staff && { access: { hasPassword: !!password?.passwordHash, passwordRecoveryRequired: !!password?.passwordRecoveryRequired, mailAvailable: emailAvailable && !!env.MAIL_QUEUE_KEY,
        emailResetEligible: row.status === "ACTIVE" && !!row.emailVerifiedAt && !row.emailLoginDisabled && password?.providerId === row.email } }),
      ...(currentPeriod?.kind === "ADMIN" && { administrativePeriod: true }),
      right: overview?.rightStatus ?? "EMPTY",
      ...(staff && { lastSessionAt: seen?.createdAt ?? null }),
      coverage: overview && { termType: overview.termType, endsAt: overview.coverageEndsAt, delivery: overview.delivery.status,
        periodName: currentPeriod?.snapshot?.name ?? null, deviceLimit: currentPeriod?.deviceLimit ?? null },
      ...(!subscription && can(adminOf(req).role, "subscription:initial") && { initialOffer: await initialOffer(prisma, userId, panel) }),
      unlimitedPreset: panel?.accessWrites && overview?.termType === "FINITE" ? unlimitedPreset(new Date(summary.serverTime)) : null,
      subscription: subscription && { id: subscription.id, revision: subscription.revision, canChange: !!panel?.accessWrites, legacy: subscription.legacyUnverified,
        nextBoundaryAt: subscription.nextBoundaryAt,
        binding: subscription.panelBinding && { ...subscription.panelBinding,
          username: staff ? subscription.panelBinding.username : undefined,
          remoteUserId: subscription.panelBinding.remoteUserId?.toString() ?? null },
        holds: subscription.holds.map(({ reason, source, ...hold }) => staff ? { ...hold, reason, source } : hold),
      },
    };
  });
  app.get("/operations/panel-access", { preHandler: requireAdmin("access:write") }, async req => {
    const { cursor, limit, status } = keysetQuery.extend({
      status: z.enum(["QUEUED", "DISPATCHED", "REVIEW", "CONFIRMED", "CANCELED"]).default("REVIEW"),
    }).parse(req.query);
    const scope = pageScope("panel-access", { status });
    const rows = await prisma.panelAccessAction.findMany({ where: { status, ...keysetWhere(scope, cursor) },
      orderBy: newestFirst, take: limit + 1, select: { id: true, userId: true, status: true, kind: true, createdAt: true, updatedAt: true } });
    return keysetPage(scope, rows, limit, row => row);
  });
  app.get("/users/:id/panel-access", { preHandler: requireAdmin("access:write") }, async req => {
    const { id } = params.parse(req.params);
    if (!await prisma.user.findFirst({ where: { id, role: "USER" }, select: { id: true } })) throw missing();
    return panelAccessStatus(prisma, id, panel);
  });
  app.get("/users/:id/panel-devices", {
    preHandler: requireAdmin("access:write"), config: { rateLimit: { max: 12, timeWindow: "1 minute" } },
  }, async req => {
    const { id } = params.parse(req.params);
    if (!await prisma.user.findFirst({ where: { id, role: "USER" }, select: { id: true } })) throw missing();
    return subscriptionDevices(id, panel);
  });
  app.get("/users/:id/notices", { preHandler: requireAdmin("users:write") }, async req => {
    const userId = params.parse(req.params).id;
    if (!await prisma.user.findFirst({ where: { id: userId, role: "USER" }, select: { id: true } })) throw missing();
    return listCustomerNotices(userId, keysetQuery.parse(req.query), "staff");
  });
  app.get("/users/:id/sessions", { preHandler: requireAdmin("users:write") }, async req => {
    const userId = params.parse(req.params).id;
    const { limit, cursor } = keysetQuery.parse(req.query);
    if (!await prisma.user.findFirst({ where: { id: userId, role: "USER" }, select: { id: true } })) throw missing();
    const scope = "admin-customer-sessions:" + userId;
    const rows = await prisma.sessionFamily.findMany({ where: { userId, ...keysetWhere(scope, cursor) },
      select: { id: true, createdAt: true, lastSeenAt: true, expiresAt: true, revokedAt: true, userAgent: true, loginMethod: true, passkeyLogin: true },
      orderBy: newestFirst, take: limit + 1 });
    const now = new Date();
    const page = keysetPage(scope, rows, limit, ({ expiresAt, revokedAt, passkeyLogin, ...row }) =>
      ({ ...row, loginMethod: passkeyLogin ? "PASSKEY" : row.loginMethod, expiresAt, revokedAt, state: revokedAt ? "REVOKED" : expiresAt <= now ? "EXPIRED" : "ACTIVE" }));
    const ips = await sessionIps(userId, page.items.filter(row => row.state === "ACTIVE").map(row => row.id), now);
    return { ...page, items: page.items.map(row => ({ ...row,
      client: sessionClient(row.userAgent), network: sessionNetwork(ips.get(row.id), "session_issue_or_refresh"),
    })) };
  });
  app.get("/users/:id/periods", { preHandler: requireAdmin("users:read") }, async req => {
    const userId = params.parse(req.params).id;
    const { cursor, limit } = keysetQuery.parse(req.query);
    if (!await prisma.user.findFirst({ where: { id: userId, role: "USER" }, select: { id: true } })) throw missing();
    const scope = "admin-periods:" + userId;
    const rows = await prisma.periodGrant.findMany({ where: { subscription: { userId }, ...keysetWhere(scope, cursor) },
      select: periodSelect, orderBy: newestFirst, take: limit + 1 });
    return keysetPage(scope, rows, limit, row => ({ ...row, termType: termType(periodEnd(row)), effectiveEndAt: periodEnd(row) }));
  });
  app.get("/subscriptions", { preHandler: requireAdmin("users:read") }, async req => {
    const { cursor, limit, userId, term } = keysetQuery.extend({
      userId: id.optional(), term: z.enum(["UNLIMITED", "FINITE"]).optional(),
    }).parse(req.query);
    const scope = pageScope("admin-subscriptions", { userId, term });
    const key = keysetBoundary(scope, cursor);
    return prisma.$transaction(async db => {
      const now = await dbNow(db);
      const page = await db.$queryRaw<{ id: string | null; endsAt: Date | null; unlimited: number }[]>`
        WITH terms AS (
          SELECT *, "endsAt" >= ${unlimitedSince()} AS unlimited FROM (${coverage(now, userId)}) c
        ), visible AS (SELECT id, "endsAt" FROM terms
            WHERE ${term ? Prisma.sql`unlimited = ${term === "UNLIMITED"}` : Prisma.sql`TRUE`}
            ${key ? Prisma.sql`AND ("createdAt", id) < (${key.createdAt}, ${key.id})` : Prisma.empty}
            ORDER BY "createdAt" DESC, id DESC LIMIT ${limit + 1})
        SELECT visible.*, totals.unlimited FROM
          (SELECT count(*) FILTER (WHERE unlimited)::int AS unlimited FROM terms) totals
          LEFT JOIN visible ON true`;
      const ends = new Map(page.map(row => [row.id, row.endsAt]));
      const rows = await db.subscription.findMany({
        where: { id: { in: page.flatMap(row => row.id ? [row.id] : []) } },
        select: { id: true, userId: true, revision: true, createdAt: true, legacyUnverified: true, nextBoundaryAt: true,
          panelBinding: { select: { confirmedAt: true, confirmedRevision: true, blockedReason: true } },
          _count: { select: { holds: { where: { releasedAt: null } }, periods: true } },
        }, orderBy: newestFirst,
      });
      return { ...keysetPage(scope, rows, limit, row => ({
        ...row, termType: termType(ends.get(row.id)), endsAt: ends.get(row.id),
      })), unlimitedCount: page[0]!.unlimited };
    }, { isolationLevel: "RepeatableRead" });
  });

  app.get("/orders", { preHandler: requireAdmin("orders:read") }, async req => {
    const { limit, cursor, userId, status, from, to } = keysetQuery.extend({
      userId: id.optional(), status: orderStatus.optional(), from: z.iso.datetime().optional(), to: z.iso.datetime().optional(),
    }).parse(req.query);
    const scope = pageScope("admin-orders", { userId, status, from, to });
    const rows = await prisma.order.findMany({ where: { userId, status, AND: [
      { createdAt: { gte: from, lt: to } }, keysetWhere(scope, cursor),
    ] }, orderBy: newestFirst, take: limit + 1, include: orderInclude });
    return keysetPage(scope, rows, limit, orderDto);
  });
  app.post("/orders/search", { preHandler: requireAdmin("orders:read") }, async req => {
    const { kind, value, merchantAccountId } = z.strictObject({
      kind: z.enum(["ORDER", "MERCHANT_REFERENCE", "TRANSACTION"]),
      value: z.string().trim().min(1).max(200), merchantAccountId: id.optional(),
    }).parse(req.body);
    if (kind !== "ORDER" && !can(adminOf(req).role, "finance:read")) throw new AppError(403, "FORBIDDEN");
    const where: Prisma.OrderWhereInput = kind === "ORDER" ? { id: value } : { payments: { some: {
      accountId: merchantAccountId, ...(kind === "MERCHANT_REFERENCE" ? { merchantReference: value } : { ledger: { some: { movementKey: value } } }),
    } } };
    const rows = await prisma.order.findMany({ where, take: 2, include: orderInclude });
    if (rows.length > 1) throw new AppError(409, "AMBIGUOUS_REFERENCE");
    return { items: rows.map(orderDto), nextCursor: null };
  });
  app.get("/orders/:id", { preHandler: requireAdmin("orders:read") }, async req => {
    const orderId = params.parse(req.params).id;
    const order = await prisma.order.findUnique({ where: { id: orderId }, include: orderInclude });
    if (!order) throw missing();
    const job = order.period?.assignments[0]?.job ??
      await prisma.fulfillmentJob.findUnique({ where: { orderId }, select: jobSelect });
    const [owner, attempts, observations] = await Promise.all([
      prisma.user.findUnique({ where: { id: order.userId }, select: userSelect }),
      prisma.payment.findMany({ where: { orderId }, select: attemptSelect, take: 25, orderBy: newestFirst }),
      job?.assignment ? prisma.panelObservation.findMany({ where: { assignmentId: job.assignment.id },
        orderBy: [{ receivedAt: "desc" }, { id: "desc" }], take: 10, select: observationSelect }) : [],
    ]);
    const finance = can(adminOf(req).role, "finance:read");
    return { ...orderDto(order), owner: owner && publicUser(owner, can(adminOf(req).role, "users:write")),
      allocation: order.allocation && { id: order.allocation.id, createdAt: order.allocation.createdAt,
        ...(finance && { captureId: order.allocation.captureId }) },
      period: order.period && { termType: termType(periodEnd(order.period)), effectiveEndAt: periodEnd(order.period), id: order.period.id, startAt: order.period.startAt, endAt: order.period.endAt, adjustment: order.period.adjustment },
      attempts: attempts.map(({ accountId, reasonCode, ...attempt }) => ({ ...attempt, reasonCode: knownCode(reasonCode), verified: accountId !== null })),
      job: job && jobDto(job), observations: observations.map(observationDto),
    };
  });

  app.get("/orders/:id/finance", { preHandler: requireAdmin("finance:read") }, async req => {
    const orderId = params.parse(req.params).id;
    const { limit, cursor, kind } = keysetQuery.extend({
      kind: z.enum(["attempts", "transactions", "refunds", "disputes"]).default("transactions"),
    }).parse(req.query);
    if (!await prisma.order.findUnique({ where: { id: orderId }, select: { id: true } })) throw missing();
    const scope = pageScope("admin-finance", { orderId, kind });
    if (kind === "attempts") {
      const rows = await prisma.payment.findMany({ where: { orderId, ...keysetWhere(scope, cursor) },
        orderBy: newestFirst, take: limit + 1, select: attemptSelect });
      return keysetPage(scope, rows, limit, row => ({ ...row, reasonCode: knownCode(row.reasonCode) }));
    }
    const rows = await prisma.paymentTransaction.findMany({
      where: { payment: { orderId }, kind: kind === "refunds" ? "REFUND" : kind === "disputes"
        ? { in: ["CHARGEBACK_DEBIT", "CHARGEBACK_REVERSAL"] } : undefined,
        AND: [moveCursor(scope, cursor)] },
      select: movementSelect, orderBy: [{ receivedAt: "desc" }, { id: "desc" }], take: limit + 1,
    });
    return keysetPage(scope, rows.map(row => ({ ...row, createdAt: row.receivedAt })), limit, movementDto);
  });
  app.get("/payments/attempts", { preHandler: requireAdmin("finance:read") }, async req => {
    const { cursor, limit, stuck } = keysetQuery.extend({ stuck: z.literal("true").optional() }).parse(req.query);
    const scope = pageScope("admin-payment-attempts", { stuck });
    const rows = await prisma.$transaction(async db => {
      const settings = stuck && await db.adminOperationalSettings.findUnique({ where: { id: "default" } });
      const filter = stuck ? stuckPayments(await dbNow(db), settings ? settings.paymentLagWarnSeconds : undefined) : {};
      return db.payment.findMany({ where: { ...filter, ...keysetWhere(scope, cursor) },
        select: { ...attemptSelect, orderId: true }, orderBy: newestFirst, take: limit + 1 });
    }, { isolationLevel: "RepeatableRead" });
    return keysetPage(scope, rows, limit, row => ({ ...row, reasonCode: knownCode(row.reasonCode) }));
  });
  app.get("/payments/transactions", { preHandler: requireAdmin("finance:read") }, async req => {
    const { cursor, limit, currency, unallocated } = keysetQuery.extend({
      currency: z.enum(["RUB", "USD", "XTR"]).optional(), unallocated: z.enum(["true", "false"]).optional(),
    }).parse(req.query);
    const scope = pageScope("admin-movements", { currency, unallocated });
    const rows = await prisma.paymentTransaction.findMany({ where: { currency,
      ...(unallocated === "true" && { kind: "CAPTURE", allocation: { is: null } }), ...moveCursor(scope, cursor),
    }, select: movementSelect, orderBy: [{ receivedAt: "desc" }, { id: "desc" }], take: limit + 1 });
    return keysetPage(scope, rows.map(row => ({ ...row, createdAt: row.receivedAt })), limit, movementDto);
  });
  app.get("/payments/cases", { preHandler: requireAdmin("finance:read") }, async req => {
    const { limit, cursor, status } = keysetQuery.extend({ status: z.enum(["OPEN", "INVESTIGATING", "RESOLVED"]).optional() }).parse(req.query);
    const scope = pageScope("admin-payment-cases", { status });
    const rows = await prisma.paymentCase.findMany({ where: { status, ...keysetWhere(scope, cursor) },
      select: { id: true, kind: true, status: true, priority: true, createdAt: true, updatedAt: true, nextCheckAt: true },
      orderBy: newestFirst, take: limit + 1 });
    return keysetPage(scope, rows, limit, row => ({ ...row, version: row.updatedAt }));
  });
  app.get("/payments/cases/:id", { preHandler: requireAdmin("finance:read") }, async req => {
    const caseId = params.parse(req.params).id;
    const row = await prisma.paymentCase.findUnique({ where: { id: caseId }, select: {
      id: true, kind: true, status: true, priority: true, createdAt: true, updatedAt: true, nextCheckAt: true,
      history: true,
    } });
    if (!row) throw missing();
    const history = z.array(z.object({ status: z.string(), at: z.string().optional() })).safeParse(row.history);
    return { ...row, version: row.updatedAt, history: history.success ? history.data.slice(-50) : [] };
  });
  app.get("/jobs/:id", { preHandler: requireAdmin("jobs:read") }, async req => {
    const jobId = params.parse(req.params).id;
    const row = await prisma.fulfillmentJob.findUnique({ where: { id: jobId }, select: jobSelect });
    if (!row) throw missing();
    const observations = row.assignment ? await prisma.panelObservation.findMany({
      where: { assignmentId: row.assignment.id }, orderBy: [{ receivedAt: "desc" }, { id: "desc" }], take: 50, select: observationSelect,
    }) : [];
    return { ...jobDto(row), observations: observations.map(observationDto) };
  });
};

const moveCursor = (scope: string, cursor: string | undefined) => {
  const filter = keysetWhere(scope, cursor);
  return filter.OR ? {
    OR: filter.OR.map(({ createdAt, id }) => ({ receivedAt: createdAt, id })),
  } : {};
};

export const adminJobsReadRoutes: FastifyPluginAsync = async app => {
  app.get("/jobs", { preHandler: requireAdmin("jobs:read") }, async req => {
    const { limit, cursor, status, userId, orderId, revision, overdue } = keysetQuery.extend({
      status: jobStatus.optional(), userId: id.optional(), orderId: id.optional(),
      revision: z.coerce.number().int().min(1).optional(), overdue: z.enum(["true", "false"]).optional(),
    }).parse(req.query);
    const scope = pageScope("admin-jobs", { status, userId, orderId, revision, overdue });
    const filters: Prisma.FulfillmentJobWhereInput[] = [keysetWhere(scope, cursor)];
    if (userId) filters.push({ OR: [{ order: { userId } }, { assignment: { subscription: { userId } } }] });
    if (orderId) filters.push({ OR: [{ orderId }, { assignment: { grant: { orderId } } }] });
    if (revision !== undefined) filters.push({ assignment: { revision } });
    const rows = await prisma.$transaction(async db => {
      if (overdue === "true") {
        const settings = await db.adminOperationalSettings.findUnique({ where: { id: "default" } });
        filters.push(overdueJobs(await dbNow(db), settings?.fulfillmentLagWarnSeconds));
      }
      return db.fulfillmentJob.findMany({ where: { status: status as JobStatus | undefined, AND: filters },
        select: jobSelect, orderBy: newestFirst, take: limit + 1 });
    }, { isolationLevel: "RepeatableRead" });
    return keysetPage(scope, rows, limit, jobDto);
  });
};

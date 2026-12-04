import { randomUUID } from "node:crypto";
import { beforeEach, expect, it } from "vitest";
import { env } from "../../config/env";
import { prisma } from "../../lib/prisma";
import { resetDatabase } from "../../test/db";
import { createUser } from "../../test/factories";
import { openCase, replyToCase } from "../support/support.service";
import { as, buildTestAdminApp, createEnrolledAdmin } from "./admin.test-helpers";

beforeEach(resetDatabase);

it("counts the whole permitted stream and reads a case snapshot only for the current employee", async () => {
  const app = await buildTestAdminApp();
  try {
    const first = await createEnrolledAdmin("support-reader-one@example.invalid", "SUPPORT");
    const second = await createEnrolledAdmin("support-reader-two@example.invalid", "ADMIN");
    const owner = await createUser();
    const privateText = "PRIVATE FIXTURE MESSAGE";
    const { case: ticket } = await openCase(owner.id, randomUUID(), { subject: privateText, message: privateText, category: "GENERAL" });
    await replyToCase(owner.id, ticket.id, randomUUID(), "Follow-up");
    await prisma.supportCase.update({ where: { id: ticket.id }, data: { priority: "URGENT" } });
    await prisma.supportEvent.create({ data: { caseId: ticket.id, author: "STAFF", fromStatus: "OPEN", toStatus: "OPEN", customerVisible: false } });
    const viewer = as(app, first.sessionToken);
    const colleague = as(app, second.sessionToken);

    expect((await app.inject({ url: "/api/notifications" })).statusCode).toBe(401);
    const loaded = await viewer.get("/api/notifications?limit=1");
    expect(loaded.statusCode).toBe(200);
    expect(loaded.headers["cache-control"]).toBe("no-store");
    expect(loaded.body).not.toContain(privateText);
    const page = loaded.json();
    expect(page.unreadCount).toBe(2);
    expect(page.items).toMatchObject([{ kind: "CUSTOMER_REPLY", destination: "/support/" + ticket.id, priority: "URGENT" }]);
    expect((await colleague.get("/api/notifications?cursor=" + encodeURIComponent(page.nextCursor))).statusCode).toBe(400);
    const older = await viewer.get("/api/notifications?cursor=" + encodeURIComponent(page.nextCursor));
    expect(older.json().items[0].kind).toBe("CREATED");
    const cursorEvent = page.items[0].id;
    const results = await Promise.all([viewer.post("/api/notifications/read", { id: cursorEvent }),
      replyToCase(owner.id, ticket.id, randomUUID(), "New reply after snapshot")]);
    expect(results[0].statusCode).toBe(204);
    expect((await viewer.get("/api/notifications")).json().unreadCount).toBe(1);
    expect((await colleague.get("/api/notifications")).json().unreadCount).toBe(3);
    const historical = await prisma.supportEvent.create({ data: {
      caseId: ticket.id, author: "CUSTOMER", fromStatus: "OPEN", toStatus: "OPEN", createdAt: new Date(+new Date(ticket.createdAt) - 1),
    } });
    expect((await colleague.get("/api/notifications")).json().items.find((row: { id: string }) => row.id === historical.id).kind).toBe("SUPPORT_EVENT");
    expect((await app.inject({ method: "POST", url: "/api/notifications/read", headers: { origin: env.WEB_ORIGIN },
      cookies: { vpn_admin: first.sessionToken }, payload: { id: cursorEvent } })).statusCode).toBe(403);
  } finally { await app.close(); }
});

it("lists a bounded page with an exact count on 25,000 support events", async () => {
  const app = await buildTestAdminApp();
  try {
    const staff = await createEnrolledAdmin("notification-scale@example.invalid", "SUPPORT");
    const owner = await createUser();
    const { case: ticket } = await openCase(owner.id, randomUUID(), { subject: "Fixture", message: "Fixture", category: "GENERAL" });
    await prisma.$executeRaw`
      INSERT INTO "SupportEvent" (id, "caseId", author, "fromStatus", "toStatus", "createdAt")
      SELECT gen_random_uuid()::text, ${ticket.id}, 'CUSTOMER', 'OPEN', 'OPEN',
        CURRENT_TIMESTAMP - (n || ' seconds')::interval FROM generate_series(1, 25000) n`;
    const started = performance.now();
    const response = await as(app, staff.sessionToken).get("/api/notifications?limit=20");
    const elapsed = performance.now() - started;
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ unreadCount: 25_001 });
    expect(response.json().items).toHaveLength(20);
    console.info("Support notification count + first page on 25001 events:", Math.round(elapsed), "ms");
  } finally { await app.close(); }
});

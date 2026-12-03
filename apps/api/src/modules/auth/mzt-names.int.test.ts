import { beforeEach, expect, it } from "vitest";
import { buildApp } from "../../app";
import { env } from "../../config/env";
import { prisma } from "../../lib/prisma";
import { resetDatabase } from "../../test/db";
import { createUser } from "../../test/factories";
import { mockPanel } from "../../test/revision-panel";
import { loginWithProfile } from "../oauth/oauth.service";
import { createSession } from "./session.service";

beforeEach(resetDatabase);
const origin = { origin: env.WEB_ORIGIN };

it("serializes case-insensitive signup claims and releases expired reservations", async () => {
  const app = await buildApp();
  try {
    const register = (email: string, name: string) => app.inject({ method: "POST", url: "/api/auth/register", headers: origin,
      payload: { email, name, password: "fixture-permanent-password" } });
    const responses = await Promise.all([register("one@example.invalid", "Roman"), register("two@example.invalid", "ROMAN")]);
    expect(responses.map(response => response.statusCode).sort()).toEqual([202, 409]);
    expect(await prisma.mztName.count()).toBe(1);
    await prisma.pendingRegistration.updateMany({ data: { expiresAt: new Date(0) } });
    await prisma.mztName.updateMany({ data: { expiresAt: new Date(0) } });
    expect((await register("three@example.invalid", "roman")).statusCode).toBe(202);
    expect(await prisma.mztName.findUnique({ where: { key: "roman" } })).toMatchObject({ name: "roman" });
  } finally { await app.close(); }
});

it("resumes OAuth name onboarding and gates commerce until the name is finalized", async () => {
  const profile = { email: null, emailVerified: false, providerId: "424224242" };
  const user = await loginWithProfile("TELEGRAM", profile);
  expect((await loginWithProfile("TELEGRAM", profile)).id).toBe(user.id);
  const app = await buildApp();
  const token = (await createSession(user, { loginMethod: "TELEGRAM" })).accessToken;
  const cookies = { vpn_at: token };
  try {
    expect((await app.inject({ url: "/api/auth/me", cookies })).json().user).toMatchObject({ mztNameRequired: true, mztName: null });
    expect((await app.inject({ url: "/api/orders", cookies })).json().error.code).toBe("MZT_NAME_REQUIRED");
    const set = (name: string) => app.inject({ url: "/api/auth/me/name", method: "POST", headers: origin, cookies, payload: { name } });
    await prisma.adminOperationalSettings.create({ data: { id: "default", telegramRegistrationEnabled: false } });
    expect((await set("Roman")).json().error.code).toBe("REGISTRATION_CLOSED");
    expect(await prisma.mztName.count()).toBe(0);
    await prisma.adminOperationalSettings.update({ where: { id: "default" }, data: { telegramRegistrationEnabled: true } });
    expect((await set("Roman")).json()).toEqual({ name: "Roman" });
    expect((await app.inject({ url: "/api/orders", cookies })).statusCode).toBe(200);
    expect((await set("Another")).json().error.code).toBe("MZT_NAME_FIXED");
    await expect(prisma.mztName.update({ where: { key: "roman" }, data: { name: "ROMAN" } })).rejects.toThrow();
  } finally { await app.close(); }
});

it("checks panel ownership separately and retains a pre-existing VPN username", async () => {
  const fixture = mockPanel();
  const user = await createUser();
  const subscription = await prisma.subscription.create({ data: { userId: user.id } });
  await prisma.panelBinding.create({ data: {
    subscriptionId: subscription.id, panelInstance: fixture.panel.instance, origin: fixture.panel.origin,
    username: "Artem", marker: "fixture", remoteUserId: 10n,
  } });
  fixture.panel.findUser.mockRejectedValue(new Error("Unavailable"));
  const app = await buildApp({ panel: fixture.panel });
  try {
    const availability = await app.inject({ method: "POST", url: "/api/auth/name/availability", headers: origin, payload: { name: "Artem77" } });
    expect(availability.json().error.code).toBe("MZT_NAME_PANEL_UNAVAILABLE");
    const { accessToken } = await createSession(user, {});
    const response = await app.inject({ method: "POST", url: "/api/auth/me/name", headers: origin,
      cookies: { vpn_at: accessToken }, payload: { name: "Artem77" } });
    expect(response.statusCode).toBe(200);
    expect(await prisma.panelBinding.findUnique({ where: { subscriptionId: subscription.id } })).toMatchObject({ username: "Artem" });
  } finally { await app.close(); }
});

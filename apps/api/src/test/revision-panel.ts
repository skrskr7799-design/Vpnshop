import type { PrismaClient } from "@prisma/client";
import { dbNow } from "../modules/commerce/offers";
import { randomUUID } from "node:crypto";
import { vi } from "vitest";
import type { AbsoluteProfile, AssignmentPanel, ContactSearch, PanelUser } from "../modules/remnawave/remnawave.assignment";
import type { PanelContacts } from "../modules/remnawave/remnawave.client";
import { RemnawaveError } from "../modules/remnawave/remnawave.errors";

export const paidScope = () => ({ instance: "staging-test", origin: "https://panel.example.invalid",
  squad: "11111111-1111-4111-8111-111111111111", enabled: true, accepted: true, commandId: randomUUID(), version: 1 });

export const secret = "https://links.example.invalid/sub/private-credential";

export function mockPanel() {
  let remote: PanelUser | null = null;
  const setProfile = (profile: AbsoluteProfile) => {
    if (!remote) throw new Error("Missing fixture");
    remote = { ...remote, ...profile, status: remote.status === "DISABLED" ? "DISABLED" : "ACTIVE" };
  };
  const panel = {
    allowedSquads: [paidScope().squad], contractCurrent: () => true,
    instance: "staging-test", origin: "https://panel.example.invalid", timeoutMs: 20, importExtensions: false as boolean,
    findUsersByContact: vi.fn(async (field: keyof PanelContacts, value: string): Promise<ContactSearch> => {
      // The entire synthetic directory consists of at most one visible row.
      const users = remote && String(remote[field]) === value ? [structuredClone(remote)] : [];
      return { users, total: users.length, evidence: { scope: "complete-exact-identity",
        instance: "staging-test", origin: "https://panel.example.invalid", field, value } };
    }),
    findUser: vi.fn(async (_username: string) => remote && structuredClone(remote)),
    readBack: vi.fn(async (_id: number) => remote && structuredClone(remote)),
    createUser: vi.fn(async (username: string, marker: string, profile: AbsoluteProfile, contacts?: PanelContacts) => {
      if (remote) throw new RemnawaveError("rejected", 400, "Duplicate", "A019");
      remote = { id: 922, username, marker, status: "ACTIVE", ...profile, ...(contacts && { email: contacts.email ?? null, telegramId: contacts.telegramId ?? null }) };
    }),
    updateAbsoluteProfile: vi.fn(async (_id: number, profile: AbsoluteProfile) => setProfile(profile)),
    disableUser: vi.fn(async (_id: number) => { remote!.status = "DISABLED"; }),
    enableUser: vi.fn(async (_id: number) => { remote!.status = "ACTIVE"; }),
    getSubscriptionLink: vi.fn(async (_id: number) => remote && { user: structuredClone(remote), url: secret }),
  } satisfies AssignmentPanel;
  return { panel, setProfile, get current() { return remote; }, change(user: PanelUser | null) { remote = user; } };
}

// Only this isolated directory can attest a negative username read.
export function initialPanel(fixture: ReturnType<typeof mockPanel>, squad: string) {
  return {
    ...fixture.panel, allowedSquads: [squad], contractCurrent: (): boolean => true,
    accessWrites: { assertSupported: vi.fn(), rotate: vi.fn(), unlink: vi.fn(), readRotation: vi.fn() },
    async findUser(username: string, absent?: Parameters<AssignmentPanel["findUser"]>[1]) {
      const row = await fixture.panel.findUser(username);
      if (!row) absent?.({ scope: "exact-username", username, origin: fixture.panel.origin, instance: fixture.panel.instance });
      return row;
    },
  } satisfies AssignmentPanel;
}

export async function paidOrder(prisma: PrismaClient, user: { id: string }, deviceLimit: number) {
  const merchant = await prisma.merchantAccount.create({ data: { provider: "PLATEGA", environment: "MOCK", merchant: randomUUID() } });
  const plan = await prisma.plan.create({ data: { code: randomUUID(), name: "Fixture", deviceLimit } });
  const price = await prisma.planPrice.create({ data: { planId: plan.id, durationMonths: 1, currency: "RUB", amount: 100 } });
  const createdAt = await dbNow(prisma);
  const version = await prisma.offerVersion.create({ data: {
    planPriceId: price.id, name: plan.name, amount: price.amount, currency: price.currency, durationMonths: 1,
    version: 1, deviceLimit, publishedAt: createdAt,
  } });
  const order = await prisma.order.create({ data: {
    userId: user.id, planId: plan.id, offerVersionId: version.id, checkoutKeyHash: randomUUID(), checkoutPolicyVersion: 1,
    currency: price.currency, amount: price.amount, deviceLimit, durationMonths: 1, createdAt, expiresAt: new Date(+createdAt + 1_800_000),
  } });
  const payment = await prisma.payment.create({ data: {
    orderId: order.id, provider: merchant.provider, accountId: merchant.id, merchantReference: randomUUID(),
    requestKeyHash: randomUUID(), externalId: randomUUID(), expiresAt: order.expiresAt, channel: "SBP",
    currency: order.currency, amount: order.amount, status: "PROCESSING",
  } });
  return { merchant, payment, order, version };
}

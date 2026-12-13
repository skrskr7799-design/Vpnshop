import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { vi } from "vitest";
import type { AssignmentPanel, PanelUser } from "../modules/remnawave/remnawave.assignment";
import { supportsPanel } from "../modules/remnawave/remnawave.compat";
import { mockPanel } from "./revision-panel";

export const legacySquad = "11111111-1111-4111-8111-111111111111";
export const subject = 983381;
export function legacyDirectory() {
  const fixture = mockPanel();
  const profile: PanelUser = { id: 901, username: "old_user", marker: null, tag: null, status: "ACTIVE",
    createdAt: new Date("2024-01-01T00:00:00Z"), expiresAt: new Date(Date.now() + 86400000),
    deviceLimit: 3, squads: [legacySquad], email: null, telegramId: subject };
  fixture.change(profile);
  const policy = { commandId: randomUUID(), version: 1, since: new Date(Date.now() - 10000).toISOString(),
    instance: fixture.panel.instance, origin: fixture.panel.origin, squads: [legacySquad] };
  const state = { version: "3.4.11", complete: true, provenance: true, duplicate: false, ready: true };
  const panel = {
    ...fixture.panel, allowedSquads: [legacySquad, "22222222-2222-4222-8222-222222222222"],
    importExtensions: true, contractCurrent: () => state.ready,
    readUsersPage: vi.fn(async () => ({ users: [profile], total: 1 })),
    updateContacts: vi.fn(async () => {}), getUserDevices: vi.fn(async () => ({ devices: [], total: 0 })),
    accessWrites: { assertSupported: vi.fn(async () => {}), rotate: vi.fn(async () => {}),
      unlink: vi.fn(async () => {}), readRotation: vi.fn(async () => null) },
    async openIdentitySearch(guard) {
      await guard();
      if (!supportsPanel(state.version, "identityStream")) return undefined;
      return async (field, value) => {
        await guard();
        const result = await fixture.panel.findUsersByContact(field, value);
        if (state.duplicate && result.users.length) {
          result.users.push({ ...profile, id: 902 });
          result.total++;
        }
        if (state.provenance && result.evidence && profile.createdAt) result.evidence.legacy = {
          policyId: policy.commandId, createdAt: profile.createdAt.toISOString(), remoteId: profile.id,
        };
        return state.complete ? result : { users: result.users, total: result.total };
      };
    },
  } satisfies AssignmentPanel;
  const mutations = () => [panel.createUser, panel.updateAbsoluteProfile, panel.disableUser, panel.enableUser,
    panel.updateContacts, panel.accessWrites.rotate, panel.accessWrites.unlink].map(fn => fn.mock.calls.length);
  async function prepare(db: Prisma.TransactionClient, userId: string) {
    await db.authIdentity.create({ data: { userId, provider: "TELEGRAM", providerId: String(subject), verifiedAt: new Date() } });
    await db.adminOperationalSettings.upsert({ where: { id: "default" },
      create: { id: "default", version: 1, legacyAdoption: policy }, update: { legacyAdoption: policy, version: 1 } });
    return db.panelInventory.create({ data: { panelOrigin: policy.origin, panelInstance: policy.instance } });
  }
  return { fixture, profile, policy, panel, state, mutations, prepare };
}

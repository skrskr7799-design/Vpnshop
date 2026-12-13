import { vi } from "vitest";
import type { AbsoluteProfile, AssignmentPanel, ContactSearch, PanelUser } from "../modules/remnawave/remnawave.assignment";
import type { PanelContacts } from "../modules/remnawave/remnawave.client";
import { RemnawaveError } from "../modules/remnawave/remnawave.errors";

export const secret = "https://links.example.invalid/sub/private-credential";

export function mockPanel() {
  let remote: PanelUser | null = null;
  const setProfile = (profile: AbsoluteProfile) => {
    if (!remote) throw new Error("Missing fixture");
    remote = { ...remote, ...profile, status: remote.status === "DISABLED" ? "DISABLED" : "ACTIVE" };
  };
  const panel = {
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

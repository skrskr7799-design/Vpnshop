import { createHash } from "node:crypto";
import { z } from "zod";
import { RemnawaveError } from "./remnawave.errors";
import { supportsPanel } from "./remnawave.compat";
import type { PanelContacts, RemnawaveClient } from "./remnawave.client";
import type { RemnawaveUserStatus } from "./remnawave.schemas";

export type PanelUser = {
  createdAt?: Date;
  adoptionDigest?: string;
  id: number;
  username: string;
  marker: string | null;
  status: RemnawaveUserStatus;
  expiresAt: Date;
  deviceLimit: number | null;
  squads: string[];
  email?: string | null;
  telegramId?: number | null;
  tag?: string | null;
};

export type AbsoluteProfile = { expiresAt: Date; deviceLimit: number | null; squads: string[] };

export type ContactSearch = {
  users: PanelUser[];
  total: number;
  // Only an adapter with independently established exact filtering, complete visibility
  // and legacy coverage for this identifier may attest this. Never copy from wire JSON.
  evidence?: {
    scope: "complete-exact-identity";
    // Independent attestation of provenance, generation stability and operational race controls.
    legacy?: { remoteId: number; createdAt: string; policyId: string };
    instance: string;
    origin: string;
    field: keyof PanelContacts;
    value: string;
  };
};

export type UsernameAbsence = { scope: "exact-username"; instance: string; origin: string; username: string };

export interface AssignmentPanel {
  instance: string;
  origin: string;
  timeoutMs: number;
  allowedSquads?: readonly string[];
  contractCurrent?(): boolean;
  // Negative username evidence must come from the same read. Live visibility is unverified.
  findUser(username: string, absent?: (evidence: UsernameAbsence) => void): Promise<PanelUser | null>;
  readBack(id: number): Promise<PanelUser | null>;
  createUser(username: string, marker: string, profile: AbsoluteProfile, contacts?: PanelContacts): Promise<void>;
  updateContacts?(id: number, contacts: PanelContacts): Promise<void>;
  updateAbsoluteProfile(id: number, profile: AbsoluteProfile, changeLimit?: boolean): Promise<void>;
  disableUser(id: number): Promise<void>;
  enableUser(id: number): Promise<void>;
  readUsersPage?(offset: number, limit: number): Promise<{ users: PanelUser[]; total: number }>;
  openIdentitySearch?(guard: () => Promise<void>, progress?: () => void): Promise<((field: keyof PanelContacts, value: string) => Promise<ContactSearch>) | undefined>;
  searchVisibleContacts?(field: keyof PanelContacts, value: string, guard: () => Promise<void>, progress?: () => void): Promise<PanelUser[]>;
  findUsersByContact?(field: "email" | "telegramId", value: string): Promise<ContactSearch>;
  importExtensions?: boolean;
  syncIntervalMs?: number;
  inventoryIntervalMs?: number;
  discoveryTag?: string;
  getUserDevices?(id: number): ReturnType<RemnawaveClient["getUserDevices"]>;
  accessWrites?: {
    assertSupported(): Promise<void>;
    rotate(id: number, replacement: string): Promise<void>;
    unlink(id: number, hwid?: string): Promise<void>;
    readRotation(id: number): Promise<{ user: PanelUser; shortUuid: string } | null>;
  };
  getSubscriptionLink(id: number): Promise<{ user: PanelUser; url: string } | null>;
}

type User = NonNullable<Awaited<ReturnType<RemnawaveClient["getUserById"]>>>;
export const normalizePanelUser = (user: User): PanelUser => ({
  // Rotating credentials are compared across adoption reads only. Never persist the raw values.
  ...(user.shortUuid && z.uuid().safeParse(user.vlessUuid).success && user.externalSquadUuid !== undefined &&
    user.email !== undefined && user.telegramId !== undefined && {
    adoptionDigest: createHash("sha256").update(JSON.stringify([user.shortUuid, user.vlessUuid, user.externalSquadUuid])).digest("hex"),
  }),
  createdAt: user.createdAt, id: user.id, username: user.username, marker: user.description ?? null, status: user.status,
  expiresAt: user.expireAt, deviceLimit: user.hwidDeviceLimit, email: user.email, telegramId: user.telegramId, tag: user.tag,
  squads: user.activeInternalSquads.map(squad => squad.uuid.toLowerCase()).sort(),
});

export function assignmentPanel(client: RemnawaveClient, installation: {
  instance: string; origin: string; linkOrigin: string; timeoutMs: number; allowedSquads?: readonly string[]; accessWrites?: boolean; contactWrites?: boolean; allowAdoption?: boolean; importExtensions?: boolean; syncIntervalMs?: number; inventoryIntervalMs?: number; discoveryTag?: string;
}): AssignmentPanel {
  client.assertInstallation(installation);
  return {
    instance: installation.instance, origin: installation.origin, timeoutMs: installation.timeoutMs,
    allowedSquads: installation.allowedSquads,
    contractCurrent: () => client.readiness?.current() ?? true,
    inventoryIntervalMs: installation.inventoryIntervalMs,
    syncIntervalMs: installation.syncIntervalMs,
    importExtensions: installation.importExtensions,
    discoveryTag: installation.discoveryTag,
    async searchVisibleContacts(field, value, guard, progress) {
      await guard();
      if (!(client.readiness ? client.readiness.current("identityStream") : await client.supportsIdentityStream()))
        throw new RemnawaveError("invalid_response", null, "Unsupported contact lookup");
      // 3.4.11 contains uses ILIKE for email and CAST(telegram_id AS TEXT) LIKE for Telegram.
      const matches: PanelUser[] = [];
      const size = 50;
      let total: number | undefined;
      let previous = Infinity;
      for (let start = 0; start < 500; start += size) {
        await guard();
        if (start > 0) progress?.();
        const page = await client.findUsersByContact(field, value, { start, size });
        total ??= page.total;
        if (total !== page.total || page.users.length !== Math.min(size, total - start)) break;
        for (const row of page.users) {
          if (row.id >= previous || row[field] == null) throw new RemnawaveError("invalid_response", null, "Unstable contact page");
          previous = row.id;
          if ((field === "email" ? row.email!.toLowerCase() : String(row.telegramId)) === value)
            matches.push(normalizePanelUser(row));
        }
        if (start + page.users.length === total) return matches;
      }
      throw new RemnawaveError("invalid_response", null, "Incomplete contact pages");
    },
    async openIdentitySearch(guard, progress) {
      await guard();
      if (!await client.supportsIdentityStream()) return undefined;
      return async (field, value) => {
        const users = await client.streamContact(field, value, guard, progress);
        // Traversal is complete for visible rows only. No attestation of legacy coverage.
        return { users: users.map(normalizePanelUser), total: users.length };
      };
    },
    ...(installation.allowAdoption && installation.discoveryTag && {
      async findUsersByContact(field, value) {
        // contains, first ten rows only. Even total=0 cannot attest identity coverage.
        const result = await client.findUsersByContact(field, value);
        return { total: result.total, users: result.users.map(normalizePanelUser) };
      },
    }),
    async readUsersPage(offset, limit) {
      const result = await client.getUsersPage(offset, limit);
      return { total: result.total, users: result.users.map(normalizePanelUser) };
    },
    async findUser(username, absent) {
      const user = await client.getUserByUsername(username, absent ? true : undefined);
      return user ? normalizePanelUser(user) : null;
    },
    async readBack(id) {
      const user = await client.getUserById(id);
      return user ? normalizePanelUser(user) : null;
    },
    async createUser(username, marker, profile, contacts) {
      if (profile.deviceLimit === null || profile.deviceLimit <= 0 || profile.squads.length !== 1)
        throw new Error("Invalid initial profile");
      await client.createUser({ username, description: marker, expireAt: profile.expiresAt,
        hwidDeviceLimit: profile.deviceLimit, activeInternalSquads: profile.squads, ...(installation.contactWrites && contacts) });
    },
    async updateAbsoluteProfile(id, profile, changeLimit = false) {
      await client.updateUser({ id, expireAt: profile.expiresAt,
        ...(changeLimit && { hwidDeviceLimit: profile.deviceLimit }) });
    },
    ...(installation.contactWrites && { async updateContacts(id: number, contacts: PanelContacts) {
      await client.updateUser({ id, ...contacts });
    } }),
    disableUser: id => client.setEnabled(id, false),
    enableUser: id => client.setEnabled(id, true),
    getUserDevices: id => client.getUserDevices(id),
    ...(installation.accessWrites ? { accessWrites: {
      async assertSupported() {
        if (!supportsPanel((await client.getMetadata()).version, "access")) throw new Error("PANEL_ACCESS_CONTRACT");
      },
      rotate: (id: number, replacement: string) => client.revokeSubscriptionForStaging(id, replacement),
      unlink: (id: number, hwid?: string) => client.deleteDevicesForStaging(id, hwid),
      async readRotation(id: number) {
        const user = await client.getUserById(id);
        return user ? { user: normalizePanelUser(user), shortUuid: user.shortUuid } : null;
      },
    } } : {}),
    async getSubscriptionLink(id) {
      const user = await client.getUserById(id);
      if (!user) return null;
      const url = new URL(user.subscriptionUrl);
      if (url.protocol !== "https:" || url.origin !== installation.linkOrigin || url.username || url.password) {
        throw new Error("PANEL_LINK_ORIGIN");
      }
      return { user: normalizePanelUser(user), url: url.href };
    },
  };
}

export function matchesProfile(user: PanelUser, profile: AbsoluteProfile) {
  return user.expiresAt.getTime() === profile.expiresAt.getTime() && user.deviceLimit === profile.deviceLimit &&
    JSON.stringify([...new Set(user.squads)].sort()) === JSON.stringify([...new Set(profile.squads)].sort());
}


// A longer observed expiry does not grant additional commercial entitlement.
export function coversProfile(user: PanelUser, profile: AbsoluteProfile) {
  return +user.expiresAt >= +profile.expiresAt && matchesProfile(user, { ...profile, expiresAt: user.expiresAt });
}

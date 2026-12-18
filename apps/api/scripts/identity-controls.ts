// Offline-built, owner-run probe. No arbitrary search terms or coverage attestations.
import { RemnawaveClient } from "../src/modules/remnawave/remnawave.client";
import { RemnawaveError } from "../src/modules/remnawave/remnawave.errors";
import { USER_STATUSES } from "../src/modules/remnawave/remnawave.schemas";

export async function identityControls(client: RemnawaveClient) {
  let stage = "metadata";
  try {
    if (!await client.supportsIdentityStream()) return "CONTRACT_UNCONFIRMED";
    const ids = new Set<number>();
    const telegramId = 9000000000001;
    const lower = "rpi03@example.invalid";
    const mixed = "Rpi03@example.invalid";
    const controls = [];
    for (const status of USER_STATUSES) {
      const username = "rpi03_" + status.toLowerCase();
      stage = "by-username";
      const user = await client.getUserByUsername(username);
      if (!user || user.username !== username || user.status !== status || ids.has(user.id) ||
          user.email !== (status === "EXPIRED" ? mixed : lower) || user.telegramId !== telegramId)
        return "CONTROL_MISMATCH";
      stage = "by-id";
      const same = await client.getUserById(user.id);
      if (!same || same.id !== user.id || same.username !== username || same.email !== user.email ||
          same.telegramId !== telegramId || same.status !== status) return "CONTROL_CHANGED";
      ids.add(user.id);
      controls.push(user);
    }
    stage = "stream";
    for (const [field, value] of [["email", lower], ["email", mixed], ["telegramId", String(telegramId)]] as const) {
      const expected = controls.filter(u => String(u[field]) === value);
      const rows = await client.streamContact(field, value, async () => {});
      if (rows.length !== expected.length || !expected.every(u => rows.some(r => r.id === u.id &&
          r.username === u.username && r.email === u.email && r.telegramId === u.telegramId && r.status === u.status)))
        return "LOOKUP_INCOMPLETE";
    }
    stage = "negative-control";
    if (await client.getUserByUsername("rpi03_unused")) return "CONTROL_MISMATCH";
    return "CONTROLS_MATCH_ONLY";
  } catch (e) {
    if (e instanceof RemnawaveError && e.kind === "unauthorized") return "AUTH_DENIED_" + stage;
    return "LOOKUP_INCOMPLETE_" + stage;
  }
}

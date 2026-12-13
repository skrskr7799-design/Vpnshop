import type { Logger } from "../../lib/log";
import type { RemnawaveClient } from "./remnawave.client";

// Reviewed API surfaces only. Neither live evidence nor authorization to issue a profile.
// 3.4.9 / .10 share the Stream source, but only .11 has the accepted exact lookup fixtures.
const baseline = { revision: true, access: true, identityStream: false };
const contracts = {
  "3.4.9": baseline,
  "3.4.10": baseline,
  "3.4.11": { ...baseline, identityStream: true },
};
type Capability = keyof typeof baseline;

export function supportsPanel(version: string, capability: Capability) {
  return Object.hasOwn(contracts, version) && contracts[version as keyof typeof contracts][capability];
}

type Probe = Pick<RemnawaveClient, "getMetadata" | "listInternalSquads">;

// One cache per immutable staging connection. A new origin, instance, credential
// or squad configuration constructs a fresh client. No cross-installation reuse.
export function panelReadiness(client: Probe, squads: readonly string[]) {
  let verified: string | undefined;
  let deadline = 0;
  let checking = false;
  let observed: string | undefined;
  const current = (capability: Capability = "revision") =>
    verified !== undefined && performance.now() < deadline && supportsPanel(verified, capability);

  // A secondary metadata probe (access or lookup) may revoke, never grant or extend.
  function observe(version?: string) {
    observed = version;
    if (verified !== undefined && verified !== version) {
      verified = undefined;
      deadline = 0;
    }
  }

  async function check(log: Pick<Logger, "warn">) {
    if (checking) return false;
    if (performance.now() < deadline) return current();
    checking = true;
    verified = undefined;
    let reasonCode = "PANEL_CHECK_UNAVAILABLE";
    try {
      const { version } = await client.getMetadata();
      if (!supportsPanel(version, "revision")) {
        reasonCode = "PANEL_CONTRACT_MISMATCH";
        return false;
      }
      observed = version;
      const known = await client.listInternalSquads();
      if (observed !== version) return false;
      if (!squads.every(id => known.some(squad => squad.uuid.toLowerCase() === id))) {
        reasonCode = "PANEL_SQUAD_UNKNOWN";
        return false;
      }
      verified = version;
      return true;
    } catch {
      return false;
    } finally {
      checking = false;
      deadline = performance.now() + (verified ? 5 * 60_000 : 60_000);
      if (!verified) log.warn({ reasonCode }, "Remnawave operations paused");
    }
  }

  return { check, current, observe, get version() { return current() ? verified : undefined; } };
}

// Startup diagnostics never grant a worker admission.
export async function checkPanelCompatibility(client: Probe, log: Logger, internalSquadUuids: string[]): Promise<void> {
  try {
    const { version } = await client.getMetadata();
    if (supportsPanel(version, "revision")) {
      log.info({ version }, "Remnawave: версия панели совместима");
    } else {
      log.warn({ reasonCode: "PANEL_CONTRACT_MISMATCH" }, "Remnawave: контракт версии не проверен");
    }
    const known = new Set((await client.listInternalSquads()).map(s => s.uuid.toLowerCase()));
    const missing = internalSquadUuids.filter(uuid => !known.has(uuid.toLowerCase()));
    if (missing.length) log.error({ missing }, "Remnawave: настроенные internal squads не найдены в панели");
  } catch {
    log.warn({ reasonCode: "PANEL_CHECK_UNAVAILABLE" }, "Remnawave: не удалось проверить панель при старте");
  }
}

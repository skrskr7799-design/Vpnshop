import { versionPattern, type PanelReport } from "./panel-health";
import { RemnawaveError } from "./remnawave.errors";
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

export async function inspectPanel(client: Probe,
  squads: readonly string[], lastSuccess: string | null): Promise<PanelReport> {
  const result: PanelReport = { version: "unknown", checkedAt: new Date().toISOString(), lastSuccess,
    compatible: null, authorized: null, squads: null, reason: null };
  try {
    const { version } = await client.getMetadata();
    if (versionPattern.test(version)) result.version = version;
    result.compatible = supportsPanel(version, "revision");
    if (!result.compatible) result.reason = "PANEL_CONTRACT_MISMATCH";
    else {
      const known = await client.listInternalSquads();
      result.authorized = true;
      result.squads = squads.every(id => known.some(squad => squad.uuid.toLowerCase() === id));
      if (!result.squads) result.reason = "PANEL_SQUAD_UNKNOWN";
    }
  } catch (error) {
    if (error instanceof RemnawaveError && error.kind === "unauthorized") {
      result.authorized = false;
      result.reason = "PANEL_UNAUTHORIZED";
    } else result.reason = error instanceof Error && error.message.startsWith("PANEL_IDENTITY_")
      ? "PANEL_ROUTE_UNVERIFIED" : "PANEL_CHECK_UNAVAILABLE";
  }
  result.checkedAt = new Date().toISOString();
  if (!result.reason) result.lastSuccess = result.checkedAt;
  return result;
}

// One cache per immutable connection. A new origin, instance, credential
// or squad configuration constructs a fresh client. No cross-installation reuse.
export function panelReadiness(client: Probe, squads: readonly string[], routeDeadline = () => Infinity) {
  const routeCurrent = () => performance.now() < routeDeadline();
  let verified: string | undefined;
  let deadline = 0;
  let checking = false;
  let observed: string | undefined;
  let interrupted = false;
  let report: PanelReport | undefined;
  const current = (capability: Capability = "revision") =>
    verified !== undefined && performance.now() < deadline && routeCurrent() && supportsPanel(verified, capability);

  // A secondary metadata probe (access or lookup) may revoke, never grant or extend.
  function observe(version?: string) {
    if (checking && (!version || (observed !== undefined && observed !== version))) interrupted = true;
    observed = version;
    if (verified !== undefined && verified !== version) {
      verified = undefined;
      deadline = 0;
      if (report) report = { ...report, reason: "PANEL_CHECK_UNAVAILABLE" };
    }
  }

  async function check(log: Pick<Logger, "warn">) {
    if (checking) return false;
    if (performance.now() < deadline && (!verified || routeCurrent())) return current();
    checking = true;
    verified = observed = undefined;
    interrupted = false;
    try {
      const lastSuccess = report?.lastSuccess ?? null;
      report = await inspectPanel(client, squads, lastSuccess);
      if (!report.reason && (interrupted || !routeCurrent() || (observed && observed !== report.version))) {
        report = { ...report, lastSuccess, reason: "PANEL_CHECK_UNAVAILABLE" };
      }
      if (!report.reason) verified = report.version;
      // A diagnostic read may refresh route evidence, never the worker deadline.
      deadline = verified ? Math.min(performance.now() + 300_000, routeDeadline()) : performance.now() + 60_000;
      if (!verified) log.warn({ reasonCode: report.reason }, "Remnawave operations paused");
      return current();
    } finally {
      checking = false;
    }
  }

  return { check, current, observe, get version() { return current() ? verified : undefined; },
    get report() {
      return report && !report.reason && !current()
        ? { ...report, reason: "PANEL_CHECK_UNAVAILABLE" as const } : report;
    } };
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

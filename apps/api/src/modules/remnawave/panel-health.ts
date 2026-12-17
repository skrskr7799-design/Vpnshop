import { z } from "zod";
import { supportedPanel } from "./remnawave.compat";
import type { RemnawaveClient } from "./remnawave.client";
import { RemnawaveError } from "./remnawave.errors";

const versionPattern = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
export const panelReport = z.object({
  version: z.string().regex(versionPattern).or(z.literal("unknown")),
  checkedAt: z.iso.datetime(), lastSuccess: z.iso.datetime().nullable(),
  compatible: z.boolean().nullable(), authorized: z.boolean().nullable(), squads: z.boolean().nullable(),
  reason: z.enum(["PANEL_CONTRACT_MISMATCH", "PANEL_SQUAD_UNKNOWN", "PANEL_UNAUTHORIZED",
    "PANEL_IDENTITY_UNVERIFIED", "PANEL_CHECK_UNAVAILABLE"]).nullable(),
});
export type PanelReport = z.infer<typeof panelReport>;

export async function inspectPanel(client: Pick<RemnawaveClient, "getMetadata" | "listInternalSquads">,
  squads: string[], lastSuccess: string | null): Promise<PanelReport> {
  const result: PanelReport = { version: "unknown", checkedAt: new Date().toISOString(), lastSuccess,
    compatible: null, authorized: null, squads: null, reason: null };
  try {
    const { version } = await client.getMetadata();
    if (versionPattern.test(version)) result.version = version;
    result.compatible = supportedPanel(version);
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
      ? "PANEL_IDENTITY_UNVERIFIED" : "PANEL_CHECK_UNAVAILABLE";
  }
  result.checkedAt = new Date().toISOString();
  if (!result.reason) result.lastSuccess = result.checkedAt;
  return result;
}

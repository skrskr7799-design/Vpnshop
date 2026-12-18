import { z } from "zod";

export const versionPattern = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
export const panelReport = z.object({
  version: z.string().regex(versionPattern).or(z.literal("unknown")),
  checkedAt: z.iso.datetime(), lastSuccess: z.iso.datetime().nullable(),
  compatible: z.boolean().nullable(), authorized: z.boolean().nullable(), squads: z.boolean().nullable(),
  reason: z.enum(["PANEL_CONTRACT_MISMATCH", "PANEL_SQUAD_UNKNOWN", "PANEL_UNAUTHORIZED",
    "PANEL_ROUTE_UNVERIFIED", "PANEL_CHECK_UNAVAILABLE"]).nullable(),
});
export type PanelReport = z.infer<typeof panelReport>;

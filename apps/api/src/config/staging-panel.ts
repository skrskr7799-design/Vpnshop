import { durableCooldown } from "../modules/remnawave/panel-cooldown";
import { panelSettings } from "./panel-env";
import { readSecret } from "./secrets";
import { z } from "zod";
import { RemnawaveClient } from "../modules/remnawave/remnawave.client";
import { assignmentPanel, normalizePanelUser } from "../modules/remnawave/remnawave.assignment";

const origin = (management = false) => z.url().transform(value => new URL(value)).refine(url =>
  (url.protocol === "https:" || management && url.protocol === "http:") && !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash,
).transform(url => url.origin);

export function stagingPanelSettings() {
  if (process.env.REMNAWAVE_ENABLED === "false") return undefined;
  const production = process.env.REMNAWAVE_REVISION_MODE === "production";
  if (production && process.env.REMNAWAVE_ENABLED !== "true") return undefined;
  if (!production && process.env.REMNAWAVE_REVISION_MODE !== "staging") {
    if (process.env.REMNAWAVE_ENABLED === "true") throw new Error("Remnawave requires explicit revision mode");
    return undefined;
  }
  const result = z.object({
    REMNAWAVE_TRUSTED_DISCOVERY_TAG: z.string().regex(/^[A-Z0-9_]{1,16}$/).optional(),
    REMNAWAVE_SYNC_INTERVAL_SECONDS: z.coerce.number().int().min(60).max(3600).default(60),
    REMNAWAVE_INVENTORY_INTERVAL_SECONDS: z.coerce.number().int().min(5).max(300).default(10),
    REMNAWAVE_PROFILE_ADOPTION_ENABLED: z.enum(["true", "false"]).default("false"),
    REMNAWAVE_EXTENSION_IMPORT_ENABLED: z.enum(["true", "false"]).default("false"),
    REMNAWAVE_CONTACT_WRITES_ENABLED: z.enum(["true", "false"]).default("false"),
    REMNAWAVE_ACCESS_WRITES_ENABLED: z.enum(["true", "false"]).default("false"),
    REMNAWAVE_STAGING_ORIGIN: origin(true),
    REMNAWAVE_BINDING_ORIGIN: origin(true).optional(),
    REMNAWAVE_TRUSTED_PROXY_HEADERS: panelSettings.REMNAWAVE_TRUSTED_PROXY_HEADERS,
    REMNAWAVE_STAGING_LINK_ORIGIN: origin(),
    REMNAWAVE_STAGING_TOKEN: z.string().min(1),
    REMNAWAVE_STAGING_API_KEY: z.string().min(1).optional(),
    REMNAWAVE_STAGING_INSTANCE: z.string().regex(production ? /^[a-z0-9][a-z0-9-]{0,57}$/ : /^staging-[a-z0-9-]{1,50}$/),
    REMNAWAVE_STAGING_SQUADS: z.string().transform(value =>
      Array.from(new Set(value.split(",").map(id => id.trim().toLowerCase()))).sort(),
    ).pipe(z.array(z.uuid()).min(1)),
  }).safeParse({
    ...process.env,
    REMNAWAVE_BINDING_ORIGIN: process.env.REMNAWAVE_BINDING_ORIGIN || undefined,
    REMNAWAVE_TRUSTED_DISCOVERY_TAG: process.env.REMNAWAVE_TRUSTED_DISCOVERY_TAG || undefined,
    REMNAWAVE_STAGING_TOKEN: readSecret("REMNAWAVE_STAGING_TOKEN"),
    REMNAWAVE_STAGING_API_KEY: readSecret("REMNAWAVE_STAGING_API_KEY") });
  if (!result.success || (result.data.REMNAWAVE_PROFILE_ADOPTION_ENABLED === "true" && !result.data.REMNAWAVE_TRUSTED_DISCOVERY_TAG)) throw new Error("Invalid Remnawave configuration");
  return result.data;
}

export function stagingPanel(timeoutMs: number) {
  const config = stagingPanelSettings();
  if (!config) return undefined;
  const bindingOrigin = config.REMNAWAVE_BINDING_ORIGIN ?? config.REMNAWAVE_STAGING_ORIGIN;
  const transport = {
    cooldown: durableCooldown(config.REMNAWAVE_STAGING_INSTANCE),
    trustedProxyHeaders: config.REMNAWAVE_TRUSTED_PROXY_HEADERS,
    baseUrl: config.REMNAWAVE_STAGING_ORIGIN, token: config.REMNAWAVE_STAGING_TOKEN,
    apiKey: config.REMNAWAVE_STAGING_API_KEY, strictErrors: true, readRetries: 0, timeoutMs,
  };
  const client = new RemnawaveClient({
    ...transport,
    installation: { instance: config.REMNAWAVE_STAGING_INSTANCE, squads: config.REMNAWAVE_STAGING_SQUADS, bindingOrigin },
    verifyRoute: bindingOrigin === transport.baseUrl ? undefined : async () => {
      const { prisma } = await import("../lib/prisma");
      const { bindingIdentityMatches } = await import("../modules/fulfillment/legacy-binding");
      const witness = await prisma.panelBinding.findFirst({
        where: { panelInstance: config.REMNAWAVE_STAGING_INSTANCE, origin: bindingOrigin,
          remoteUserId: { not: null }, confirmedAt: { not: null }, blockedReason: null,
          marker: { not: "" } },
        include: { subscription: { select: { userId: true } } },
        orderBy: { subscriptionId: "asc" },
      });
      if (!witness) {
        // Access targets are fingerprinted and jobs have no installation column.
        // Without a binding we cannot safely attribute outstanding work elsewhere.
        const { Prisma } = await import("@prisma/client");
        const instance = config.REMNAWAVE_STAGING_INSTANCE;
        // Public API has status-only inventory access and never processes adoptions.
        const inventory = process.env.MZT_PROCESS === "public"
          ? Prisma.sql`SELECT 1 FROM "PanelInventory" WHERE status IN ('QUEUED', 'RUNNING')`
          : Prisma.sql`SELECT 1 FROM "PanelInventory" i WHERE i."panelInstance" = ${instance}
              AND (i.status IN ('QUEUED', 'RUNNING') OR EXISTS (
                SELECT 1 FROM "PanelInventoryFinding" f WHERE f."inventoryId" = i.id
                  AND f."adoptionState" IN ('QUEUED', 'REVIEW')))`;
        const [state] = await prisma.$queryRaw<{ empty: boolean }[]>`
          SELECT NOT (
            EXISTS (SELECT 1 FROM "PanelBinding" WHERE "panelInstance" = ${instance})
            OR EXISTS (SELECT 1 FROM "Order" WHERE status IN ('PENDING', 'PAID'))
            OR EXISTS (SELECT 1 FROM "PaymentTransaction" t WHERE t.kind = 'CAPTURE'
              AND NOT EXISTS (SELECT 1 FROM "OrderAllocation" a WHERE a."captureId" = t.id))
            OR EXISTS (SELECT 1 FROM "PeriodGrant" WHERE "endAt" > timezone('utc', clock_timestamp()))
            OR EXISTS (SELECT 1 FROM "Subscription" WHERE "legacyUnverified")
            OR EXISTS (SELECT 1 FROM "User" WHERE "remnawaveUserId" IS NOT NULL)
            OR EXISTS (SELECT 1 FROM "PanelAccessAction" WHERE status IN ('QUEUED', 'DISPATCHED', 'REVIEW'))
            OR EXISTS (SELECT 1 FROM "FulfillmentJob" WHERE "assignmentId" IS NOT NULL
              AND status IN ('PENDING', 'RUNNING', 'RETRY_WAIT', 'VERIFY_PENDING', 'NEEDS_REVIEW'))
            OR EXISTS (${inventory})
          ) AS empty`;
        if (state?.empty) return;
        throw new Error("PANEL_IDENTITY_UNVERIFIED");
      }
      if (!witness.remoteUserId) throw new Error("PANEL_IDENTITY_UNVERIFIED");
      const user = await new RemnawaveClient(transport).getUserById(Number(witness.remoteUserId));
      if (!user || !await bindingIdentityMatches(prisma, witness.subscription.userId,
        { instance: config.REMNAWAVE_STAGING_INSTANCE, origin: bindingOrigin }, witness, normalizePanelUser(user))) {
        throw new Error("PANEL_IDENTITY_MISMATCH");
      }
    },
  });
  return {
    client, readiness: client.readiness!, squads: config.REMNAWAVE_STAGING_SQUADS,
    panel: assignmentPanel(client, {
      instance: config.REMNAWAVE_STAGING_INSTANCE, origin: bindingOrigin,
      linkOrigin: config.REMNAWAVE_STAGING_LINK_ORIGIN, timeoutMs, allowedSquads: config.REMNAWAVE_STAGING_SQUADS,
      discoveryTag: config.REMNAWAVE_TRUSTED_DISCOVERY_TAG,
      syncIntervalMs: config.REMNAWAVE_SYNC_INTERVAL_SECONDS * 1000,
      inventoryIntervalMs: config.REMNAWAVE_INVENTORY_INTERVAL_SECONDS * 1000,
      allowAdoption: config.REMNAWAVE_PROFILE_ADOPTION_ENABLED === "true",
      importExtensions: config.REMNAWAVE_EXTENSION_IMPORT_ENABLED === "true",
      contactWrites: config.REMNAWAVE_CONTACT_WRITES_ENABLED === "true",
      accessWrites: config.REMNAWAVE_ACCESS_WRITES_ENABLED === "true",
    }),
  };
}

import { Prisma } from "@prisma/client";
import type { FastifyInstance } from "fastify";
import { prisma } from "../../lib/prisma";
import { createDiagnosticAdmission, diagnosticProfile } from "../../lib/diagnostic-admission";

export const schemaFloor = "20261213000100_legacy_adoption";

export const schemaReady = Prisma.sql`EXISTS (
  SELECT 1 FROM "_prisma_migrations" WHERE migration_name = ${schemaFloor}
    AND finished_at IS NOT NULL AND rolled_back_at IS NULL
) AND NOT EXISTS (
  SELECT 1 FROM "_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL
)`;

export async function databaseReady() {
  try {
    const [row] = await prisma.$queryRaw<{ ready: boolean }[]>`
      SELECT ${schemaReady} AS ready`;
    return row?.ready === true;
  } catch { return false; }
}

export function setDrain(app: FastifyInstance) {
  app.addHook("onRequest", async (_req, reply) => {
    if (app.draining) return reply.code(503).send({ error: { code: "DRAINING" } });
  });
}
declare module "fastify" { interface FastifyInstance { draining?: boolean } }

// One factory per API process. Admin registers the same closure twice,
// retaining one shared bounded policy across its root and /api aliases.
export function createHealthRoutes(now?: () => number) {
  const admission = createDiagnosticAdmission(now);
  return async function healthRoutes(app: FastifyInstance) {
    const config = () => ({config:{rateLimit:false as const,diagnosticAdmission:diagnosticProfile}});
    app.get("/health", config(), async (req, reply) => {
      admission.admit("health", req, reply);
      return { status: "ok" };
    });
    app.get("/ready", config(), async (req, reply) => {
      const ready = await admission.ready(req, reply, async () => !app.draining && await databaseReady());
      return reply.code(ready ? 200 : 503).send({ status: ready ? "ready" : "unavailable" });
    });
  };
}

import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { deliverCampaignBatch } from "../admin/audience-campaigns";
import { publishDueOffers } from "../commerce/offer-publications";
import { databaseReady } from "../health/health.routes";
import { refreshDueAssignments } from "../subscriptions/store";

type Deadlines = { now: Date; boundary: Date | null; publication: Date | null; campaign: boolean; revision: Date | null };

// A hint can only cause a read. The locking predicates, clocks and authorization
// checks in the existing processors still decide whether anything can be done.
export async function workerMaintenance(panel: boolean, stopping: () => boolean) {
  if (!await databaseReady()) throw new Error("SCHEMA_NOT_READY");
  const started = performance.now();
  const [row] = await prisma.$queryRaw<Deadlines[]>`
    SELECT statement_timestamp() AT TIME ZONE 'UTC' AS now,
      (SELECT min("nextBoundaryAt") FROM "Subscription") AS boundary,
      (SELECT min("dueAt") FROM "OfferPublication" WHERE status = 'SCHEDULED') AS publication,
      EXISTS (SELECT FROM "AudienceCampaign" WHERE "completedAt" IS NULL) AS campaign,
      ${panel ? Prisma.sql`(SELECT min("nextAttemptAt") FROM "FulfillmentJob"
        WHERE status IN ('PENDING','VERIFY_PENDING','CONFIRMED','RETRY_WAIT')
          AND "nextAttemptAt" > (statement_timestamp() AT TIME ZONE 'UTC'))` : Prisma.sql`NULL::timestamp`} AS revision`;
  if (!row) throw new Error("NO_WORKER_SCHEDULE");
  const { now, boundary, publication, campaign, revision } = row;
  let processed = 0;
  if (!stopping() && (panel || (boundary && boundary <= now))) processed += await refreshDueAssignments(20, panel, stopping);
  if (!stopping() && publication && publication <= now) processed += await publishDueOffers(10, stopping);
  if (!stopping() && campaign) processed += await deliverCampaignBatch();
  const next = Math.min(...[boundary, publication, revision].flatMap(at => at && at > now ? [+at - +now] : []));
  return { processed, campaign, delay: Math.max(1, next - (performance.now() - started)) };
}

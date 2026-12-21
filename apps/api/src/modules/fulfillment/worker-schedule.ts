import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { deliverCampaignBatch } from "../admin/audience-campaigns";
import { publishCandidates } from "../commerce/offer-publications";
import { schemaReady } from "../health/health.routes";
import { pausedSource, refreshDueAssignments } from "../subscriptions/store";

// The first two offers always wake the consumer. Only a sustained stream
// shares a timer. New subscription, campaign and catch-up hints bypass it.
export function publicationWindow() {
  let first = -Infinity;
  let previous = -Infinity;
  let burstUntil = -Infinity;
  return {
    coalesce(hint: string) {
      if (hint !== "p") return false;
      const now = performance.now();
      if (now - previous >= 1000) {
        first = now;
        burstUntil = -Infinity;
      }
      const batching = now < burstUntil;
      // A short burst keeps the fast path. Sustained publications revert
      // to the original polling budget, without moving any other deadline.
      if (now - first >= 1000) burstUntil = now + 3000;
      previous = now;
      return batching;
    },
    delay(offerMs: number) {
      return performance.now() < burstUntil ? Infinity : offerMs;
    },
  };
}

type Deadlines = {
  ready: boolean;
  now: Date;
  boundary: Date | null;
  offers: { id: string; planId: string }[] | null;
  publication: Date | null;
  campaign: boolean;
  panelDue: Date | null;
  paused: string[];
};

// A hint can only cause a read. The locking predicates, clocks and authorization
// checks in the existing processors still decide whether anything can be done.
export async function workerMaintenance(panel: boolean, stopping: () => boolean, after?: string, scanPaused = true) {
  const started = performance.now();
  const [row] = await prisma.$queryRaw<Deadlines[]>`
    SELECT ${schemaReady} AS ready, statement_timestamp() AT TIME ZONE 'UTC' AS now,
      ${panel && scanPaused ? Prisma.sql`ARRAY(
        SELECT a.id ${pausedSource}
          ${after ? Prisma.sql`AND a.id > ${after}` : Prisma.empty}
        ORDER BY a.id LIMIT 21
      )` : Prisma.sql`ARRAY[]::text[]`} AS paused,
      (SELECT min("nextBoundaryAt") FROM "Subscription") AS boundary,
      (SELECT json_agg(due ORDER BY due."dueAt", due.id) FROM (
        SELECT id, "planId", "dueAt" FROM "OfferPublication"
        WHERE status = 'SCHEDULED' AND "dueAt" <= (statement_timestamp() AT TIME ZONE 'UTC')
        ORDER BY "dueAt", id LIMIT 10
      ) due) AS offers,
      (SELECT min("dueAt") FROM "OfferPublication" WHERE status = 'SCHEDULED'
        AND "dueAt" > (statement_timestamp() AT TIME ZONE 'UTC')) AS publication,
      EXISTS (SELECT FROM "AudienceCampaign" WHERE "completedAt" IS NULL) AS campaign,
      ${panel ? Prisma.sql`least(
        -- One seek per enum value uses the existing (status, deadline) indexes.
        (SELECT min(head.at) FROM unnest(ARRAY['PENDING','VERIFY_PENDING','CONFIRMED','RETRY_WAIT']::"JobStatus"[]) AS st(value)
          CROSS JOIN LATERAL (
            SELECT "nextAttemptAt" AS at FROM "FulfillmentJob"
            WHERE status = st.value AND "nextAttemptAt" > (statement_timestamp() AT TIME ZONE 'UTC')
            ORDER BY "nextAttemptAt" LIMIT 1
          ) head),
        (SELECT min(head.at) FROM unnest(ARRAY['QUEUED','DISPATCHED']::"PanelAccessStatus"[]) AS st(value)
          CROSS JOIN LATERAL (
            SELECT "checkAt" AS at FROM "PanelAccessAction"
            WHERE status = st.value AND "checkAt" > (statement_timestamp() AT TIME ZONE 'UTC')
            ORDER BY "checkAt" LIMIT 1
          ) head))` : Prisma.sql`NULL::timestamp`} AS panelDue`;
  if (!row?.ready) throw new Error("NO_WORKER_SCHEDULE");
  const { now, boundary, publication, campaign, panelDue } = row;
  let processed = 0;
  // One extra ID tells us whether to continue. Never move past an unattempted ID.
  const due = boundary && boundary <= now;
  const page = row.paused.slice(0, due ? 10 : 20);
  if (!stopping() && (page.length || due)) {
    processed += await refreshDueAssignments(20, panel, stopping, page);
  }
  if (!stopping() && row.offers) processed += await publishCandidates(row.offers, stopping);
  if (!stopping() && campaign) processed += await deliverCampaignBatch();
  const elapsed = performance.now() - started;
  const offerMs = publication ? Math.max(1, +publication - +now - elapsed) : Infinity;
  const next = Math.min(...[boundary, panelDue].flatMap(at => at && at > now ? [+at - +now] : []));
  return { processed, after: row.paused.length > page.length ? page.at(-1) : undefined,
    foundPaused: page.length > 0, campaign, fullBatch: row.offers?.length === 10, offerMs, delay: Math.max(1, next - elapsed) };
}

import { prisma } from "../../lib/prisma";

export async function writeWorkerHeartbeat(heartbeatId: string, ready: boolean) {
  // Sample the DB clock once, at the same millisecond precision as Prisma.
  const [written] = await prisma.$queryRaw<{ observedAt: Date }[]>`
    WITH moment AS MATERIALIZED (
      SELECT date_trunc('milliseconds', clock_timestamp() AT TIME ZONE 'UTC') AS observed
    )
    INSERT INTO "WorkerHeartbeat" (id, "observedAt", ready, "readyChangedAt")
    SELECT ${heartbeatId}, observed, ${ready}, observed FROM moment
    ON CONFLICT (id) DO UPDATE SET
      "observedAt" = excluded."observedAt",
      ready = excluded.ready,
      "readyChangedAt" = CASE WHEN "WorkerHeartbeat".ready = excluded.ready
        THEN coalesce("WorkerHeartbeat"."readyChangedAt", excluded."readyChangedAt") ELSE excluded."readyChangedAt" END
    WHERE "WorkerHeartbeat"."observedAt" <= excluded."observedAt"
    RETURNING "observedAt"`;
  // A newer observation won. Never prune using a future timestamp.
  if (!written) return;
  await prisma.workerHeartbeat.deleteMany({ where: { observedAt: { lt: new Date(+written.observedAt - 86_400_000) } } });
}

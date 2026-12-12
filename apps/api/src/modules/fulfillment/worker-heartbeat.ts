import { prisma } from "../../lib/prisma";

export async function writeWorkerHeartbeat(heartbeatId: string, ready: boolean) {
  const [clock] = await prisma.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AT TIME ZONE 'UTC' AS now`;
  const observedAt = clock!.now;
  await prisma.$executeRaw`
    INSERT INTO "WorkerHeartbeat" (id, "observedAt", ready, "readyChangedAt")
    VALUES (${heartbeatId}, ${observedAt}, ${ready}, ${observedAt})
    ON CONFLICT (id) DO UPDATE SET
      "observedAt" = excluded."observedAt",
      ready = excluded.ready,
      "readyChangedAt" = CASE WHEN "WorkerHeartbeat".ready = excluded.ready
        THEN coalesce("WorkerHeartbeat"."readyChangedAt", excluded."readyChangedAt") ELSE excluded."readyChangedAt" END
    WHERE "WorkerHeartbeat"."observedAt" <= excluded."observedAt"`;
  await prisma.workerHeartbeat.deleteMany({ where: { observedAt: { lt: new Date(+observedAt - 86_400_000) } } });
}

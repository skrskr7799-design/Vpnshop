import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import type { Db } from "../payments/store";

type Kind="lookup"|"inbox"|"allocate"|"refund"|"expire"|"recover"|"reverse"|"dispute"|"statement";
export type Claim={account:string;kind:Kind;subject:string;token:string;generation:bigint;epoch:string;failures:number;revision:number;horizon:number};

// Local reconciliation can still process trusted ingress during transport quarantine.
// The fragment is used for both scheduling and the next wakeup (no hot loop on a stuck slot).
const transportAvailable=Prisma.sql`(
  t.kind IN ('expire','reverse','allocate','inbox') OR (
    NOT EXISTS (SELECT FROM mzt_finance.flight f WHERE f.account=t.account)
    AND (t.kind<>'refund' OR NOT EXISTS (SELECT FROM mzt_finance.flight f WHERE f.kind='refund'))
    AND (SELECT count(*) FROM mzt_finance.flight)<2
  )
)`;
export function external(j:Claim) {
  return !["expire","reverse","allocate","inbox"].includes(j.kind);
}

// Serialize only the selection of the next lane. A busy account cannot reserve
// all slots. Leases use the server clock, never the scenario clock.
export function claim(epoch:string, reserveTransport=false,queue=prisma) {
  return queue.$transaction(async db=>{
    await db.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(394662,73)`;
    const [job]=await db.$queryRaw<Claim[]>`
      WITH candidate AS (
        SELECT t.account,t.kind,t.subject,s.epoch,s.revision,extract(epoch FROM s.horizon)::float8 horizon
        FROM mzt_finance.scope s JOIN mzt_finance.lane l USING(account)
        CROSS JOIN LATERAL (SELECT * FROM mzt_finance.task q
          WHERE q.account=l.account AND q.kind=l.kind AND greatest(q.due,q.leased)<=statement_timestamp()
          ORDER BY greatest(q.due,q.leased),subject LIMIT 1) t
        WHERE s.epoch=${epoch}::uuid AND (s.dispatch OR l.kind<>'refund')
          AND ${transportAvailable}
          AND NOT EXISTS (SELECT FROM mzt_finance.task b WHERE b.account=s.account AND b.leased>statement_timestamp())
          AND (l.kind<>'refund' OR NOT EXISTS(SELECT FROM mzt_finance.task b WHERE b.kind='refund' AND b.leased>statement_timestamp()))
          AND (SELECT count(*) FROM mzt_finance.task b WHERE b.leased>statement_timestamp())<2
        ORDER BY s.last_claim NULLS FIRST,l.last_claim NULLS FIRST,t.due,t.account,t.kind LIMIT 1)
      UPDATE mzt_finance.task j SET generation=j.generation+1,token=gen_random_uuid(),leased=clock_timestamp()+interval '20 seconds'
      FROM candidate c WHERE (j.account,j.kind,j.subject)=(c.account,c.kind,c.subject)
        AND greatest(j.due,j.leased)<=statement_timestamp()
      RETURNING j.account,j.kind,j.subject,j.generation,j.token,j.failures,c.epoch,c.revision,c.horizon`;
    if (job) {
      if (reserveTransport && external(job)) {
        // Same transaction and global selector lock as the lease. Unique constraints
        // independently enforce capacity. An expired lease never frees this slot.
        const inserted=await db.$executeRaw`INSERT INTO mzt_finance.flight(account,token,epoch,generation,kind,subject,slot)
          SELECT ${job.account},${job.token}::uuid,${job.epoch}::uuid,${job.generation},${job.kind},${job.subject},n
          FROM generate_series(1,2) n WHERE NOT EXISTS(SELECT FROM mzt_finance.flight WHERE slot=n)
          ORDER BY n LIMIT 1`;
        if (inserted!==1) throw new Error("Transport capacity changed");
      }
      await db.$executeRaw`UPDATE mzt_finance.scope SET last_claim=clock_timestamp() WHERE account=${job.account}`;
      await db.$executeRaw`UPDATE mzt_finance.lane SET last_claim=clock_timestamp() WHERE account=${job.account} AND kind=${job.kind}`;
    }
    return job;
  });
}

// Only the owner whose adapter has settled may release. No lease reaper, even across epochs.
export async function releaseTransport(j:Claim,queue=prisma) {
  return await queue.$executeRaw`DELETE FROM mzt_finance.flight WHERE account=${j.account}
    AND token=${j.token}::uuid AND generation=${j.generation} AND epoch=${j.epoch}::uuid`===1;
}

export async function current(db:Db,j:Claim) {
  const rows=await db.$queryRaw`SELECT 1 FROM mzt_finance.task t JOIN mzt_finance.scope s USING(account)
    WHERE account=${j.account} AND kind=${j.kind} AND subject=${j.subject}
      AND token=${j.token}::uuid AND generation=${j.generation} AND epoch=${j.epoch}::uuid
      AND (dispatch OR kind<>'refund') AND leased>clock_timestamp() FOR UPDATE OF t FOR SHARE OF s`;
  return Array.isArray(rows) && rows.length===1;
}

export function complete(j:Claim,delay:number|null,failed=false,queue=prisma) {
  return queue.$transaction(async db=>{
    if (!await current(db,j)) return false;
    if (delay===null) await db.$executeRaw`DELETE FROM mzt_finance.task WHERE account=${j.account} AND kind=${j.kind} AND subject=${j.subject}`;
    else await db.$executeRaw`UPDATE mzt_finance.task SET leased=NULL,token=NULL,
       due=clock_timestamp()+${delay}*interval '1 millisecond',failures=CASE WHEN ${failed} THEN failures+1 ELSE 0 END
       WHERE account=${j.account} AND kind=${j.kind} AND subject=${j.subject}`;
    return true;
  });
}

export async function deadline(epoch:string,queue=prisma) {
  const [r]=await queue.$queryRaw<{ms:number}[]>`SELECT coalesce(extract(epoch FROM
    (min(next_at)-statement_timestamp()))*1000,60000)::float8 ms FROM mzt_finance.scope s
    CROSS JOIN LATERAL (SELECT greatest(due,leased) next_at FROM mzt_finance.task t
      WHERE t.account=s.account AND (s.dispatch OR kind<>'refund') AND ${transportAvailable} ORDER BY greatest(due,leased) LIMIT 1) d
    WHERE s.epoch=${epoch}::uuid`;
  return Math.max(0,Math.min(60000,r!.ms));
}

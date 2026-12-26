import { sha256 } from "../../lib/crypto";
import type { MerchantAccount, Order, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import type { PaymentProviderAdapter } from "./provider";

export type Db = Prisma.TransactionClient;

export async function merchantAccount(adapter: PaymentProviderAdapter, db: Db = prisma) {
  await db.merchantAccount.createMany({ data: [adapter.account], skipDuplicates: true });
  return db.merchantAccount.findUniqueOrThrow({ where: { provider_environment_merchant: adapter.account } });
}

export async function lockOrder(db: Db, id: string) {
  const [order] = await db.$queryRaw<Order[]>`SELECT * FROM mzt_lock_order(${id})`;
  return order;
}

// Scope collision only introduces waiting. Database unique constraints enforce identity.
export async function lockPaymentKey(db: Db, scope: string, accountId: string, key: string) {
  const lockKey = JSON.stringify([scope, accountId, key]);
  await db.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
}

// Short DB-only finance gate shared by inbox acceptance, ledger ingestion and allocation.
export function lockEntitlementAccount(db: Db, accountId: string) {
  return lockPaymentKey(db, "entitlement", accountId, accountId);
}

// Provider JSON and PostgreSQL jsonb can enumerate object keys differently.
function causeDigest(reason:string, details:unknown) {
  return sha256(JSON.stringify([reason,details],(_key,value) =>
    value && typeof value==="object" && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]]))
      : value));
}

export async function noteCase(
  db: Db, account: Pick<MerchantAccount, "id">, kind: string, objectKey: string,
  reason: string, details: Prisma.InputJsonObject, now: Date, commandId?: string,
) {
  const key = { accountId: account.id, objectKey, kind };
  const cause = commandId ? "command:" + commandId : causeDigest(reason,details);
  const created = await db.paymentCase.createMany({
    data: [{ ...key, reason, details, nextCheckAt: now, history: [{ episode: 1, status: "OPEN", reason, at: now.toISOString() }] }],
    skipDuplicates: true,
  });
  const [root] = await db.$queryRaw<{id:string; episode:number; status:string; updatedAt:Date}[]>`
    SELECT id,episode,status,"updatedAt" FROM "PaymentCase" WHERE "accountId"=${account.id}
    AND kind=${kind} AND "objectKey"=${objectKey} FOR UPDATE`;
  if (!root) throw new Error("Missing financial case");
  const closed = root.status === "RESOLVED";
  // Recover the last known cause from legacy roots, without inventing prior event IDs.
  if (!created.count && !await db.caseCause.findFirst({ where: { caseId: root.id }, select:{caseId:true} })) {
    const legacy=await db.paymentCase.findUniqueOrThrow({where:{id:root.id},select:{reason:true,details:true}});
    await db.caseCause.create({data:{caseId:root.id,episode:root.episode,
      key:causeDigest(legacy.reason,legacy.details),details:legacy.details as Prisma.InputJsonObject}});
  }
  const episode = root.episode + Number(closed);
  const fresh = await db.caseCause.createMany({data:[{caseId:root.id, key:cause, episode, details}],skipDuplicates:true});
  if (created.count || !fresh.count) return;
  const stamp = new Date(Math.max(+now,+root.updatedAt + 1));
  await db.$executeRaw`UPDATE "PaymentCase" SET episode=${episode},
    status=CASE WHEN status='RESOLVED' THEN 'OPEN'::"PaymentCaseStatus" ELSE status END,
    reason=${reason}, "nextCheckAt"=${now}, "updatedAt"=${stamp},
    history=history || jsonb_build_array(jsonb_build_object('episode',${episode}::int,'cause',${cause}::text,
      'status',CASE WHEN status='RESOLVED' THEN 'OPEN' ELSE status::text END,'at',${stamp.toISOString()}::text))
    WHERE id=${root.id}`;
}

export const nextCheck = (now: Date) => new Date(now.getTime() + 60_000);

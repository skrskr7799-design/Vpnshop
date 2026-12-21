import { recordMailRetry } from "../../lib/integration-metrics";
import { schemaReady } from "../health/health.routes";
import { wakeMail } from "../../lib/wake";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { env } from "../../config/env";
import { prisma } from "../../lib/prisma";
import { decrypt, deriveKey, encrypt } from "../../lib/secret-box";
import type { Mail } from "./mail.service";

const mailKey = () => deriveKey(env.MAIL_QUEUE_KEY!, "notification-outbox-v1");

export async function enqueueMail(db: Prisma.TransactionClient, mail: Mail, expiresAt: Date) {
  if (!env.MAIL_QUEUE_KEY) return;
  await db.notificationOutbox.create({ data: { payload: encrypt(JSON.stringify(mail), mailKey()), expiresAt }, select: { id: true } });
  await wakeMail(db);
}

export class PermanentMailError extends Error {}

export async function deliverNext(send: (mail: Mail, id: string) => Promise<void>, canClaim = () => true) {
  const leaseId = randomUUID();
  // Remaining expired rows keep the deadline due. Never lease one for delivery.
  await prisma.$executeRaw`
    DELETE FROM "NotificationOutbox" WHERE id IN (
      SELECT id FROM "NotificationOutbox" WHERE "expiresAt" <= ${new Date()}
      ORDER BY "expiresAt", id LIMIT 256 FOR UPDATE SKIP LOCKED
    )`;
  if (!canClaim()) return false;
  const [entry] = await prisma.$queryRaw<{ id: string; payload: string; attempts: number }[]>`
    WITH candidate AS (
      SELECT id FROM "NotificationOutbox"
      WHERE "expiresAt" > timezone('utc', clock_timestamp()) AND "dueAt" <= timezone('utc', clock_timestamp())
        AND ("leaseUntil" IS NULL OR "leaseUntil" < timezone('utc', clock_timestamp())) AND attempts < 6
      ORDER BY "dueAt",id LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE "NotificationOutbox" n SET "leaseId" = ${leaseId},
      "leaseUntil" = timezone('utc', clock_timestamp()) + interval '2 minutes', attempts = n.attempts + 1
    FROM candidate WHERE n.id = candidate.id RETURNING n.id, n.payload, n.attempts`;
  if (!entry) return false;
  if (entry.attempts > 1) recordMailRetry();
  try {
    await send(JSON.parse(decrypt(entry.payload, mailKey())) as Mail, entry.id);
  } catch (error) {
    if (error instanceof PermanentMailError) {
      await prisma.notificationOutbox.deleteMany({ where: { id: entry.id, leaseId } });
      throw new Error("NOTIFICATION_DELIVERY_REJECTED");
    }
    await prisma.notificationOutbox.updateMany({ where: { id: entry.id, leaseId }, data: {
      dueAt: new Date(Date.now() + 60_000), leaseId: null, leaseUntil: null,
    } });
    throw new Error("NOTIFICATION_DELIVERY_RETRY");
  }
  await prisma.notificationOutbox.deleteMany({ where: { id: entry.id, leaseId } });
  return true;
}

// Skip both writes when the outbox is empty. Keep the existing delivery and
// expiry predicates authoritative, including the attempt cap and lease.
export async function mailSchedule() {
  const [row] = await prisma.$queryRaw<{ ready: boolean; now: Date; due: Date | null }[]>`
    SELECT ${schemaReady} AS ready, statement_timestamp() AT TIME ZONE 'UTC' AS now,
      (SELECT min(least("expiresAt", CASE WHEN attempts < 6 THEN greatest("dueAt", "leaseUntil") END))
       FROM "NotificationOutbox") AS due`;
  if (!row?.ready) throw new Error("NO_MAIL_SCHEDULE");
  return row.due ? +row.due - +row.now : Infinity;
}

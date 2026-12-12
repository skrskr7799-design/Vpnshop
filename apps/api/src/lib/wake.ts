import type { Prisma } from "@prisma/client";

// Constant, empty hints only. Always call inside the durable write transaction.
export function wakeWorker(tx: Prisma.TransactionClient) {
  return tx.$executeRaw`SELECT pg_notify('mzt_worker_wake', '')`;
}

export function wakeMail(tx: Prisma.TransactionClient) {
  return tx.$executeRaw`SELECT pg_notify('mzt_mail_wake', '')`;
}

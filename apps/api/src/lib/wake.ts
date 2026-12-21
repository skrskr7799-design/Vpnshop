import type { Prisma } from "@prisma/client";

// Constant, non-identifying hints only. Always call inside the durable write transaction.
export function wakeWorker(tx: Prisma.TransactionClient, paused = false) {
  if (paused) return tx.$executeRaw`SELECT pg_notify('mzt_worker_wake', 'paused')`;
  return tx.$executeRaw`SELECT pg_notify('mzt_worker_wake', '')`;
}

export function wakePublication(tx: Prisma.TransactionClient) {
  return tx.$executeRaw`SELECT pg_notify('mzt_worker_wake', 'p')`;
}

export function wakeMail(tx: Prisma.TransactionClient) {
  return tx.$executeRaw`SELECT pg_notify('mzt_mail_wake', '')`;
}

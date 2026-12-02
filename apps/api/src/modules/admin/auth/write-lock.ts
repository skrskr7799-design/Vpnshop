import type { Prisma } from "@prisma/client";

export async function lockStaffWrites(db: Prisma.TransactionClient) {
  await db.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(394662, 1)`;
}

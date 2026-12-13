import type { Prisma } from "@prisma/client";
import { env } from "../../config/env";
import { AppError } from "../../lib/errors";

type Db = Prisma.TransactionClient;
export type RegistrationMethod = "email" | "google" | "telegram";
export const registrationSelect = {
  registrationEnabled: true, emailRegistrationEnabled: true,
  googleRegistrationEnabled: true, telegramRegistrationEnabled: true,
} as const;

export function registrationSettings(row?: { registrationEnabled: boolean | null; emailRegistrationEnabled: boolean;
  googleRegistrationEnabled: boolean; telegramRegistrationEnabled: boolean } | null) {
  return {
    registrationEnabled: row?.registrationEnabled ?? env.REGISTRATION_ENABLED,
    emailRegistrationEnabled: row?.emailRegistrationEnabled ?? true,
    googleRegistrationEnabled: row?.googleRegistrationEnabled ?? true,
    telegramRegistrationEnabled: row?.telegramRegistrationEnabled ?? true,
  };
}

export async function registrationStatus(db: Db) {
  const row = await db.adminOperationalSettings.findUnique({ where: { id: "default" }, select: registrationSelect });
  const settings = registrationSettings(row);
  const enabled = settings.registrationEnabled && !env.MAINTENANCE_MODE;
  return { email: enabled && settings.emailRegistrationEnabled,
    google: enabled && settings.googleRegistrationEnabled, telegram: enabled && settings.telegramRegistrationEnabled };
}

export async function lockRegistrationPolicyChange(db: Db) {
  await db.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(394662, 3)`;
}

export async function lockRegistrationPolicy(db: Db) {
  await db.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock_shared(394662, 3)`;
}

// Admin only. Public registration roles do not need the extra column.
export async function activationPolicy(db: Db) {
  const row = await db.adminOperationalSettings.findUnique({ where: { id: "default" },
    select: { version: true, allowActivationWithoutReference: true } });
  return { version: row?.version ?? 0, allowActivationWithoutReference: row?.allowActivationWithoutReference === true };
}

export async function requireRegistration(db: Db, method: RegistrationMethod) {
  await lockRegistrationPolicy(db);
  if (env.MAINTENANCE_MODE) throw new AppError(503, "MAINTENANCE_MODE");
  if (!(await registrationStatus(db))[method]) throw new AppError(403, "REGISTRATION_CLOSED");
}

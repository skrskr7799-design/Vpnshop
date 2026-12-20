import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { AppError } from "../../lib/errors";
import type { AuthClaims } from "./jwt";
import { lockRegistrationPolicy, type RegistrationMethod } from "./registration-policy";

type Db = Prisma.TransactionClient;
export const activationRules = z.strictObject({
  mode: z.enum(["MANUAL", "AUTO", "HYBRID"]), email: z.boolean(), google: z.boolean(), telegram: z.boolean(),
});
export const initialActivation = { mode: "HYBRID", email: false, google: true, telegram: true } as const;
export const identityRules = z.strictObject({
  addEmail: z.boolean(), changeEmail: z.boolean(), linkTelegram: z.boolean(),
  replaceTelegram: z.boolean(), linkGoogle: z.boolean(), unlink: z.boolean(),
});
export type Rules = z.infer<typeof identityRules>;
export const initialIdentity: Rules = { addEmail: true, changeEmail: false, linkTelegram: true,
  replaceTelegram: false, linkGoogle: true, unlink: true };
export async function automatic(db: Db, method: RegistrationMethod) {
  const row = await db.adminOperationalSettings.findUnique({ where: { id: "default" }, select: { activationRules: true } });
  const policy = activationRules.parse(row?.activationRules ?? initialActivation);
  return policy.mode === "AUTO" || policy.mode === "HYBRID" && policy[method];
}

export function effective(rules: unknown, denied: string[]) {
  const result = identityRules.parse(rules ?? initialIdentity);
  for (const key of identityRules.keyof().options) if (denied.includes(key)) result[key] = false;
  return result;
}

export async function permissions(db: Db, claims: AuthClaims) {
  const [row] = await db.$queryRaw<{ settings: Partial<Rules> | null }[]>`
    SELECT mzt_identity_permissions(${claims.userId},${claims.sid}) AS settings`;
  if (!row?.settings) throw new AppError(401, "UNAUTHENTICATED");
  return identityRules.parse({ ...initialIdentity, ...row.settings });
}

export async function authorizeChange(db: Db, claims: AuthClaims, purpose: string, target: string) {
  const key = purpose === "UNLINK" ? "unlink" : purpose === "VERIFY_EMAIL" ? "addEmail" :
    purpose.split(":")[0] === "CHANGE_EMAIL" ? "changeEmail" : purpose === "REPLACE" ? "replaceTelegram" :
    purpose === "LINK" ? target === "GOOGLE" ? "linkGoogle" : "linkTelegram" : null;
  if (!key) return;
  await lockRegistrationPolicy(db);
  if (!(await permissions(db, claims))[key]) throw new AppError(403, "FORBIDDEN");
}

// A policy change cannot resurrect an old consent after a deny/enable cycle.
export async function retireIntents(db: Db, userId?: string) {
  const family = userId ? { family: { userId } } : {};
  await db.identityProof.deleteMany({ where: { ...family, usedAt: null,
    OR: [{ purpose: { in: ["LINK", "REPLACE", "UNLINK", "VERIFY_EMAIL"] } }, { purpose: { startsWith: "CHANGE_EMAIL:" } }] } });
  await db.oAuthFlow.deleteMany({ where: { ...family, mode: { in: ["link", "reauth"] }, OR: [{ purpose: null }, { NOT: { purpose: { startsWith: "PASSKEY_" } } }] } });
  await db.verificationToken.updateMany({ where: { userId, type: "VERIFY_EMAIL", familyId: { not: null }, usedAt: null },
    data: { usedAt: new Date() } });
}

// Invalidate outstanding credentials in the current family too. Enrolled passkeys remain valid.
export async function retireSecurityIntents(db: Db, userId: string) {
  await db.identityProof.deleteMany({ where: { family: { userId }, usedAt: null } });
  await db.oAuthFlow.deleteMany({ where: { family: { userId } } });
  await db.verificationToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: new Date() } });
  await db.passkeyChallenge.deleteMany({ where: { userId, realm: "CUSTOMER", purpose: "ENROLL" } });
}

import type { Prisma } from "@prisma/client";
import { mztPanelUsername } from "@vpn/shared";
import { AppError } from "../../lib/errors";
import { prisma } from "../../lib/prisma";
import { dbNow } from "../commerce/offers";
import type { AssignmentPanel } from "../remnawave/remnawave.assignment";
import { type AuthClaims } from "./jwt";
import { requireRegistration } from "./registration-policy";
import { lockIdentityOwner, requireLiveFamily } from "./session.service";

type Db = Prisma.TransactionClient;

export async function nameAvailability(db: Db, name: string, panel?: AssignmentPanel, existingProfile = false) {
  const local = await db.mztName.findUnique({ where: { key: name.toLowerCase() }, select: { expiresAt: true } });
  if (local && (!local.expiresAt || local.expiresAt > await dbNow(db))) return { available: false, panel: "NOT_CHECKED" };
  if (existingProfile) return { available: true, panel: "EXISTING_PROFILE" };
  if (!panel) return { available: true, panel: "NOT_CONFIGURED" };
  try {
    return { available: !await panel.findUser(mztPanelUsername(name)), panel: "CHECKED" };
  } catch {
    throw new AppError(503, "MZT_NAME_PANEL_UNAVAILABLE");
  }
}

export async function claimName(db: Db, name: string, owner: { userId: string } | { pendingId: string; expiresAt: Date }) {
  const key = name.toLowerCase();
  await db.mztName.deleteMany({ where: { key, userId: null, expiresAt: { lte: await dbNow(db) } } });
  const created = await db.mztName.createMany({ data: { key, name, ...owner }, skipDuplicates: true });
  if (created.count !== 1) throw new AppError(409, "MZT_NAME_TAKEN");
}

export async function nameAvailabilityForCustomer(auth: AuthClaims, name: string, panel?: AssignmentPanel) {
  const session = await requireLiveFamily(auth);
  if (await prisma.mztName.findUnique({ where: { userId: auth.userId } })) throw new AppError(409, "MZT_NAME_FIXED");
  const subscription = await prisma.subscription.findUnique({ where: { userId: auth.userId },
    select: { panelBinding: { select: { remoteUserId: true, createDispatched: true } } } });
  const binding = subscription?.panelBinding;
  const existingProfile = !!(session.user.remnawaveUserId || binding?.remoteUserId || binding?.createDispatched);
  return nameAvailability(prisma, name, panel, existingProfile);
}

export async function finalizeCustomerName(auth: AuthClaims, name: string, panel?: AssignmentPanel) {
  if (!(await nameAvailabilityForCustomer(auth, name, panel)).available) throw new AppError(409, "MZT_NAME_TAKEN");
  return prisma.$transaction(async db => {
    await lockIdentityOwner(db, auth.userId);
    const session = await requireLiveFamily(auth, db);
    if (session.user.mztNameRequired) {
      if (session.loginMethod !== "GOOGLE" && session.loginMethod !== "TELEGRAM") throw new AppError(403, "REGISTRATION_CLOSED");
      await requireRegistration(db, session.loginMethod === "GOOGLE" ? "google" : "telegram");
    }
    if (await db.mztName.findUnique({ where: { userId: auth.userId } })) throw new AppError(409, "MZT_NAME_FIXED");
    await claimName(db, name, { userId: auth.userId });
    await db.user.updateMany({ where: { id: auth.userId, mztNameRequired: true }, data: { mztNameRequired: false } });
    return { name };
  });
}

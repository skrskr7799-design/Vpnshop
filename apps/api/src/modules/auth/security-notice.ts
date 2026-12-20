import type { Prisma } from "@prisma/client";
import type { FastifyBaseLogger } from "fastify";
import { env } from "../../config/env";
import { enqueueMail } from "../mail/outbox";
import { sendMail } from "../mail/mail.service";

export async function securityNotice(db: Prisma.TransactionClient,
  owner: { email: string | null; emailVerifiedAt: Date | null }, log?: FastifyBaseLogger) {
  if (!owner.email || !owner.emailVerifiedAt) return;
  const mail = { to: owner.email, subject: "Изменены настройки входа",
    text: "В аккаунте изменены данные входа. Если это были не вы, немедленно обратитесь в поддержку." };
  if (env.MAIL_QUEUE_KEY) await enqueueMail(db, mail, new Date(Date.now() + 86_400_000));
  else if (log) return () => { void sendMail(log, mail); };
}

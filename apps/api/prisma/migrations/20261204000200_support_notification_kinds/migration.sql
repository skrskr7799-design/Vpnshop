CREATE TYPE "SupportEventKind" AS ENUM ('CREATED', 'CUSTOMER_REPLY', 'REOPENED', 'CLOSED');
ALTER TABLE "SupportEvent" ADD COLUMN kind "SupportEventKind";
CREATE INDEX "SupportEvent_author_createdAt_id_idx" ON "SupportEvent" (author, "createdAt", id);

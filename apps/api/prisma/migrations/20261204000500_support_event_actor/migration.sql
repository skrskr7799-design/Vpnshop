-- Actor identity for newly recorded support events; historical unknown authors remain null.
ALTER TABLE "SupportEvent" ADD COLUMN "actorId" TEXT;

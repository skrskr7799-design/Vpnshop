ALTER TABLE "User" ADD COLUMN "mztNameRequired" BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE "MztName" (
  "key" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "userId" TEXT UNIQUE REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "pendingId" TEXT UNIQUE REFERENCES "PendingRegistration"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "expiresAt" TIMESTAMP(3),
  CONSTRAINT "MztName_format" CHECK (
    "name" COLLATE "C" ~ '^[A-Za-z0-9_]{3,24}$' AND "key" = lower("name" COLLATE "C")
    AND "key" NOT IN ('admin','administrator','owner','root','support','system','moderator','staff','mzt')
    AND left("key", 4) <> 'mzt_'
  ),
  CONSTRAINT "MztName_ownership" CHECK (
    ("userId" IS NOT NULL AND "pendingId" IS NULL AND "expiresAt" IS NULL)
    OR ("userId" IS NULL AND "pendingId" IS NOT NULL AND "expiresAt" IS NOT NULL)
  )
);
CREATE INDEX "MztName_expiresAt_idx" ON "MztName"("expiresAt");

CREATE FUNCTION vpnshop_mzt_name_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."userId" IS NOT NULL AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'A finalized MZT name cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER vpnshop_mzt_name_immutable BEFORE UPDATE ON "MztName"
FOR EACH ROW EXECUTE FUNCTION vpnshop_mzt_name_immutable();

CREATE INDEX "PanelBinding_username_idx" ON "PanelBinding"("username");

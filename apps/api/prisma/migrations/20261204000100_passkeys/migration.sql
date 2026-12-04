ALTER TABLE "SessionFamily" ADD COLUMN "passkeyLogin" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "StaffCredential" ADD COLUMN "passkeyInvalidatedAt" TIMESTAMP(3);

CREATE TYPE "PasskeyRealm" AS ENUM ('CUSTOMER', 'STAFF');
CREATE TYPE "PasskeyPurpose" AS ENUM ('LOGIN', 'ENROLL');

CREATE TABLE "PasskeyCredential" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "realm" "PasskeyRealm" NOT NULL,
    "rpId" TEXT NOT NULL,
    "credentialId" TEXT NOT NULL,
    "userHandle" TEXT NOT NULL,
    "publicKey" BYTEA NOT NULL,
    "counter" BIGINT NOT NULL CHECK ("counter" BETWEEN 0 AND 4294967295),
    "transports" TEXT[],
    "deviceType" TEXT NOT NULL,
    "backedUp" BOOLEAN NOT NULL,
    "label" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    CONSTRAINT "PasskeyCredential_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PasskeyCredential_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PasskeyCredential_realm_rpId_credentialId_key" ON "PasskeyCredential" ("realm", "rpId", "credentialId");
CREATE INDEX "PasskeyCredential_userId_realm_rpId_revokedAt_idx" ON "PasskeyCredential" ("userId", "realm", "rpId", "revokedAt");

CREATE TABLE "PasskeyChallenge" (
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "id" TEXT NOT NULL,
    "realm" "PasskeyRealm" NOT NULL,
    "purpose" "PasskeyPurpose" NOT NULL,
    "rpId" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "challenge" TEXT NOT NULL,
    "browserHash" TEXT NOT NULL,
    "userId" TEXT,
    "sessionId" TEXT,
    "version" INTEGER,
    "policy" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PasskeyChallenge_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PasskeyChallenge_expiresAt_idx" ON "PasskeyChallenge" ("expiresAt");

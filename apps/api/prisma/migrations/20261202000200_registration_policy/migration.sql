ALTER TABLE "AdminOperationalSettings"
  ADD COLUMN "registrationEnabled" BOOLEAN,
  ADD COLUMN "emailRegistrationEnabled" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN "googleRegistrationEnabled" BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN "telegramRegistrationEnabled" BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE "PendingRegistration" ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);

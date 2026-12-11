-- Synthetic existing identities and valid COSE P-256 public keys, no provider calls.
BEGIN;
INSERT INTO "AuthIdentity"(id,"userId",provider,"providerId","verifiedAt")
VALUES ('patch-telegram','df5-user','TELEGRAM','987654321',now());
INSERT INTO "PasskeyCredential"(id,"userId",realm,"rpId","credentialId","userHandle","publicKey",counter,transports,"deviceType","backedUp",label)
SELECT 'patch-key-' || u.role::text, u.id,
  CASE WHEN u.role='OWNER' THEN 'STAFF'::"PasskeyRealm" ELSE 'CUSTOMER'::"PasskeyRealm" END,
  CASE WHEN u.role='OWNER' THEN 'admin.mzt.test' ELSE 'public.mzt.test' END,
  CASE WHEN u.role='OWNER' THEN 'Zml4dHVyZS1zdGFmZi1jcmVkZW50aWFs' ELSE 'Zml4dHVyZS1jdXN0b21lci1jcmVkZW50aWFs' END,
  CASE WHEN u.role='OWNER' THEN 'Zml4dHVyZS1zdGFmZg' ELSE 'Zml4dHVyZS1jdXN0b21lcg' END,
  decode('a50102032620012158206b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c2962258204fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5','hex'),
  3, ARRAY['internal'], 'singleDevice', false, 'Patch persistence fixture'
FROM "User" u WHERE u.id='df5-user' OR u.role='OWNER';
COMMIT;

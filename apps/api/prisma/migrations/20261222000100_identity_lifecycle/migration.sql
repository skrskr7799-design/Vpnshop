ALTER TABLE "AuthIdentity" ADD COLUMN "loginDetached" boolean NOT NULL DEFAULT false CHECK (NOT "loginDetached" OR provider='TELEGRAM');
ALTER TABLE "AdminOperationalSettings" ADD COLUMN "activationRules" jsonb, ADD COLUMN "identityRules" jsonb;
ALTER TABLE "PendingRegistration" ADD COLUMN "autoEligible" boolean NOT NULL DEFAULT false;
ALTER TABLE "PanelBinding" ADD COLUMN "contactTransition" jsonb;
CREATE TABLE "CustomerIdentityLimit" (
 "userId" text PRIMARY KEY REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 denied text[] NOT NULL DEFAULT '{}', version integer NOT NULL CHECK(version>0),
 CHECK(denied <@ ARRAY['addEmail','changeEmail','linkTelegram','replaceTelegram','linkGoogle','unlink'])
);

CREATE FUNCTION mzt_identity_permissions(customer text, family text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT COALESCE(s."identityRules",'{}'::jsonb) ||
   COALESCE((SELECT jsonb_object_agg(capability,false) FROM unnest(l.denied) capability),'{}'::jsonb)
 FROM public."SessionFamily" f JOIN public."User" u ON u.id=f."userId"
 LEFT JOIN public."CustomerIdentityLimit" l ON l."userId"=u.id
 LEFT JOIN public."AdminOperationalSettings" s ON s.id='default'
 WHERE u.id=customer AND f.id=family AND f."revokedAt" IS NULL AND f."expiresAt">clock_timestamp()
 AND u.role='USER' AND u.status='ACTIVE' AND NOT u."activationRequired"
$$;
REVOKE ALL ON FUNCTION mzt_identity_permissions(text,text) FROM PUBLIC;

-- Never expose released identifiers as a lookup directory. Quarantine is conservative.
CREATE TABLE "ContactQuarantine" (digest text PRIMARY KEY);
CREATE FUNCTION mzt_contact_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE k text; v text;
BEGIN
 IF TG_TABLE_NAME='User' THEN v:='email:'||lower(NEW.email);
 ELSIF NEW.provider='TELEGRAM' THEN v:='telegramId:'||NEW."providerId";
 ELSIF NEW.provider='EMAIL' THEN v:='email:'||lower(NEW."providerId");
 END IF;
 IF v IS NULL THEN RETURN NEW; END IF;
 k:=encode(sha256(convert_to(v,'UTF8')),'hex');
 PERFORM pg_advisory_xact_lock(hashtextextended(k,1));
 IF EXISTS(SELECT FROM public."ContactQuarantine" WHERE digest=k) THEN
   RAISE EXCEPTION 'Contact unavailable' USING ERRCODE='23505';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER contact_user BEFORE INSERT OR UPDATE OF email ON "User"
 FOR EACH ROW EXECUTE FUNCTION mzt_contact_guard();
CREATE TRIGGER contact_subject BEFORE INSERT OR UPDATE OF "providerId",provider ON "AuthIdentity"
 FOR EACH ROW EXECUTE FUNCTION mzt_contact_guard();

CREATE FUNCTION mzt_stage_contact(customer text, family text, sub text, field text, destination text, successor text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE prior text; k text;
BEGIN
 IF field NOT IN ('email','telegramId') OR destination IS NULL OR
   public.mzt_identity_permissions(customer,family) IS NULL THEN RETURN false; END IF;
 IF field='email' THEN
   SELECT lower(email) INTO prior FROM public."User" WHERE id=customer AND "emailVerifiedAt" IS NOT NULL;
 ELSE
   SELECT "providerId" INTO prior FROM public."AuthIdentity" WHERE "userId"=customer AND provider='TELEGRAM' AND "verifiedAt" IS NOT NULL;
 END IF;
 k:=encode(sha256(convert_to(field||':'||prior,'UTF8')),'hex');
 UPDATE public."PanelBinding" b SET "contactTransition"=jsonb_build_object(
   'id',gen_random_uuid(),'field',field,'status','PENDING','oldHash',k,'successor',successor,
   'newHash',encode(sha256(convert_to(field||':'||destination,'UTF8')),'hex'))
 FROM public."Subscription" s WHERE s.id=sub AND s."userId"=customer AND b."subscriptionId"=s.id
 AND b."remoteUserId" IS NOT NULL AND b."confirmedAt" IS NOT NULL AND b."blockedReason" IS NULL
 AND (b."contactTransition" IS NULL OR b."contactTransition"->>'status'='SYNCED');
 IF NOT FOUND THEN RETURN false; END IF;
 IF k IS NOT NULL THEN
   PERFORM pg_advisory_xact_lock(hashtextextended(k,1));
   INSERT INTO public."ContactQuarantine" VALUES(k);
 END IF;
 RETURN true;
END $$;
REVOKE EXECUTE ON FUNCTION mzt_contact_guard(),mzt_stage_contact(text,text,text,text,text,text) FROM PUBLIC;

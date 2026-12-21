-- AM-01 corrective pass. Keep the existing restricted-role function signature
-- and grants; validate the capability and both Legacy anchors independently.
CREATE OR REPLACE FUNCTION mzt_stage_contact(customer text, family text, sub text, field text, destination text, successor text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 prior text; k text; rules jsonb; capability text;
 binding public."PanelBinding"%ROWTYPE;
 anchor_field text; anchor_subject text; marker_prefix text; marker_input text;
 current_marker text; expected_successor text;
BEGIN
 IF field IS NULL OR field NOT IN ('email','telegramId') OR destination IS NULL OR destination='' THEN RETURN false; END IF;
 IF field='email' THEN
   IF destination<>lower(destination) OR length(destination)>254 OR position('@' in destination)<2 THEN RETURN false; END IF;
 ELSE
   IF destination !~ '^[1-9][0-9]{0,15}$' THEN RETURN false; END IF;
   IF destination::numeric>9007199254740991 THEN RETURN false; END IF;
 END IF;
 -- Same order as the account mutation: policy, owner, then binding.
 PERFORM pg_advisory_xact_lock_shared(394662,3);
 PERFORM 1 FROM public."User" WHERE id=customer FOR UPDATE;
 rules:=public.mzt_identity_permissions(customer,family);
 IF rules IS NULL THEN RETURN false; END IF;
 IF field='email' THEN
   SELECT lower(email) INTO prior FROM public."User" WHERE id=customer AND "emailVerifiedAt" IS NOT NULL;
   capability:=CASE WHEN prior IS NULL THEN 'addEmail' ELSE 'changeEmail' END;
 ELSE
   SELECT "providerId" INTO prior FROM public."AuthIdentity" WHERE "userId"=customer AND provider='TELEGRAM' AND "verifiedAt" IS NOT NULL;
   capability:=CASE WHEN prior IS NULL THEN 'linkTelegram' ELSE 'replaceTelegram' END;
 END IF;
 IF NOT COALESCE((rules->>capability)::boolean,capability IN ('addEmail','linkTelegram')) OR prior=destination THEN RETURN false; END IF;
 SELECT b.* INTO binding FROM public."PanelBinding" b JOIN public."Subscription" s ON s.id=b."subscriptionId"
 WHERE s.id=sub AND s."userId"=customer AND b."remoteUserId" IS NOT NULL
 AND b."confirmedAt" IS NOT NULL AND b."blockedReason" IS NULL
 AND (b."contactTransition" IS NULL OR b."contactTransition"->>'status'='SYNCED')
 FOR UPDATE OF b;
 IF NOT FOUND THEN RETURN false; END IF;
 IF binding."legacyCreatedAt" IS NULL THEN
   IF successor IS NOT NULL THEN RETURN false; END IF;
 ELSE
   IF binding."remoteUserId"<=0 OR binding."remoteUserId">9007199254740991 THEN RETURN false; END IF;
   IF binding.marker LIKE 'legacy:email:%' THEN
     anchor_field:='email'; marker_prefix:='legacy:email:';
     SELECT lower(email) INTO anchor_subject FROM public."User" WHERE id=customer AND "emailVerifiedAt" IS NOT NULL;
     IF anchor_subject IS NULL THEN RETURN false; END IF;
   ELSIF binding.marker LIKE 'legacy:v1:%' THEN
     anchor_field:='telegramId'; marker_prefix:='legacy:v1:';
     SELECT "providerId" INTO anchor_subject FROM public."AuthIdentity" WHERE "userId"=customer AND provider='TELEGRAM' AND "verifiedAt" IS NOT NULL;
     IF anchor_subject IS NULL OR anchor_subject !~ '^[1-9][0-9]{0,15}$' THEN RETURN false; END IF;
     IF anchor_subject::numeric>9007199254740991 THEN RETURN false; END IF;
   ELSE RETURN false;
   END IF;
   -- Match legacyMarker's JSON.stringify representation (no separators with
   -- spaces, numeric remote id/Telegram subject, millisecond UTC timestamp).
   marker_input:='['||to_json(customer)::text||','||to_json(binding."panelInstance")::text||','||
     to_json(binding.origin)::text||','||binding."remoteUserId"::text||','||
     to_json(binding.username)::text||','||
     to_json(to_char(binding."legacyCreatedAt",'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))::text||',';
   current_marker:=marker_prefix||encode(sha256(convert_to(marker_input||
     CASE WHEN anchor_field='email' THEN to_json(anchor_subject)::text ELSE anchor_subject END||']','UTF8')),'hex');
   IF COALESCE(binding."contactTransition"->>'successor',binding.marker) IS DISTINCT FROM current_marker THEN RETURN false; END IF;
   expected_successor:=binding."contactTransition"->>'successor';
   IF anchor_field=field THEN
     expected_successor:=marker_prefix||encode(sha256(convert_to(marker_input||
       CASE WHEN field='email' THEN to_json(destination)::text ELSE destination END||']','UTF8')),'hex');
   END IF;
   IF successor IS DISTINCT FROM expected_successor THEN RETURN false; END IF;
 END IF;
 k:=encode(sha256(convert_to(field||':'||prior,'UTF8')),'hex');
 UPDATE public."PanelBinding" SET "contactTransition"=jsonb_build_object(
   'id',gen_random_uuid(),'field',field,'status','PENDING','oldHash',k,'successor',successor,
   'newHash',encode(sha256(convert_to(field||':'||destination,'UTF8')),'hex'))
 WHERE "subscriptionId"=sub;
 IF NOT FOUND THEN RETURN false; END IF;
 IF k IS NOT NULL THEN
   PERFORM pg_advisory_xact_lock(hashtextextended(k,1));
   INSERT INTO public."ContactQuarantine" VALUES(k);
 END IF;
 RETURN true;
END $$;
REVOKE EXECUTE ON FUNCTION mzt_stage_contact(text,text,text,text,text,text) FROM PUBLIC;

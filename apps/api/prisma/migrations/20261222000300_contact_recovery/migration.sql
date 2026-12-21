-- OWNER approval re-arms only a specific verified contact transition. No
-- arbitrary PanelBinding update permission is granted to the admin process.
CREATE FUNCTION mzt_rearm_contact(customer text, actor text, admin_session text, transition text, review_id text, expected_revision integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE sub text;
BEGIN
 IF NOT EXISTS(SELECT FROM public."AdminSession" a JOIN public."User" u ON u.id=a."userId"
   WHERE a.id=admin_session AND u.id=actor AND u.role='OWNER' AND u.status='ACTIVE'
   AND a."revokedAt" IS NULL AND a."expiresAt">timezone('utc',clock_timestamp())
   AND a."idleExpiresAt">timezone('utc',clock_timestamp())) THEN RETURN false; END IF;
 IF NOT EXISTS(SELECT FROM public."User" u WHERE u.id=customer AND u.status='ACTIVE' AND NOT u."activationRequired") THEN RETURN false; END IF;
 SELECT s.id INTO sub FROM public."Subscription" s WHERE s."userId"=customer AND s.revision=expected_revision
   AND NOT s."legacyUnverified" FOR UPDATE;
 IF NOT FOUND OR EXISTS(SELECT FROM public."FulfillmentLease" l WHERE l."userId"=customer AND l."expiresAt">clock_timestamp())
   THEN RETURN false; END IF;
 UPDATE public."PanelBinding" b SET "contactTransition"=(b."contactTransition"-'review')||
   jsonb_build_object('id',gen_random_uuid(),'status','PENDING')
 WHERE b."subscriptionId"=sub AND b."remoteUserId" IS NOT NULL AND b."confirmedAt" IS NOT NULL
   AND b."blockedReason" IS NULL AND b."contactTransition"->>'id'=transition
   AND b."contactTransition"->>'status'='REVIEW'
   AND b."contactTransition"#>>'{review,id}'=review_id
   AND b."contactTransition"#>>'{review,revision}'=expected_revision::text
   AND (b."contactTransition"#>>'{review,expiresAt}')::timestamptz>clock_timestamp()
   AND EXISTS(SELECT FROM public."DesiredAssignment" d JOIN public."FulfillmentJob" j ON j."assignmentId"=d.id
     WHERE d."subscriptionId"=sub AND d.revision=expected_revision AND d.enabled
     AND j."verificationEpoch"::text=b."contactTransition"#>>'{review,epoch}');
 RETURN FOUND;
END $$;
REVOKE EXECUTE ON FUNCTION mzt_rearm_contact(text,text,text,text,text,integer) FROM PUBLIC;

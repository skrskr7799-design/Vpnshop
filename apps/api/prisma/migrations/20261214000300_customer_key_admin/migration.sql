BEGIN;

CREATE FUNCTION public.mzt_customer_passkey_metadata(
  customer_id text, trusted_rp text, page_size integer, cursor_time timestamp, cursor_id text
) RETURNS TABLE(id text, label text, "createdAt" timestamp, "lastUsedAt" timestamp)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  -- One extra row for the API's keyset lookahead.
  IF page_size IS NULL OR page_size NOT BETWEEN 1 AND 101
     OR (cursor_time IS NULL) <> (cursor_id IS NULL)
     OR NOT isfinite(cursor_time) OR length(btrim(cursor_id)) NOT BETWEEN 1 AND 128
     OR trusted_rp IS NULL OR btrim(trusted_rp) = '' THEN
    RAISE EXCEPTION 'Invalid page arguments' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
    SELECT k.id, k.label, k."createdAt", k."lastUsedAt"
    FROM public."PasskeyCredential" k JOIN public."User" u ON u.id = k."userId"
    WHERE u.id = customer_id AND u.role = 'USER'
      AND k.realm = 'CUSTOMER' AND k."rpId" = trusted_rp AND k."revokedAt" IS NULL
      AND (cursor_time IS NULL OR (k."createdAt", k.id) < (cursor_time, cursor_id))
    ORDER BY k."createdAt" DESC, k.id DESC LIMIT page_size;
END;
$$;

CREATE FUNCTION public.mzt_revoke_customer_passkey(customer_id text, local_key_id text, trusted_rp text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  UPDATE public."PasskeyCredential" k SET "revokedAt" = timezone('UTC', clock_timestamp())
  FROM public."User" u
  WHERE u.id = customer_id AND u.role = 'USER' AND k."userId" = u.id
    AND k.id = local_key_id AND k.realm = 'CUSTOMER' AND k."rpId" = trusted_rp
    AND btrim(trusted_rp) <> '' AND k."revokedAt" IS NULL;
  IF NOT FOUND THEN RETURN false; END IF;
  DELETE FROM public."PasskeyChallenge" WHERE "userId" = customer_id AND realm = 'CUSTOMER';
  RETURN true;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.mzt_customer_passkey_metadata(text,text,integer,timestamp,text),
  public.mzt_revoke_customer_passkey(text,text,text) FROM PUBLIC;
COMMIT;

-- Permit recovery to revoke customer keys without giving the staff database role access to them.
CREATE FUNCTION public.mzt_revoke_customer_passkeys(customer_id text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  UPDATE public."PasskeyCredential"
  SET "revokedAt" = timezone('UTC', clock_timestamp())
  WHERE "userId" = customer_id AND realm = 'CUSTOMER' AND "revokedAt" IS NULL;

  DELETE FROM public."PasskeyChallenge"
  WHERE "userId" = customer_id AND realm = 'CUSTOMER';
$$;

REVOKE EXECUTE ON FUNCTION public.mzt_revoke_customer_passkeys(text) FROM PUBLIC;

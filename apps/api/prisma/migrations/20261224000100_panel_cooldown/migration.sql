-- A throttle may originate outside any job (metadata, route or squad reads).
CREATE TABLE "PanelCooldown" (
  instance text PRIMARY KEY,
  until timestamptz(3) NOT NULL
);

CREATE FUNCTION public.mzt_panel_cooldown(scope text, delay_ms bigint)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE deadline timestamptz;
BEGIN
  IF scope IS NULL OR scope !~ '^[a-z0-9][a-z0-9-]{0,57}$' OR delay_ms IS NULL
     OR delay_ms < 0 OR delay_ms > 253402300799000 THEN
    RAISE EXCEPTION 'invalid cooldown';
  END IF;
  IF delay_ms > 0 THEN
    INSERT INTO public."PanelCooldown" AS c (instance, until)
    VALUES (scope, clock_timestamp() + (delay_ms + 1) * interval '1 millisecond')
    ON CONFLICT (instance) DO UPDATE SET until = greatest(c.until, excluded.until)
    RETURNING until INTO deadline;
  ELSE
    SELECT until INTO deadline FROM public."PanelCooldown" WHERE instance = scope;
  END IF;
  RETURN greatest(0, ceil(extract(epoch FROM deadline - clock_timestamp()) * 1000))::bigint;
END $$;
REVOKE ALL ON FUNCTION public.mzt_panel_cooldown(text,bigint) FROM PUBLIC;

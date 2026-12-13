-- Only the admin role can insert this provenance. The existing freeze_period
-- trigger covers every field except adminEndAt. No exception on old periods.
ALTER TABLE "PeriodGrant" ADD COLUMN "initialAuthority" JSONB,
  ADD CONSTRAINT "PeriodGrant_initial_authority" CHECK (
    "initialAuthority" IS NULL OR (
      "adminCommandId" IS NOT NULL AND serial = 1 AND
      jsonb_typeof("initialAuthority") = 'object' AND
      "initialAuthority" ?& ARRAY['actorId','scope','manual'] AND
      jsonb_typeof("initialAuthority"->'manual') = 'boolean' AND
      jsonb_typeof("initialAuthority"->'actorId') = 'string' AND
      jsonb_typeof("initialAuthority"->'scope') = 'string' AND
      "initialAuthority"->>'scope' ~ '^[0-9a-f]{64}$'
    ));

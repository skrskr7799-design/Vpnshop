BEGIN;
SET LOCAL lock_timeout='5s';
-- No FK to mutable tasks. Losing a process leaves a durable quarantine.
CREATE TABLE mzt_finance.flight (
 account text PRIMARY KEY REFERENCES mzt_finance.scope,
 token uuid NOT NULL UNIQUE, epoch uuid NOT NULL, generation bigint NOT NULL,
 kind text NOT NULL CHECK(kind IN ('lookup','statement','dispute','recover','refund')),
 subject text NOT NULL, slot smallint NOT NULL UNIQUE CHECK(slot IN (1,2)),
 started_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX finance_single_writer ON mzt_finance.flight(kind) WHERE kind='refund';

-- Existing installations can deploy migrations before refreshing runtime ACLs.
-- Clean provision and ACL-free restore also apply ops/db/grants.sql afterwards.
DO $$ BEGIN
 IF to_regrole('mzt_backup') IS NOT NULL THEN
   GRANT USAGE ON SCHEMA mzt_finance TO mzt_backup;
   GRANT SELECT ON ALL TABLES IN SCHEMA mzt_finance TO mzt_backup;
 END IF;
END $$;
COMMIT;

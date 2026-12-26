BEGIN;
SET LOCAL lock_timeout='5s';
-- SQL-owned scheduling data. No enrollment, dispatch or inference from historical rows.
CREATE SCHEMA mzt_finance;
REVOKE ALL ON SCHEMA mzt_finance FROM PUBLIC;
CREATE TABLE mzt_finance.scope (
 account text PRIMARY KEY, epoch uuid NOT NULL, revision int NOT NULL CHECK(revision>0),
 dispatch boolean NOT NULL DEFAULT false, horizon interval NOT NULL CHECK(horizon>interval '0'),
 last_claim timestamptz, UNIQUE(account,epoch)
);
CREATE TABLE mzt_finance.lane (
 account text REFERENCES mzt_finance.scope, kind text, last_claim timestamptz, PRIMARY KEY(account,kind)
);
CREATE TABLE mzt_finance.task (
 account text, kind text CHECK(kind IN ('lookup','inbox','allocate','refund','expire','recover','reverse','dispute','statement')),
 subject text, due timestamptz NOT NULL, generation bigint NOT NULL DEFAULT 0, token uuid, leased timestamptz,
 failures int NOT NULL DEFAULT 0, PRIMARY KEY(account,kind,subject),
 FOREIGN KEY(account,kind) REFERENCES mzt_finance.lane
);
CREATE INDEX finance_deadline ON mzt_finance.task ((greatest(due,leased)),account);
CREATE INDEX finance_lane_due ON mzt_finance.task(account,kind,(greatest(due,leased)),subject);
CREATE INDEX finance_leases ON mzt_finance.task(account,leased) WHERE leased IS NOT NULL;
CREATE TABLE mzt_finance.manifest (
 id text PRIMARY KEY, account text REFERENCES mzt_finance.scope, revision int NOT NULL,
 environment text NOT NULL, contract text NOT NULL, source text NOT NULL, actor text NOT NULL,
 start_at timestamptz NOT NULL,end_at timestamptz NOT NULL CHECK(end_at>start_at),
 created timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX finance_windows ON mzt_finance.manifest(account,revision,start_at,end_at);
CREATE TABLE mzt_finance.page (
 manifest text REFERENCES mzt_finance.manifest, cursor_in text, cursor_out text,
 digest text NOT NULL, entries jsonb NOT NULL, received timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(manifest,cursor_in)
);
CREATE TABLE mzt_finance.progress (
 manifest text PRIMARY KEY REFERENCES mzt_finance.manifest, cursor_next text DEFAULT '' NOT NULL,
 rows_seen bigint NOT NULL DEFAULT 0, complete_to timestamptz, final_to timestamptz,
 CHECK(final_to IS NULL OR (complete_to IS NOT NULL AND final_to<=complete_to))
);
CREATE TRIGGER immutable_manifest BEFORE UPDATE OR DELETE ON mzt_finance.manifest
 FOR EACH ROW EXECUTE FUNCTION vpnshop_append_only_ledger();
CREATE TRIGGER immutable_page BEFORE UPDATE OR DELETE ON mzt_finance.page
 FOR EACH ROW EXECUTE FUNCTION vpnshop_append_only_ledger();

CREATE FUNCTION mzt_finance.schedule(a text,k text,s text,d timestamptz) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,mzt_finance AS $$
BEGIN
 IF d IS NULL THEN
   DELETE FROM task WHERE account=a AND kind=k AND subject=s;
   RETURN;
 END IF;
 INSERT INTO lane(account,kind) VALUES(a,k) ON CONFLICT DO NOTHING;
 INSERT INTO task(account,kind,subject,due) VALUES(a,k,s,d)
 ON CONFLICT(account,kind,subject) DO UPDATE SET due=excluded.due, leased=NULL,
 generation=task.generation+1, failures=0;
 PERFORM pg_notify('mzt_billing_wake','');
END $$;
REVOKE ALL ON FUNCTION mzt_finance.schedule(text,text,text,timestamptz) FROM PUBLIC;

CREATE FUNCTION mzt_finance.enqueue() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,mzt_finance AS $$
DECLARE a text; t timestamptz=clock_timestamp();
BEGIN
 IF TG_TABLE_NAME='ReversalWork' THEN
   SELECT "accountId" INTO a FROM public."PaymentTransaction" WHERE id=NEW."movementId";
 ELSE a=NEW."accountId"; END IF;
 IF NOT EXISTS(SELECT FROM scope WHERE account=a) THEN RETURN NEW; END IF;
 CASE TG_TABLE_NAME
 WHEN 'Payment' THEN
   PERFORM schedule(a,'lookup',NEW.id,NEW."nextCheckAt" AT TIME ZONE 'UTC');
   PERFORM schedule(a,'allocate',NEW.id,NEW."allocationCheckAt" AT TIME ZONE 'UTC');
 WHEN 'WebhookEvent' THEN
   -- The account lock serializes admission. 1024 pending envelopes at 16 KiB wire limit.
   IF TG_OP='INSERT' AND EXISTS (SELECT FROM task WHERE account=a AND kind='inbox' OFFSET 1023)
     THEN RAISE EXCEPTION 'Inbox at capacity' USING ERRCODE='53000'; END IF;
   PERFORM schedule(a,'inbox',NEW.id,CASE WHEN NEW."processedAt" IS NULL THEN NEW."nextCheckAt" AT TIME ZONE 'UTC' END);
 WHEN 'RefundDecision' THEN
   PERFORM schedule(a,'expire',NEW."intentId",CASE WHEN NEW.state IN ('REQUESTED','APPROVED','PAUSED')
     THEN (SELECT "expiresAt" AT TIME ZONE 'UTC' FROM public."RefundIntent" WHERE id=NEW."intentId") END);
   PERFORM schedule(a,'refund',NEW."intentId",CASE WHEN NEW.state='APPROVED' THEN t END);
   PERFORM schedule(a,'recover',NEW."intentId",CASE WHEN NEW.state IN ('SUBMITTING','PROCESSING','UNKNOWN','REVIEW')
      THEN t+interval '1 minute' END);
 WHEN 'ReversalWork' THEN
   PERFORM schedule(a,'reverse',NEW."movementId",CASE WHEN NEW.result IS NULL THEN t END);
 WHEN 'DisputeEvidence' THEN
   PERFORM schedule(a,'dispute',NEW."externalPaymentId",t+interval '1 minute');
 END CASE;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION mzt_finance.enqueue() FROM PUBLIC;
CREATE TRIGGER finance_due AFTER INSERT OR UPDATE OF "nextCheckAt","allocationCheckAt" ON "Payment"
 FOR EACH ROW EXECUTE FUNCTION mzt_finance.enqueue();
CREATE TRIGGER finance_due AFTER INSERT OR UPDATE OF "processedAt","nextCheckAt" ON "WebhookEvent"
 FOR EACH ROW EXECUTE FUNCTION mzt_finance.enqueue();
CREATE TRIGGER finance_due AFTER INSERT ON "RefundDecision" FOR EACH ROW EXECUTE FUNCTION mzt_finance.enqueue();
CREATE TRIGGER finance_due AFTER INSERT ON "DisputeEvidence" FOR EACH ROW EXECUTE FUNCTION mzt_finance.enqueue();
CREATE TRIGGER finance_due AFTER INSERT OR UPDATE ON "ReversalWork" FOR EACH ROW EXECUTE FUNCTION mzt_finance.enqueue();
COMMIT;

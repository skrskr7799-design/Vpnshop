CREATE TABLE scenario (
 id uuid PRIMARY KEY, seed int NOT NULL, version int NOT NULL DEFAULT 1,
 virtual_now timestamptz NOT NULL DEFAULT clock_timestamp(), seq int NOT NULL DEFAULT 0, stream bigint NOT NULL,
 closed boolean NOT NULL DEFAULT false, mode text NOT NULL CHECK(mode IN ('strict','compatibility','chaos'))
);
CREATE TABLE operation (
 run uuid REFERENCES scenario, merchant text, ref text, digest text NOT NULL, reply jsonb NOT NULL, invoice text NOT NULL,
 PRIMARY KEY(run,merchant,ref)
);
CREATE TABLE event (
 run_d uuid REFERENCES scenario, seq int, merchant text NOT NULL, invoice text NOT NULL,
 created timestamptz NOT NULL DEFAULT clock_timestamp(), body jsonb NOT NULL,
 PRIMARY KEY(run_d,seq)
);
CREATE INDEX lab_invoice ON event(run_d,merchant,invoice,seq DESC);
CREATE TABLE delivery (
 run_d uuid, seq int, due timestamptz, generation int NOT NULL DEFAULT 0, leased timestamptz,
 done boolean NOT NULL DEFAULT false, PRIMARY KEY(run_d,seq), FOREIGN KEY(run_d,seq) REFERENCES event
);
CREATE INDEX lab_due ON delivery(run_d,due,seq) WHERE NOT done;
CREATE TABLE journal (
 run uuid REFERENCES scenario, n bigint GENERATED ALWAYS AS IDENTITY, kind text, merchant text, detail text, PRIMARY KEY(run,n)
);
GRANT SELECT,INSERT,UPDATE ON scenario,delivery TO lab_truth;
GRANT SELECT,INSERT ON operation,event,journal TO lab_truth;
